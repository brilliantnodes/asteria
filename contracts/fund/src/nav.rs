//! The net asset value: proposed by one person, checked against the price feed,
//! approved by another, and then used to deal every order of the period.
use soroban_sdk::{token::StellarAssetClient, Address, Env, String, Vec};

use crate::errors::Error;
use crate::feed;
use crate::math::{is_near, mul_div, part, yearly, UNIT};
use crate::people;
use crate::store::{self, Key};
use crate::types::*;

/// Most periods paid by one NAV, so the work never outgrows a transaction.
const MAX_PAID: u32 = 24;

/// The administrator gives one price for each asset in the terms. The fund counts its own
/// units and does the rest. The price of an asset it does not hold is ignored.
pub fn propose(e: &Env, caller: &Address, prices: Vec<i128>) -> Result<Nav, Error> {
    people::only(e, caller, Role::Administrator)?;
    let terms = store::terms(e);
    let mut book = store::book(e);
    if book.open_period != book.priced + 2 {
        return Err(Error::NothingToPrice);
    }
    if store::proposal(e).is_some() {
        return Err(Error::NavAlreadyWaiting);
    }
    if prices.len() != terms.assets.len() {
        return Err(Error::BadPrices);
    }

    let scale = feed::scale(e);
    let mut lines = Vec::new(e);
    let mut gross = book.cash;
    let mut feed_silent = false;
    for (i, asset) in terms.assets.iter().enumerate() {
        let i = i as u32;
        let units = book.units.get_unchecked(i);
        let live = feed::live_price(e, &terms, &asset.symbol);
        let mut line = NavLine {
            symbol: asset.symbol,
            units,
            price: 0,
            feed_price: live.as_ref().map_or(0, |found| found.price),
            feed_at: live.as_ref().map_or(0, |found| found.timestamp),
            value: 0,
        };
        if units > 0 {
            line.price = prices.get_unchecked(i);
            if line.price <= 0 {
                return Err(Error::BadPrices);
            }
            check_line(e, &terms, &line)?;
            feed_silent |= live.is_none();
            line.value = mul_div(e, units, line.price, scale);
            gross += line.value;
        }
        lines.push_back(line);
    }

    let now = e.ledger().timestamp();
    let fee = yearly(e, gross, terms.fee_bps, now - book.fees_until);
    let fees_due = book.fees_due + fee;
    let nav = gross - fees_due;
    if book.shares > 0 && nav <= 0 {
        return Err(Error::NavNotPositive);
    }
    let proposal = Nav {
        period: book.priced + 1,
        lines,
        cash: book.cash,
        fee,
        fees_due,
        nav,
        shares: book.shares,
        share_price: if book.shares > 0 {
            mul_div(e, nav, UNIT, book.shares)
        } else {
            terms.first_price
        },
        proposed_at: now,
        approved_at: 0,
        feed_silent,
        officer_confirmed: false,
    };
    store::save(e, &Key::Proposal, &proposal);
    let number = proposal.period;
    store::record(e, &mut book, caller, "nav_proposed", number, None, None);
    Ok(proposal)
}

/// A live feed that disagrees always blocks a price. A silent one does not, but then the
/// officer has to sign as well.
fn check_line(e: &Env, terms: &Terms, line: &NavLine) -> Result<(), Error> {
    if line.feed_price > 0 && !is_near(e, line.price, line.feed_price, terms.tolerance_bps) {
        return Err(Error::PriceOutsideTolerance);
    }
    Ok(())
}

/// The third signature, for a NAV the feed could not check.
pub fn confirm_without_feed(e: &Env, caller: &Address) -> Result<(), Error> {
    people::only(e, caller, Role::Officer)?;
    let mut proposal = store::proposal(e).ok_or(Error::NoNavWaiting)?;
    if !proposal.feed_silent || proposal.officer_confirmed {
        return Err(Error::ConfirmationNotNeeded);
    }
    proposal.officer_confirmed = true;
    store::save(e, &Key::Proposal, &proposal);
    let number = proposal.period;
    let mut book = store::book(e);
    store::record(e, &mut book, caller, "nav_confirmed", number, None, None);
    Ok(())
}

pub fn reject(e: &Env, caller: &Address, reason: String) -> Result<(), Error> {
    people::only(e, caller, Role::Reviewer)?;
    let proposal = store::proposal(e).ok_or(Error::NoNavWaiting)?;
    if reason.is_empty() {
        return Err(Error::ReasonMissing);
    }
    store::remove(e, &Key::Proposal);
    let mut book = store::book(e);
    let number = proposal.period;
    store::record(
        e,
        &mut book,
        caller,
        "nav_rejected",
        number,
        None,
        Some(reason),
    );
    Ok(())
}

/// The reviewer approves, and the period is dealt in the same transaction.
pub fn approve(e: &Env, caller: &Address) -> Result<Nav, Error> {
    people::only(e, caller, Role::Reviewer)?;
    let mut nav = store::proposal(e).ok_or(Error::NoNavWaiting)?;
    if nav.feed_silent && !nav.officer_confirmed {
        return Err(Error::OfficerMustConfirm);
    }
    // The market may have moved since the proposal, so the feed is asked again.
    let terms = store::terms(e);
    for mut line in nav.lines.iter().filter(|line| line.units > 0) {
        let live = feed::live_price(e, &terms, &line.symbol);
        line.feed_price = live.map_or(0, |found| found.price);
        check_line(e, &terms, &line)?;
    }

    nav.approved_at = e.ledger().timestamp();
    store::remove(e, &Key::Proposal);
    store::save(e, &Key::Nav(nav.period), &nav);
    let mut book = store::book(e);
    book.fees_due = nav.fees_due;
    book.fees_until = nav.proposed_at;
    book.last_nav = nav.nav;
    book.spent = 0;
    book.priced = nav.period;
    deal(e, &terms, &mut book, &nav);
    store::record(e, &mut book, caller, "nav_approved", nav.period, None, None);
    Ok(nav)
}

/// Deals the period: new shares for the money that came in, and money for the shares
/// handed in, all at the same NAV.
fn deal(e: &Env, terms: &Terms, book: &mut Book, nav: &Nav) {
    let share = StellarAssetClient::new(e, &terms.share);
    let fund = e.current_contract_address();

    let mut period = store::period(e, nav.period);
    if period.subscribed > 0 {
        period.issued = if nav.shares > 0 {
            mul_div(e, period.subscribed, nav.shares, nav.nav)
        } else {
            mul_div(e, period.subscribed, UNIT, terms.first_price)
        };
        period.issued_left = period.issued;
        book.waiting -= period.subscribed;
        book.cash += period.subscribed;
        store::save(e, &Key::Period(period.number), &period);
        share.mint(&fund, &period.issued);
    }

    let cancelled = pay_redemptions(e, terms, book, nav);
    if cancelled > 0 {
        share.burn(&fund, &cancelled);
    }
    book.shares += period.issued - cancelled;
}

/// Sets money aside for redemptions, oldest period first, and returns the shares to cancel.
///
/// The gate limits what one NAV pays. A period that has waited long enough passes the gate
/// and is limited only by the cash the fund has.
fn pay_redemptions(e: &Env, terms: &Terms, book: &mut Book, nav: &Nav) -> i128 {
    let mut gate = part(e, nav.nav, terms.gate_bps).max(terms.gate_floor);
    let mut cancelled = 0;
    let last = nav.period.min(book.queue_from.saturating_add(MAX_PAID - 1));
    while book.queue_from <= last {
        let mut period = store::period(e, book.queue_from);
        let wanted = period.redeeming - period.redeemed;
        if wanted > 0 {
            let waited = nav.period - period.number;
            let limit = if waited >= terms.gate_max_wait {
                book.cash
            } else {
                gate.min(book.cash)
            };
            let full = mul_div(e, wanted, nav.nav, nav.shares);
            let (shares, money) = if full <= limit {
                (wanted, full)
            } else {
                let shares = mul_div(e, limit, nav.shares, nav.nav);
                (shares, mul_div(e, shares, nav.nav, nav.shares))
            };
            period.redeemed += shares;
            period.paid += money;
            store::save(e, &Key::Period(period.number), &period);
            book.cash -= money;
            book.owed += money;
            gate = (gate - money).max(0);
            cancelled += shares;
            if shares < wanted {
                break;
            }
        }
        book.queue_from += 1;
    }
    cancelled
}
