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
use crate::store::{self, Key};
use crate::types::*;

/// Ends a redemption by handing over a slice of the fund for the shares not paid yet, along
/// with any money the order had already earned.
///
/// `without` names tokens the investor gives up. Their slice stays in the fund. It is there
/// so that one token that cannot be sent, or that the investor may not hold, does not keep
/// them from all the others.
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

    let slice = cut(e, &terms, &mut book, shares, &without);
    let gives_up_dollars = without.contains(&terms.currency);
    book.owed -= to_collect;
    if gives_up_dollars {
        book.cash += to_collect;
    } else {
        order.collected = earned;
    }
    order.status = OrderStatus::InKind;
    order.in_kind = Vec::from_array(e, [slice.clone()]);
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
    let dollars = if gives_up_dollars {
        0
    } else {
        slice.cash + to_collect
    };
    let tokens = terms.assets.iter().map(|asset| asset.token);
    let parts = tokens.zip(slice.units.iter());
    for (token, amount) in core::iter::once((terms.currency, dollars)).chain(parts) {
        if amount > 0 {
            TokenClient::new(e, &token).transfer(&fund, investor, &amount);
        }
    }
    Ok(slice)
}

/// Takes the slice for this many shares out of the books.
///
/// The fee owed to the management company comes out of the cash first. If there is too little
/// cash for that, the fee shrinks: a fund that cannot pay its investors pays them before its
/// manager.
fn cut(e: &Env, terms: &Terms, book: &mut Book, shares: i128, without: &Vec<Address>) -> Slice {
    let whole = book.shares;
    let part = |total: i128| mul_div(e, total, shares, whole);
    let mut cash = part(book.cash) - mul_div_up(e, book.fees_due, shares, whole);
    if cash < 0 {
        book.fees_due = (book.fees_due + cash).max(0);
        cash = 0;
    }
    if without.contains(&terms.currency) {
        cash = 0;
    }
    book.cash -= cash;
    let mut units = Vec::new(e);
    for (i, asset) in terms.assets.iter().enumerate() {
        let held = book.units.get_unchecked(i as u32);
        let mine = if without.contains(&asset.token) {
            0
        } else {
            part(held)
        };
        book.units.set(i as u32, held - mine);
        units.push_back(mine);
    }
    book.net_assets -= part(book.net_assets);
    book.spent -= part(book.spent);
    book.shares -= shares;
    Slice {
        shares,
        cash,
        units,
    }
}
