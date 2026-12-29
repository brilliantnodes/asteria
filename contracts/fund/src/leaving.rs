//! The way out that needs nobody.
//!
//! Money for a redemption comes from sales, and sales need a manager, a reviewer, a price
//! feed and a desk. If any of them fails for good, there is no money. So a redemption that has
//! waited too long can be taken in kind: the investor signs alone and receives an exact slice
//! of the cash and of every asset. No price is needed, because a slice of everything is fair
//! at any price, and those who stay keep exactly what they had.
//!
//! The only person who can prevent this is the compliance officer, by freezing or refusing
//! the wallet. The history shows it.
use soroban_sdk::{
    token::{StellarAssetClient, TokenClient},
    Address, Env, Vec,
};

use crate::dealing;
use crate::errors::Error;
use crate::math::{mul_div, mul_div_up};
use crate::people;
use crate::store::{self, Key};
use crate::types::*;

/// Ends a redemption by handing over a slice of the fund for the shares not paid yet, along
/// with any money the order had already earned.
///
/// `without` names tokens to leave behind for now, so that one that cannot be sent, or that
/// the investor may not hold, does not keep them from all the others. They are no longer
/// the fund's from this moment and wait for the investor. If they went back into the books,
/// somebody could make the last tiny part of a share worth a fortune, and a newcomer's money
/// would then buy no share at all.
pub fn leave(
    e: &Env,
    investor: &Address,
    number: u32,
    without: Vec<Address>,
) -> Result<Slice, Error> {
    let mut order = dealing::own_order(e, investor, number)?;
    let terms = store::terms(e);
    let mut book = store::book(e);
    let mut period = store::period(e, order.period);
    let done = match order.kind {
        OrderKind::Subscribe => order.amount,
        OrderKind::Redeem => mul_div(e, period.redeemed, order.amount, period.redeeming),
    };
    let shares = order.amount - done;
    if shares == 0 {
        return Err(Error::NothingWaiting);
    }
    if e.ledger().timestamp() < order.placed_at + terms.exit_after {
        return Err(Error::StillInLine);
    }

    // The order leaves its period with its part of what was paid, rounded in favour of the
    // others, so what they have earned does not change.
    let earned = dealing::earned(e, &order, &period);
    let to_collect = earned - order.collected;
    period.redeeming -= order.amount;
    period.redeemed -= done;
    period.paid -= earned;
    store::save(e, &Key::Period(period.number), &period);

    let slice = cut(e, &terms, &mut book, shares);
    book.owed -= to_collect;
    order.collected = earned;
    order.status = OrderStatus::InKind;
    order.in_kind = Vec::from_array(e, [slice.clone()]);
    let dollars = (terms.currency, slice.cash + to_collect);
    let tokens = terms.assets.iter().map(|asset| asset.token);
    let mut sent = Vec::new(e);
    let parts = core::iter::once(dollars).chain(tokens.zip(slice.units.iter()));
    for (i, (token, amount)) in parts.enumerate() {
        if amount > 0 && without.contains(&token) {
            add_left(&mut book, i as u32, amount);
            order.left.push_back(Left { token, amount });
        } else if amount > 0 {
            sent.push_back((token, amount));
        }
    }
    store::save(e, &Key::Order(investor.clone(), number), &order);
    store::record(
        e,
        &mut book,
        investor,
        "left_in_kind",
        number,
        Some(investor),
        None,
    );

    let fund = e.current_contract_address();
    StellarAssetClient::new(e, &terms.share).burn(&fund, &shares);
    for (token, amount) in sent.iter() {
        TokenClient::new(e, &token).transfer(&fund, investor, &amount);
    }
    Ok(slice)
}

/// Sends the investor a token they left behind. Anyone may call this, because it can only
/// pay the investor whose slice it was.
pub fn collect_left(
    e: &Env,
    investor: &Address,
    number: u32,
    token: &Address,
) -> Result<i128, Error> {
    people::approved(e, investor)?;
    let mut order = store::order(e, investor, number)?;
    let place = order.left.iter().position(|left| left.token == *token);
    let place = place.ok_or(Error::NothingToCollect)? as u32;
    let Left { amount, .. } = order.left.get_unchecked(place);
    order.left.remove(place);
    store::save(e, &Key::Order(investor.clone(), number), &order);
    let mut book = store::book(e);
    let assets = store::terms(e).assets;
    let asset = assets.iter().position(|asset| asset.token == *token);
    let line = asset.map_or(0, |asset| asset as u32 + 1); // or else it is dollars
    add_left(&mut book, line, -amount);
    let what = "rest_collected";
    store::record(e, &mut book, investor, what, number, Some(investor), None);
    TokenClient::new(e, token).transfer(&e.current_contract_address(), investor, &amount);
    Ok(amount)
}

/// Keeps the total of what investors left behind, so that `reserves` shows if any is missing.
fn add_left(book: &mut Book, line: u32, change: i128) {
    book.left.set(line, book.left.get_unchecked(line) + change);
}

/// Takes the slice for this many shares out of the books.
///
/// The fee owed to the management company comes out of the cash first. If there is too little
/// cash for that, the fee shrinks: a fund that cannot pay its investors pays them before its
/// manager.
fn cut(e: &Env, terms: &Terms, book: &mut Book, shares: i128) -> Slice {
    let whole = book.shares;
    let part = |total: i128| mul_div(e, total, shares, whole);
    let mut cash = part(book.cash) - mul_div_up(e, book.fees_due, shares, whole);
    if cash < 0 {
        book.fees_due = (book.fees_due + cash).max(0);
        cash = 0;
    }
    book.cash -= cash;
    let mut units = Vec::new(e);
    for asset in 0..terms.assets.len() {
        let held = book.units.get_unchecked(asset);
        book.units.set(asset, held - part(held));
        units.push_back(part(held));
    }
    book.net_assets -= part(book.net_assets);
    book.spent -= part(book.spent);
    book.shares -= shares;
    book.leaving -= shares;
    Slice {
        shares,
        cash,
        units,
    }
}
