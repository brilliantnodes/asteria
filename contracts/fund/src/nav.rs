//! The net asset value of a period, at the moment the period closed.
//!
//! The fund writes down what it holds and what the price feeds say when a period closes. One
//! person proposes the NAV from exactly those prices, another approves it, and then every order
//! of the period is dealt at it. The signatures can take days: neither the market nor a trade
//! made in between changes the NAV.
use soroban_sdk::{token::StellarAssetClient, Address, Env, String, Vec};

use crate::errors::Error;
use crate::feed;
use crate::math::{is_near, mul_div, part, yearly, UNIT};
use crate::people;
use crate::store::{self, Key};
use crate::types::*;

/// Most periods paid by one NAV, so the work never outgrows a transaction.
const MAX_PAID: u32 = 24;

/// Writes down what the fund is at the moment a period closes. Its NAV has to come from this.
///
/// A fund that is worth nothing cannot give its shares a price. Then the period stays open, so
/// that its orders can be taken back and a better day may still come.
pub fn strike(e: &Env, terms: &Terms, book: &mut Book, period: u32) -> Result<(), Error> {
    let closing = Closing {
        period,
        at: e.ledger().timestamp(),
        cash: book.cash,
        units: book.units.clone(),
        shares: book.shares,
        fees_due: book.fees_due,
        prices: feed::closing_prices(e, terms, book),
        rejected: false,
    };
    let prices = Vec::from_iter(e, closing.prices.iter().map(|found| found.price));
    let known = |(units, price)| units == 0 || price > 0;
    if closing.units.iter().zip(prices.iter()).all(known) {
        value(e, terms, book, &closing, &prices)?;
    }
    store::save(e, &Key::Closing, &closing);
    Ok(())
}

/// Closes the same period again, at this moment, when its NAV cannot come from the last one: a
/// feed gave no price for something the fund held, the reviewer has rejected the NAV, or the
/// signatures took too long. The orders stay locked in, and the history shows it.
pub fn strike_again(e: &Env, caller: &Address) -> Result<(), Error> {
    people::only(e, caller, Role::Administrator)?;
    let terms = store::terms(e);
    let mut book = store::book(e);
    if !book.is_nav_due() {
        return Err(Error::NothingToPrice);
    }
    let closing = store::closing(e).ok_or(Error::NothingToPrice)?;
    let too_old = check_age(e, &terms, closing.at).is_err();
    if store::proposal(e).is_some() {
        if !too_old {
            return Err(Error::NavAlreadyWaiting);
        }
        store::remove(e, &Key::Proposal);
    }
    let mut held = closing.units.iter().zip(closing.prices.iter());
    let missing = held.any(|(units, found)| units > 0 && found.price == 0);
    if !missing && !closing.rejected && !too_old {
        return Err(Error::ClosingStands);
    }
    let number = closing.period;
    strike(e, &terms, &mut book, number)?;
    store::record(e, &mut book, caller, "closed_again", number, None, None);
    Ok(())
}

/// The prices of a close count for some time only. Whoever has to sign could otherwise wait and
/// see whether the market makes the old price a good one for somebody.
fn check_age(e: &Env, terms: &Terms, closed_at: u64) -> Result<(), Error> {
    let in_time = e.ledger().timestamp() < closed_at + terms.sign_within;
    in_time.then_some(()).ok_or(Error::ClosingTooOld)
}

/// The administrator gives one price for each asset in the terms. The fund does the rest, with
/// what it held when the period closed. The price of an asset it did not hold is ignored.
pub fn propose(e: &Env, caller: &Address, prices: Vec<i128>) -> Result<Nav, Error> {
    people::only(e, caller, Role::Administrator)?;
    let terms = store::terms(e);
    let mut book = store::book(e);
    if !book.is_nav_due() {
        return Err(Error::NothingToPrice);
    }
    if store::proposal(e).is_some() {
        return Err(Error::NavAlreadyWaiting);
    }
    if prices.len() != terms.assets.len() {
        return Err(Error::BadPrices);
    }
    let closing = store::closing(e).ok_or(Error::NothingToPrice)?;
    check_age(e, &terms, closing.at)?;
    let proposal = value(e, &terms, &book, &closing, &prices)?;
    store::save(e, &Key::Proposal, &proposal);
    let number = proposal.period;
    store::record(e, &mut book, caller, "nav_proposed", number, None, None);
    Ok(proposal)
}

/// Works out the NAV of a closed period at these prices, and refuses a price it cannot accept.
fn value(
    e: &Env,
    terms: &Terms,
    book: &Book,
    closing: &Closing,
    prices: &Vec<i128>,
) -> Result<Nav, Error> {
    let scale = feed::scale(e);
    let mut lines = Vec::new(e);
    let mut gross = closing.cash;
    let mut feed_silent = false;
    for (i, asset) in terms.assets.iter().enumerate() {
        let i = i as u32;
        let units = closing.units.get_unchecked(i);
        let found = closing.prices.get_unchecked(i);
        let mut line = NavLine {
            symbol: asset.symbol,
            units,
            price: 0,
            feed_price: found.price,
            feed_at: found.at,
            value: 0,
        };
        if units > 0 {
            line.price = prices.get_unchecked(i);
            check_price(e, terms, line.price, &found)?;
            feed_silent |= found.price == 0;
            line.value = mul_div(e, units, line.price, scale);
            gross += line.value;
        }
        lines.push_back(line);
    }

    let earning = (gross - closing.fees_due).max(0);
    let fee = yearly(e, earning, terms.fee_bps, closing.at - book.fees_until);
    let fees_due = closing.fees_due + fee;
    let nav = gross - fees_due;
    if closing.shares > 0 && nav <= 0 {
        return Err(Error::NavNotPositive);
    }
    Ok(Nav {
        period: closing.period,
        closed_at: closing.at,
        lines,
        cash: closing.cash,
        fee,
        fees_due,
        nav,
        shares: closing.shares,
        share_price: if closing.shares > 0 {
            mul_div(e, nav, UNIT, closing.shares)
        } else {
            terms.first_price
        },
        proposed_at: e.ledger().timestamp(),
        approved_at: 0,
        feed_silent,
        officer_confirmed: false,
    })
}

/// A NAV speaks of one moment in the past, so there is one right price for it and no margin.
/// Only if the feed was silent at that moment does the administrator have to find a price. It
/// must stay near the last one that counted, and the officer has to sign as well.
fn check_price(e: &Env, terms: &Terms, price: i128, found: &ClosingPrice) -> Result<(), Error> {
    if price <= 0 {
        return Err(Error::BadPrices);
    }
    if found.price > 0 {
        let same = price == found.price;
        return same.then_some(()).ok_or(Error::NotTheClosingPrice);
    }
    let near = is_near(e, price, found.trusted, terms.silent_move_bps);
    near.then_some(()).ok_or(Error::TooFarFromLastPrice)
}

/// The waiting proposal, if it is the one being signed and there is still time.
///
/// Whoever signs a NAV signs the amount itself. A proposal that was swapped for another
/// just before the signature arrived is not approved by mistake.
fn waiting(e: &Env, amount: i128) -> Result<Nav, Error> {
    let proposal = store::proposal(e).ok_or(Error::NoNavWaiting)?;
    if proposal.nav != amount {
        return Err(Error::NavChanged);
    }
    check_age(e, &store::terms(e), proposal.closed_at)?;
    Ok(proposal)
}

/// The third signature, for a NAV with a price that no feed gave.
pub fn confirm_without_feed(e: &Env, caller: &Address, amount: i128) -> Result<(), Error> {
    people::only(e, caller, Role::Officer)?;
    let mut proposal = waiting(e, amount)?;
    if !proposal.feed_silent || proposal.officer_confirmed {
        return Err(Error::ConfirmationNotNeeded);
    }
    proposal.officer_confirmed = true;
    store::save(e, &Key::Proposal, &proposal);
    let mut book = store::book(e);
    let number = proposal.period;
    store::record(e, &mut book, caller, "nav_confirmed", number, None, None);
    Ok(())
}

/// The reviewer sends a NAV back. There is only one right NAV for a closing, so this can mean
/// that the closing itself is wrong, and lets the administrator close the period again.
pub fn reject(e: &Env, caller: &Address, reason: String) -> Result<(), Error> {
    people::only(e, caller, Role::Reviewer)?;
    let proposal = store::proposal(e).ok_or(Error::NoNavWaiting)?;
    people::check_reason(&reason)?;
    store::remove(e, &Key::Proposal);
    let mut closing = store::closing(e).ok_or(Error::NoNavWaiting)?;
    closing.rejected = true;
    store::save(e, &Key::Closing, &closing);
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
    if nav.feed_silent && !nav.officer_confirmed {
        return Err(Error::OfficerMustConfirm);
    }
    let terms = store::terms(e);
    let mut book = store::book(e);
    for (i, line) in nav.lines.iter().enumerate() {
        // Two people have now signed for the closing price, so the fund remembers it, unless it
        // has a newer one. A price that no feed gave is not remembered, or three people could
        // walk it anywhere.
        if line.units > 0 && line.feed_price > 0 {
            feed::trust(&mut book, i as u32, line.feed_price, nav.closed_at);
        }
    }

    nav.approved_at = e.ledger().timestamp();
    store::remove(e, &Key::Proposal);
    store::save(e, &Key::Nav(nav.period), &nav);
    // Investors may have left in kind since the period closed. Each took an exact slice, so a
    // share is still worth the same, and the totals shrank with the number of shares.
    let left = |total: i128| match nav.shares {
        0 => total,
        shares => mul_div(e, total, book.shares, shares),
    };
    let (fee, net_assets) = (left(nav.fee), left(nav.nav));
    book.fees_due += fee;
    book.fees_until = nav.closed_at;
    book.net_assets = net_assets;
    book.priced = nav.period;
    deal(e, &terms, &mut book, &nav);
    // The next period could not end before this NAV.
    let mut open = store::period(e, book.open_period);
    if open.ends_at < nav.approved_at {
        open.ends_at = nav.approved_at;
        store::save(e, &Key::Period(open.number), &open);
    }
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
    book.leaving -= cancelled;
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
