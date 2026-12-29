//! Read functions. They change nothing and need no signature.
use soroban_sdk::{token::TokenClient, Address, Env, Vec};

use crate::dealing;
use crate::errors::Error;
use crate::math::{mul_div, UNIT};
use crate::store::{self, Key};
use crate::types::*;

/// Most records one read returns.
const PAGE: u32 = 20;

pub fn factsheet(e: &Env) -> Factsheet {
    let terms = store::terms(e);
    let book = store::book(e);
    let open = store::period(e, book.open_period);
    Factsheet {
        name: terms.name.clone(),
        roles: store::roles(e),
        open_since: open.opened_at,
        closes_at: open.opened_at + terms.period,
        to_price: if book.open_period > book.priced + 1 {
            book.priced + 1
        } else {
            0
        },
        nav_waiting: store::proposal(e).is_some(),
        share_price: share_price(e, &terms, &book),
        book,
    }
}

/// The books next to the balances the contract really has, for every token.
///
/// The contract can hold more than its books say, because anyone can send it a token. It
/// must never hold less.
pub fn reserves(e: &Env) -> Vec<Reserve> {
    let terms = store::terms(e);
    let book = store::book(e);
    let fund = e.current_contract_address();
    let dollars = (terms.currency, book.cash + book.waiting + book.owed);
    let tokens = terms.assets.iter().map(|asset| asset.token);
    let ours = core::iter::once(dollars).chain(tokens.zip(book.units.iter()));
    Vec::from_iter(
        e,
        ours.zip(book.left.iter())
            .map(|((token, own), left)| Reserve {
                in_contract: TokenClient::new(e, &token).balance(&fund),
                token,
                in_books: own + left,
            }),
    )
}

/// What the fund was when the period that waits for its NAV closed.
pub fn closing(e: &Env) -> Option<Closing> {
    let priced = store::book(e).priced;
    store::closing(e).filter(|closing| closing.period > priced)
}

/// The price of one share at the latest NAV.
fn share_price(e: &Env, terms: &Terms, book: &Book) -> i128 {
    store::nav(e, book.priced).map_or(terms.first_price, |nav| nav.share_price)
}

pub fn note(e: &Env, investor: &Address, number: u32) -> Result<ContractNote, Error> {
    let order = store::order(e, investor, number)?;
    let period = store::period(e, order.period);
    let nav = store::nav(e, order.period);
    let dealt = nav.is_some() && matches!(order.status, OrderStatus::Live | OrderStatus::Settled);
    let due = if dealt {
        dealing::earned(e, &order, &period)
    } else {
        order.collected
    };
    let still_waiting = match order.kind {
        OrderKind::Redeem if order.status == OrderStatus::Live => {
            order.amount - mul_div(e, period.redeemed, order.amount, period.redeeming)
        }
        _ => 0,
    };
    Ok(ContractNote {
        investor: investor.clone(),
        number,
        priced: nav.is_some(),
        share_price: nav.map_or(0, |nav| nav.share_price),
        due,
        to_collect: due - order.collected,
        still_waiting,
        order,
    })
}

pub fn statement(e: &Env, wallet: &Address) -> Statement {
    let terms = store::terms(e);
    let book = store::book(e);
    let file = store::wallet(e, wallet);
    let shares = match TokenClient::new(e, &terms.share).try_balance(wallet) {
        Ok(Ok(balance)) => balance,
        _ => 0, // no trustline yet
    };
    let share_price = share_price(e, &terms, &book);
    let mut notes = Vec::new(e);
    let placed = file.as_ref().map_or(0, |file| file.orders);
    for number in (placed.saturating_sub(PAGE)..placed).rev() {
        notes.push_back(note(e, wallet, number + 1).unwrap());
    }
    Statement {
        wallet: wallet.clone(),
        standing: file.map_or(Standing::Unknown, |file| file.standing),
        at: e.ledger().timestamp(),
        shares,
        share_price,
        value: mul_div(e, shares, share_price, UNIT),
        notes,
    }
}

/// What one person did, from their own step number `first` on, up to twenty lines.
pub fn trail(e: &Env, who: &Address, first: u32) -> Vec<Step> {
    let first = first.max(1);
    let count = store::load(e, &Key::StepsBy(who.clone())).unwrap_or(0u32);
    let last = count.min(first.saturating_add(PAGE - 1));
    Vec::from_iter(
        e,
        (first..=last).filter_map(|number| store::load(e, &Key::Step(who.clone(), number))),
    )
}
