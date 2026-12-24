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
        let live = feed::live_price(e, &terms, &mut book, i);
        let mut line = NavLine {
            symbol: asset.symbol,
            units,
            price: 0,
            feed_price: live.as_ref().map_or(0, |found| found.price),
            feed_at: live.as_ref().map_or(0, |found| found.at),
            value: 0,
        };
        if units > 0 {
            line.price = prices.get_unchecked(i);
            if line.price <= 0 {
                return Err(Error::BadPrices);
            }
            check_line(e, &terms, &book, i, &line)?;
            feed_silent |= live.is_none();
            line.value = mul_div(e, units, line.price, scale);
            gross += line.value;
        }
        lines.push_back(line);
    }

    let now = e.ledger().timestamp();
    let earning = (gross - book.fees_due).max(0);
    let fee = yearly(e, earning, terms.fee_bps, now - book.fees_until);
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

/// A live feed that disagrees always blocks a price. While the feed is silent the officer
/// has to sign as well, and the price has to stay near the one the fund remembers.
fn check_line(
    e: &Env,
    terms: &Terms,
    book: &Book,
    asset: u32,
    line: &NavLine,
) -> Result<(), Error> {
    if line.feed_price > 0 {
        let near = is_near(e, line.price, line.feed_price, terms.tolerance_bps);
        return near.then_some(()).ok_or(Error::PriceOutsideTolerance);
    }
    let last = book.seen.get_unchecked(asset).trusted;
    let near = is_near(e, line.price, last, terms.silent_move_bps);
    near.then_some(()).ok_or(Error::TooFarFromLastPrice)
}

/// The waiting proposal, if it is the one being signed.
///
/// Whoever signs a NAV signs the amount itself. A proposal that was swapped for another
/// just before the signature arrived is not approved by mistake.
fn waiting(e: &Env, amount: i128) -> Result<Nav, Error> {
    let proposal = store::proposal(e).ok_or(Error::NoNavWaiting)?;
    if proposal.nav != amount {
        return Err(Error::NavChanged);
    }
    Ok(proposal)
}

/// Asks the feed again, because the market may have moved since the proposal, and writes
/// down what it says now. Returns true if it is silent about anything the fund holds.
fn ask_again(e: &Env, terms: &Terms, book: &mut Book, nav: &mut Nav) -> Result<bool, Error> {
    let mut silent = false;
    for (i, mut line) in nav.lines.clone().iter().enumerate() {
        let i = i as u32;
        if line.units == 0 {
            continue;
        }
        let live = feed::live_price(e, terms, book, i);
        silent |= live.is_none();
        line.feed_price = live.as_ref().map_or(0, |found| found.price);
        line.feed_at = live.as_ref().map_or(0, |found| found.at);
        check_line(e, terms, book, i, &line)?;
        nav.lines.set(i, line);
    }
    Ok(silent)
}

/// The third signature, for a NAV the feed cannot check at the moment.
pub fn confirm_without_feed(e: &Env, caller: &Address, amount: i128) -> Result<(), Error> {
    people::only(e, caller, Role::Officer)?;
    let mut proposal = waiting(e, amount)?;
    let mut book = store::book(e);
    let silent = ask_again(e, &store::terms(e), &mut book, &mut proposal)?;
    if !silent || proposal.officer_confirmed {
        return Err(Error::ConfirmationNotNeeded);
    }
    proposal.officer_confirmed = true;
    store::save(e, &Key::Proposal, &proposal);
    let number = proposal.period;
    store::record(e, &mut book, caller, "nav_confirmed", number, None, None);
    Ok(())
}

pub fn reject(e: &Env, caller: &Address, reason: String) -> Result<(), Error> {
    people::only(e, caller, Role::Reviewer)?;
    let proposal = store::proposal(e).ok_or(Error::NoNavWaiting)?;
    people::check_reason(&reason)?;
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
pub fn approve(e: &Env, caller: &Address, amount: i128) -> Result<Nav, Error> {
    people::only(e, caller, Role::Reviewer)?;
    let mut nav = waiting(e, amount)?;
    let terms = store::terms(e);
    let mut book = store::book(e);
    nav.feed_silent = ask_again(e, &terms, &mut book, &mut nav)?;
    if nav.feed_silent && !nav.officer_confirmed {
        return Err(Error::OfficerMustConfirm);
    }
    for (i, line) in nav.lines.iter().enumerate() {
        // A price signed without a feed is not remembered, or three people could walk it anywhere.
        if line.units > 0 && line.feed_price > 0 {
            feed::trust(&mut book, i as u32, line.feed_price);
        }
    }

    nav.approved_at = e.ledger().timestamp();
    store::remove(e, &Key::Proposal);
    store::save(e, &Key::Nav(nav.period), &nav);
    // Investors may have left in kind since the proposal. Each took an exact slice, so a share
    // is still worth the same, and the totals shrank with the number of shares.
    let left = |total: i128| match nav.shares {
        0 => total,
        shares => mul_div(e, total, book.shares, shares),
    };
    let (fee, net_assets) = (left(nav.fee), left(nav.nav));
    book.fees_due += fee;
    book.fees_until = nav.proposed_at;
    book.net_assets = net_assets;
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

    let gate = part(e, book.net_assets, terms.gate_bps).max(terms.gate_floor);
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
        book.net_assets += period.subscribed;
        store::save(e, &Key::Period(period.number), &period);
        share.mint(&fund, &period.issued);
    }

    let cancelled = pay_redemptions(e, terms, book, nav, gate);
    if cancelled > 0 {
        share.burn(&fund, &cancelled);
    }
    book.shares += period.issued - cancelled;
}

/// Sets money aside for redemptions, oldest period first, and returns the shares to cancel.
///
/// The gate limits what one NAV pays. A period that has waited long enough passes the gate
/// and is limited only by the cash the fund has.
fn pay_redemptions(e: &Env, terms: &Terms, book: &mut Book, nav: &Nav, mut gate: i128) -> i128 {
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
            book.net_assets -= money;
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
