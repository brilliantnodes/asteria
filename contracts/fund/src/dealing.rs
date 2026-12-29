//! Orders, dealing periods and collecting.
//!
//! Every order of a period is dealt at the one NAV set after the period closes. Investors
//! are never looped over: the period keeps totals, and each order works out its own part
//! when it is collected.
use soroban_sdk::{token::TokenClient, Address, Env, Vec};

use crate::errors::Error;
use crate::math::mul_div;
use crate::nav;
use crate::people;
use crate::store::{self, Key};
use crate::types::*;

pub fn new_period(e: &Env, terms: &Terms, number: u32) -> Period {
    let now = e.ledger().timestamp();
    Period {
        number,
        opened_at: now,
        ends_at: now + terms.period,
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
    if people::has_ended(e, &file) {
        return Err(Error::ApprovalExpired);
    }
    if amount < terms.min_subscription {
        return Err(Error::BelowMinimum);
    }
    let mut book = store::book(e);
    let mut period = store::period(e, book.open_period);
    if !takes_orders(e, &book, &period) {
        return Err(Error::PeriodClosed);
    }
    period.subscribed += amount;
    period.subscribers += 1;
    book.waiting += amount;
    let kind = OrderKind::Subscribe;
    let number = place(e, book, period, investor, file, kind, amount);
    TokenClient::new(e, &terms.currency).transfer(investor, e.current_contract_address(), &amount);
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
    if !takes_orders(e, &book, &period) {
        return Err(Error::PeriodClosed);
    }
    period.redeeming += amount;
    let kind = OrderKind::Redeem;
    let number = place(e, book, period, investor, file, kind, amount);
    people::take_shares(e, investor, amount);
    Ok(number)
}

/// Whether the open period still takes orders. It stops when its time is up, and only some time
/// later can it be closed. Whoever could place an order and close the period right after it
/// would choose the moment, and know the price before everybody else.
///
/// A period goes on while the one before it waits for its NAV, because it cannot be closed then.
fn takes_orders(e: &Env, book: &Book, period: &Period) -> bool {
    period.number > book.priced + 1 || e.ledger().timestamp() < period.ends_at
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
    file.orders += 1;
    let number = file.orders;
    let order = Order {
        kind,
        amount,
        period: period.number,
        placed_at: e.ledger().timestamp(),
        status: OrderStatus::Live,
        collected: 0,
        in_kind: Vec::new(e),
        left: Vec::new(e),
    };
    store::save(e, &Key::Order(investor.clone(), number), &order);
    store::save(e, &Key::Period(period.number), &period);
    store::save(e, &Key::Wallet(investor.clone()), &file);
    let what = match kind {
        OrderKind::Subscribe => "subscribed",
        OrderKind::Redeem => "redemption_asked",
    };
    store::record(e, &mut book, investor, what, number, Some(investor), None);
    number
}

/// Takes an order back while its period still takes orders, or when nobody has been able to
/// close the period for a long time after its end.
pub fn cancel(e: &Env, investor: &Address, number: u32) -> Result<(), Error> {
    let order = own_order(e, investor, number)?;
    let book = store::book(e);
    if order.period != book.open_period {
        return Err(Error::PeriodClosed);
    }
    let period = store::period(e, order.period);
    let stalled = e.ledger().timestamp() >= period.ends_at + store::terms(e).stall;
    if !stalled && !takes_orders(e, &book, &period) {
        return Err(Error::PeriodClosed);
    }
    hand_back(e, investor, number, order, OrderStatus::Cancelled)
}

/// Takes an order back when its period closed long ago and still has no NAV.
///
/// A NAV that waits for a signature shows investors their price, and nobody should be able to
/// pick between it and their money. So the reviewer gets the full time to answer, but at most
/// once more: a NAV that nobody signs cannot hold an order back for ever.
pub fn reclaim(e: &Env, investor: &Address, number: u32) -> Result<(), Error> {
    let order = own_order(e, investor, number)?;
    let period = store::period(e, order.period);
    let unpriced = period.closed_at > 0 && order.period > store::book(e).priced;
    let stall = store::terms(e).stall;
    let since = store::proposal(e).map_or(period.closed_at, |nav| {
        nav.proposed_at.min(period.closed_at + stall)
    });
    if !unpriced || e.ledger().timestamp() < since + stall {
        return Err(Error::NotStalled);
    }
    hand_back(e, investor, number, order, OrderStatus::Reclaimed)
}

pub fn own_order(e: &Env, investor: &Address, number: u32) -> Result<Order, Error> {
    investor.require_auth();
    people::approved(e, investor)?;
    let order = store::order(e, investor, number)?;
    if order.status != OrderStatus::Live {
        return Err(Error::OrderFinished);
    }
    Ok(order)
}

fn hand_back(
    e: &Env,
    investor: &Address,
    number: u32,
    mut order: Order,
    status: OrderStatus,
) -> Result<(), Error> {
    let terms = store::terms(e);
    let mut book = store::book(e);
    let mut period = store::period(e, order.period);
    match order.kind {
        OrderKind::Subscribe => {
            period.subscribed -= order.amount;
            period.subscribers -= 1;
            book.waiting -= order.amount;
        }
        OrderKind::Redeem => period.redeeming -= order.amount,
    }
    order.status = status;
    store::save(e, &Key::Order(investor.clone(), number), &order);
    store::save(e, &Key::Period(period.number), &period);
    let what = if status == OrderStatus::Cancelled {
        "order_cancelled"
    } else {
        "order_reclaimed"
    };
    store::record(e, &mut book, investor, what, number, Some(investor), None);
    match order.kind {
        OrderKind::Subscribe => pay_out(e, &terms.currency, investor, order.amount),
        OrderKind::Redeem => people::give_shares(e, investor, order.amount),
    }
    Ok(())
}

/// Closes the open period and opens the next one at once, so nobody is shut out.
///
/// The administrator may do this after a minimum time. Once the period is over anyone may, but
/// only when every price that was known while it still took orders is too old to count.
///
/// The fund writes down what it holds and what the feeds say at this moment. The NAV is worked
/// out from that later, so an order can neither know its price nor wait for a better one.
pub fn close_period(e: &Env, caller: &Address) -> Result<u32, Error> {
    caller.require_auth();
    let now = e.ledger().timestamp();
    let mut book = store::book(e);
    let mut period = store::period(e, book.open_period);
    let terms = store::terms(e);
    if period.number != book.priced + 1 {
        return Err(Error::EarlierPeriodNotPriced);
    }
    let early = *caller == store::roles(e).administrator
        && now >= period.opened_at + terms.min_period
        && now < period.ends_at;
    if !early && now < period.ends_at + terms.price_max_age {
        return Err(Error::PeriodNotOver);
    }
    nav::strike(e, &terms, &mut book, period.number)?;
    period.closed_at = now;
    store::save(e, &Key::Period(period.number), &period);
    book.open_period += 1;
    let next = new_period(e, &terms, book.open_period);
    store::save(e, &Key::Period(next.number), &next);
    let closed = period.number;
    people::note_from_anyone(e, &mut book, caller, "period_closed", closed, None);
    Ok(closed)
}

/// Sends an investor what their order has earned so far. Anyone may call this, because
/// it can only pay the investor who placed the order.
pub fn collect(e: &Env, investor: &Address, number: u32) -> Result<i128, Error> {
    let mut order = store::order(e, investor, number)?;
    if order.status != OrderStatus::Live {
        return Err(Error::OrderFinished);
    }
    people::approved(e, investor)?;
    let mut book = store::book(e);
    let mut period = store::period(e, order.period);
    if period.number > book.priced {
        return Err(Error::NothingToCollect);
    }
    let amount = earned(e, &order, &period) - order.collected;
    let what = match order.kind {
        OrderKind::Subscribe => {
            period.subscribers -= 1;
            period.issued_left -= amount;
            order.status = OrderStatus::Settled;
            store::save(e, &Key::Period(period.number), &period);
            "shares_collected"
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
            "money_collected"
        }
    };
    order.collected += amount;
    store::save(e, &Key::Order(investor.clone(), number), &order);
    store::record(e, &mut book, investor, what, number, Some(investor), None);
    match order.kind {
        OrderKind::Subscribe => people::give_shares(e, investor, amount),
        OrderKind::Redeem => pay_out(e, &store::terms(e).currency, investor, amount),
    }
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
