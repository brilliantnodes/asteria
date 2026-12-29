//! Money leaving the fund for anyone but an investor.
//!
//! An investment is an exchange at a price that the manager names: the dollars leave and the
//! asset arrives in the same transaction, or nothing happens. The fund measures what really
//! arrived before it accepts.
//!
//! If that price is near the live one, the manager signs alone. The exchange is fair then,
//! whoever is on the other side, and what it costs counts towards a limit. Any other trade has
//! to wait for the reviewer. So does every bill, because that money does not come back.
use soroban_sdk::{
    auth::{ContractContext, InvokerContractAuthEntry, SubContractInvocation},
    contractclient,
    token::TokenClient,
    vec, Address, Env, IntoVal, String, Symbol, Vec,
};

use crate::errors::Error;
use crate::feed::{self, Live};
use crate::math::{is_near, mul_div, part};
use crate::people;
use crate::store::{self, Key};
use crate::types::*;

/// What the fund expects from a counterparty: take `amount` of `give` from `account`, and send
/// back `want` of `take` in the same call, or refuse.
#[allow(dead_code)]
#[contractclient(name = "DeskClient")]
pub trait Desk {
    fn exchange(
        e: Env,
        account: Address,
        give: Address,
        amount: i128,
        take: Address,
        want: i128,
    ) -> i128;
}

/// The manager proposes. A trade near the live price is made at once. For anything else no
/// money moves until the reviewer has signed.
pub fn propose(
    e: &Env,
    caller: &Address,
    purpose: Purpose,
    amount: i128,
    memo: String,
) -> Result<u32, Error> {
    people::only(e, caller, Role::Manager)?;
    if amount <= 0 {
        return Err(Error::BadAmount);
    }
    people::check_text(&memo)?;
    let terms = store::terms(e);
    check_purpose(&terms, &purpose)?;
    let mut book = store::book(e);
    book.payments += 1;
    let number = book.payments;
    let mut payment = Payment {
        purpose,
        amount,
        memo,
        proposed_at: e.ledger().timestamp(),
        status: PaymentStatus::Proposed,
        finished_at: 0,
        received: 0,
        live_price: 0,
    };
    if let Purpose::Buy(asset, price) | Purpose::Sell(asset, price) = payment.purpose {
        let live = feed::live_price(e, &terms, &mut book, asset).ok_or(Error::FeedSilent)?;
        payment.live_price = live.price;
        if is_ordinary(e, &terms, &book, asset, price, &live) {
            make(e, &terms, &mut book, &mut payment)?;
            let status = PaymentStatus::Paid;
            finish(e, &mut book, caller, number, payment, status, None);
            return Ok(number);
        }
    }
    store::save(e, &Key::Payment(number), &payment);
    store::record(e, &mut book, caller, "payment_proposed", number, None, None);
    Ok(number)
}

/// Whether a trade needs nobody but the manager: its price is near the live one, and the live
/// one is near what the fund remembers. Otherwise one wrong number from a feed would be enough
/// for a manager to sell the fund's gold for nearly nothing.
fn is_ordinary(e: &Env, terms: &Terms, book: &Book, asset: u32, price: i128, live: &Live) -> bool {
    let last = book.seen.get_unchecked(asset).trusted;
    is_near(e, price, live.price, terms.tolerance_bps) && feed::is_usual(e, terms, live.price, last)
}

fn check_purpose(terms: &Terms, purpose: &Purpose) -> Result<(), Error> {
    let allowed = match purpose {
        Purpose::Buy(_, price) | Purpose::Sell(_, price) if *price <= 0 => {
            return Err(Error::BadAmount)
        }
        Purpose::Buy(asset, _) | Purpose::Sell(asset, _) => *asset < terms.assets.len(),
        Purpose::Expense(payee) => terms.payees.contains(payee),
        Purpose::Fee => true,
    };
    allowed.then_some(()).ok_or(Error::PayeeNotListed)
}

pub fn withdraw(e: &Env, caller: &Address, number: u32) -> Result<(), Error> {
    people::only(e, caller, Role::Manager)?;
    let payment = waiting(e, number)?;
    let mut book = store::book(e);
    finish(
        e,
        &mut book,
        caller,
        number,
        payment,
        PaymentStatus::Withdrawn,
        None,
    );
    Ok(())
}

pub fn decline(e: &Env, caller: &Address, number: u32, reason: String) -> Result<(), Error> {
    people::only(e, caller, Role::Reviewer)?;
    let payment = waiting(e, number)?;
    people::check_reason(&reason)?;
    let mut book = store::book(e);
    let status = PaymentStatus::Declined;
    finish(e, &mut book, caller, number, payment, status, Some(reason));
    Ok(())
}

/// The reviewer countersigns, and the payment is made in the same transaction.
pub fn approve(e: &Env, caller: &Address, number: u32) -> Result<Payment, Error> {
    people::only(e, caller, Role::Reviewer)?;
    let mut payment = waiting(e, number)?;
    let terms = store::terms(e);
    let mut book = store::book(e);
    make(e, &terms, &mut book, &mut payment)?;
    let status = PaymentStatus::Paid;
    Ok(finish(e, &mut book, caller, number, payment, status, None))
}

/// Moves the money. Whoever has to sign has signed by now.
fn make(e: &Env, terms: &Terms, book: &mut Book, payment: &mut Payment) -> Result<(), Error> {
    let amount = payment.amount;
    match &payment.purpose {
        Purpose::Buy(asset, price) => {
            let live = price_of(e, terms, book, *asset, *price)?;
            payment.live_price = live;
            payment.received = buy(e, terms, book, *asset, amount, *price, live)?;
        }
        Purpose::Sell(asset, price) => {
            let live = price_of(e, terms, book, *asset, *price)?;
            payment.live_price = live;
            payment.received = sell(e, terms, book, *asset, amount, *price, live)?;
        }
        Purpose::Expense(payee) => {
            bear_cost(e, terms, book, amount)?;
            pay(e, terms, book, payee, amount)?;
        }
        Purpose::Fee => {
            if amount > book.fees_due {
                return Err(Error::OverFeesDue);
            }
            book.fees_due -= amount;
            pay(e, terms, book, &terms.fee_payee, amount)?;
        }
    }
    Ok(())
}

fn waiting(e: &Env, number: u32) -> Result<Payment, Error> {
    let payment: Payment = store::load(e, &Key::Payment(number)).ok_or(Error::PaymentNotFound)?;
    if payment.status != PaymentStatus::Proposed {
        return Err(Error::PaymentFinished);
    }
    Ok(payment)
}

fn finish(
    e: &Env,
    book: &mut Book,
    caller: &Address,
    number: u32,
    mut payment: Payment,
    status: PaymentStatus,
    reason: Option<String>,
) -> Payment {
    let what = match status {
        PaymentStatus::Proposed => "payment_proposed",
        PaymentStatus::Paid => "payment_made",
        PaymentStatus::Declined => "payment_declined",
        PaymentStatus::Withdrawn => "payment_withdrawn",
    };
    payment.status = status;
    payment.finished_at = e.ledger().timestamp();
    store::save(e, &Key::Payment(number), &payment);
    store::record(e, book, caller, what, number, None, reason);
    payment
}

fn pay(e: &Env, terms: &Terms, book: &mut Book, to: &Address, amount: i128) -> Result<(), Error> {
    spend_cash(book, amount)?;
    TokenClient::new(e, &terms.currency).transfer(&e.current_contract_address(), to, &amount);
    Ok(())
}

fn spend_cash(book: &mut Book, amount: i128) -> Result<(), Error> {
    if amount > book.cash {
        return Err(Error::NotEnoughCash);
    }
    book.cash -= amount;
    Ok(())
}

/// Counts an expense, or what a trade lost against the feed, towards the period's limit.
///
/// Without this, whoever signs a trade could trade back and forth with the desk and lose a
/// little each time until nothing is left.
///
/// Once a period has closed, those who want to leave get its NAV, whatever the fund spends after
/// that. Only the others bear the cost, so the limit counts only their part.
fn bear_cost(e: &Env, terms: &Terms, book: &mut Book, cost: i128) -> Result<(), Error> {
    if cost <= 0 {
        return Ok(());
    }
    book.spent += cost;
    let theirs = if book.is_nav_due() && book.shares > 0 {
        mul_div(e, book.net_assets, book.shares - book.leaving, book.shares)
    } else {
        book.net_assets
    };
    if book.spent > part(e, theirs, terms.cost_cap_bps) {
        return Err(Error::OverCostCap);
    }
    Ok(())
}

fn buy(
    e: &Env,
    terms: &Terms,
    book: &mut Book,
    asset: u32,
    dollars: i128,
    price: i128,
    live: i128,
) -> Result<i128, Error> {
    if (book.is_nav_due() && book.leaving > 0) || is_overdue(e, terms, book) {
        return Err(Error::RedeemersFirst);
    }
    spend_cash(book, dollars)?;
    let scale = feed::scale(e);
    let token = &terms.assets.get_unchecked(asset).token;
    let want = mul_div(e, dollars, scale, price);
    let units = exchange(e, terms, &terms.currency, dollars, token, want)?;
    let held = book.units.get_unchecked(asset) + units;
    book.units.set(asset, held);

    bear_cost(e, terms, book, dollars - mul_div(e, units, live, scale))?;
    let mut whole = book.cash;
    for (i, units) in book.units.clone().iter().enumerate() {
        if units > 0 {
            // Nobody signs for this asset now, so its price is only read.
            let live = feed::live_price(e, terms, book, i as u32).ok_or(Error::FeedSilent)?;
            whole += mul_div(e, units, live.price, scale);
        }
    }
    if mul_div(e, held, live, scale) > part(e, whole, terms.max_holding_bps) {
        return Err(Error::OverHoldingLimit);
    }
    Ok(units)
}

/// True while a redemption that has passed the gate is still not paid in full.
fn is_overdue(e: &Env, terms: &Terms, book: &Book) -> bool {
    let waited = book.priced.checked_sub(book.queue_from);
    waited.is_some_and(|periods| periods >= terms.gate_max_wait) && {
        let oldest = store::period(e, book.queue_from);
        oldest.redeemed < oldest.redeeming
    }
}

fn sell(
    e: &Env,
    terms: &Terms,
    book: &mut Book,
    asset: u32,
    units: i128,
    price: i128,
    live: i128,
) -> Result<i128, Error> {
    let held = book.units.get_unchecked(asset);
    if units > held {
        return Err(Error::NotEnoughUnits);
    }
    let scale = feed::scale(e);
    let token = &terms.assets.get_unchecked(asset).token;
    let want = mul_div(e, units, price, scale);
    let dollars = exchange(e, terms, token, units, &terms.currency, want)?;
    book.units.set(asset, held - units);
    book.cash += dollars;
    bear_cost(e, terms, book, mul_div(e, units, live, scale) - dollars)?;
    Ok(dollars)
}

/// The live price of the asset being traded at this price. Whoever signs a price near the live
/// one vouches for that as well, so the fund remembers it. But every feed has to stand behind
/// it, unless it is the first. Otherwise many small trades could walk the price away from the
/// missing feed.
fn price_of(
    e: &Env,
    terms: &Terms,
    book: &mut Book,
    asset: u32,
    price: i128,
) -> Result<i128, Error> {
    let live = feed::live_price(e, terms, book, asset).ok_or(Error::FeedSilent)?;
    let counts = live.by_all || book.seen.get_unchecked(asset).trusted == 0;
    if counts && is_near(e, price, live.price, terms.tolerance_bps) {
        feed::trust(book, asset, live.price, e.ledger().timestamp());
    }
    Ok(live.price)
}

/// Exchanges one token for another at the desk and returns what really arrived, which must be
/// what the price in the proposal comes to, or more.
///
/// The fund signs for exactly one transfer of exactly this amount to the desk, so the desk
/// cannot take anything more while it has the call.
///
/// If the desk refuses, the fund says so with a number of its own. The desk's numbers would
/// look like the fund's and mean something else.
fn exchange(
    e: &Env,
    terms: &Terms,
    give: &Address,
    amount: i128,
    take: &Address,
    want: i128,
) -> Result<i128, Error> {
    let fund = e.current_contract_address();
    let taken = TokenClient::new(e, take);
    let before = taken.balance(&fund);
    // This covers the very next call and nothing after it.
    let transfer = ContractContext {
        contract: give.clone(),
        fn_name: Symbol::new(e, "transfer"),
        args: (fund.clone(), terms.desk.clone(), amount).into_val(e),
    };
    e.authorize_as_current_contract(vec![
        e,
        InvokerContractAuthEntry::Contract(SubContractInvocation {
            context: transfer,
            sub_invocations: Vec::new(e),
        }),
    ]);
    let desk = DeskClient::new(e, &terms.desk);
    let done = desk.try_exchange(&fund, give, &amount, take, &want);
    if !matches!(done, Ok(Ok(_))) {
        return Err(Error::ExchangeFailed);
    }
    let received = taken.balance(&fund) - before;
    if received < want {
        return Err(Error::UnfairExchange);
    }
    Ok(received)
}
