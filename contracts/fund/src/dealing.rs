//! Orders, dealing periods and collecting.
//!
//! Every order of a period is dealt at the one NAV set after the period closes. Investors
//! are never looped over: the period keeps totals, and each order works out its own part
//! when it is collected.
use soroban_sdk::{token::TokenClient, Address, Env};

use crate::errors::Error;
use crate::math::mul_div;
use crate::people;
use crate::store::{self, Key};
use crate::types::*;

pub fn new_period(e: &Env, number: u32) -> Period {
    Period {
        number,
        opened_at: e.ledger().timestamp(),
        closed_at: 0,
        subscribed: 0,
        subscribers: 0,
        issued: 0,
        issued_left: 0,
        redeeming: 0,
        redeemed: 0,
        paid: 0,
    }
}

/// Pays dollars in. The fund holds them apart from its own money until the NAV.
pub fn subscribe(e: &Env, investor: &Address, amount: i128) -> Result<u32, Error> {
    investor.require_auth();
    let terms = store::terms(e);
    let file = people::approved(e, investor)?;
    if file.valid_until < e.ledger().timestamp() {
        return Err(Error::ApprovalExpired);
    }
    if amount < terms.min_subscription {
        return Err(Error::BelowMinimum);
    }
    let mut book = store::book(e);
    let mut period = store::period(e, book.open_period);
    period.subscribed += amount;
    period.subscribers += 1;
    book.waiting += amount;
    let kind = OrderKind::Subscribe;
    let number = place(e, book, period, investor, file, kind, amount);
    TokenClient::new(e, &terms.currency).transfer(
        investor,
        e.current_contract_address(),
        &amount,
    );
    Ok(number)
}

/// Hands shares in. An expired approval does not stop anyone from leaving.
pub fn redeem(e: &Env, investor: &Address, amount: i128) -> Result<u32, Error> {
    investor.require_auth();
    let file = people::approved(e, investor)?;
    if amount <= 0 {
        return Err(Error::BadAmount);
    }
    let book = store::book(e);
    let mut period = store::period(e, book.open_period);
    period.redeeming += amount;
    let kind = OrderKind::Redeem;
    let number = place(e, book, period, investor, file, kind, amount);
    TokenClient::new(e, &store::terms(e).share).transfer(
        investor,
        e.current_contract_address(),
        &amount,
    );
    Ok(number)
}

fn place(
    e: &Env,
    mut book: Book,
    period: Period,
    investor: &Address,
    mut file: WalletFile,
    kind: OrderKind,
    amount: i128,
) -> u32 {
    book.orders += 1;
    file.orders += 1;
    let number = book.orders;
    let order = Order {
        investor: investor.clone(),
        kind,
        amount,
        period: period.number,
        placed_at: e.ledger().timestamp(),
        status: OrderStatus::Live,
        collected: 0,
    };
    store::save(e, &Key::Order(number), &order);
    store::save(e, &Key::Period(period.number), &period);
    store::save(
        e,
        &Key::WalletOrder(investor.clone(), file.orders),
        &number,
    );
    store::save(e, &Key::Wallet(investor.clone()), &file);
    let what = match kind {
        OrderKind::Subscribe => "subscribed",
        OrderKind::Redeem => "redemption_asked",
    };
    store::record(e, &mut book, investor, what, number, Some(investor), None);
    number
}

/// Takes an order back while its period is still open.
pub fn cancel(e: &Env, caller: &Address, number: u32) -> Result<(), Error> {
    let order = own_order(e, caller, number)?;
    if order.period != store::book(e).open_period {
        return Err(Error::PeriodClosed);
    }
    hand_back(e, number, order, OrderStatus::Cancelled)
}

/// Takes an order back when its period closed long ago and still has no NAV.
pub fn reclaim(e: &Env, caller: &Address, number: u32) -> Result<(), Error> {
    let order = own_order(e, caller, number)?;
    let period = store::period(e, order.period);
    let unpriced = period.closed_at > 0 && order.period > store::book(e).priced;
    let stalled_at = period.closed_at + store::terms(e).stall;
    if !unpriced || e.ledger().timestamp() < stalled_at {
        return Err(Error::NotStalled);
    }
    hand_back(e, number, order, OrderStatus::Reclaimed)
}

fn own_order(e: &Env, caller: &Address, number: u32) -> Result<Order, Error> {
    caller.require_auth();
    let order = store::order(e, number)?;
    if order.investor != *caller {
        return Err(Error::NotYourOrder);
    }
    if order.status != OrderStatus::Live {
        return Err(Error::OrderFinished);
    }
    people::approved(e, caller)?;
    Ok(order)
}

fn hand_back(e: &Env, number: u32, mut order: Order, status: OrderStatus) -> Result<(), Error> {
    let terms = store::terms(e);
    let mut book = store::book(e);
    let mut period = store::period(e, order.period);
    let token = match order.kind {
        OrderKind::Subscribe => {
            period.subscribed -= order.amount;
            period.subscribers -= 1;
            book.waiting -= order.amount;
            terms.currency
        }
        OrderKind::Redeem => {
            period.redeeming -= order.amount;
            terms.share
        }
    };
    order.status = status;
    store::save(e, &Key::Order(number), &order);
    store::save(e, &Key::Period(period.number), &period);
    let what = if status == OrderStatus::Cancelled {
        "order_cancelled"
    } else {
        "order_reclaimed"
    };
    let investor = &order.investor;
    store::record(e, &mut book, investor, what, number, Some(investor), None);
    pay_out(e, &token, investor, order.amount);
    Ok(())
}

/// Closes the open period and opens the next one at once, so nobody is shut out.
/// The administrator may do this at any time, and anyone may once the time is up.
pub fn close_period(e: &Env, caller: &Address) -> Result<u32, Error> {
    caller.require_auth();
    let now = e.ledger().timestamp();
    let mut book = store::book(e);
    let mut period = store::period(e, book.open_period);
    let overdue = now >= period.opened_at + store::terms(e).period;
    if !overdue && *caller != store::roles(e).administrator {
        return Err(Error::PeriodNotOver);
    }
    if period.number != book.priced + 1 {
        return Err(Error::EarlierPeriodNotPriced);
    }
    period.closed_at = now;
    store::save(e, &Key::Period(period.number), &period);
    book.open_period += 1;
    let next = new_period(e, book.open_period);
    store::save(e, &Key::Period(next.number), &next);
    let closed = period.number;
    store::record(e, &mut book, caller, "period_closed", closed, None, None);
    Ok(closed)
}

/// Sends an investor what their order has earned so far. Anyone may call this, because
/// it can only pay the investor who placed the order.
pub fn collect(e: &Env, number: u32) -> Result<i128, Error> {
    let mut order = store::order(e, number)?;
    if order.status != OrderStatus::Live {
        return Err(Error::OrderFinished);
    }
    people::approved(e, &order.investor)?;
    let mut book = store::book(e);
    let mut period = store::period(e, order.period);
    if period.number > book.priced {
        return Err(Error::NothingToCollect);
    }
    let terms = store::terms(e);
    let amount = earned(e, &order, &period) - order.collected;
    let (token, what) = match order.kind {
        OrderKind::Subscribe => {
            period.subscribers -= 1;
            period.issued_left -= amount;
            order.status = OrderStatus::Settled;
            store::save(e, &Key::Period(period.number), &period);
            (terms.share, "shares_collected")
        }
        OrderKind::Redeem => {
            let paid_in_full = period.redeemed == period.redeeming;
            if amount == 0 && !paid_in_full {
                return Err(Error::NothingToCollect);
            }
            if paid_in_full {
                order.status = OrderStatus::Settled;
            }
            book.owed -= amount;
            (terms.currency, "money_collected")
        }
    };
    order.collected += amount;
    store::save(e, &Key::Order(number), &order);
    let investor = &order.investor;
    store::record(e, &mut book, investor, what, number, Some(investor), None);
    pay_out(e, &token, investor, amount);
    Ok(amount)
}

/// What an order in a priced period has earned in all: shares, or dollars.
///
/// Everyone in a period gets the same proportion, rounded down. The last subscriber to
/// collect takes the few units that rounding left, so no share is stranded.
pub fn earned(e: &Env, order: &Order, period: &Period) -> i128 {
    match order.kind {
        OrderKind::Subscribe if order.status == OrderStatus::Settled => order.collected,
        OrderKind::Subscribe if period.subscribers == 1 => period.issued_left,
        OrderKind::Subscribe => mul_div(e, period.issued, order.amount, period.subscribed),
        OrderKind::Redeem => mul_div(e, period.paid, order.amount, period.redeeming),
    }
}

fn pay_out(e: &Env, token: &Address, to: &Address, amount: i128) {
    TokenClient::new(e, token).transfer(&e.current_contract_address(), to, &amount);
}
