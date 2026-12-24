//! Money leaving the fund for anyone but an investor. Two people sign, always.
//!
//! An investment is an exchange: the dollars leave and the asset arrives in the same
//! transaction, or nothing happens. The fund measures what really arrived and compares
//! it with the price feed before it accepts.
use soroban_sdk::{
    auth::{ContractContext, InvokerContractAuthEntry, SubContractInvocation},
    contractclient,
    token::TokenClient,
    vec, Address, Env, IntoVal, String, Symbol, Vec,
};

use crate::errors::Error;
use crate::feed;
use crate::math::{mul_div, part};
use crate::people;
use crate::store::{self, Key};
use crate::types::*;

/// What the fund expects from a counterparty: take `amount` of `give` from `account`,
/// and send back `take` in the same call.
#[allow(dead_code)]
#[contractclient(name = "DeskClient")]
pub trait Desk {
    fn exchange(e: Env, account: Address, give: Address, amount: i128, take: Address) -> i128;
}

/// The manager proposes. No money moves.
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
    check_purpose(&store::terms(e), &purpose)?;
    let mut book = store::book(e);
    book.payments += 1;
    let number = book.payments;
    let payment = Payment {
        purpose,
        amount,
        memo,
        proposed_at: e.ledger().timestamp(),
        status: PaymentStatus::Proposed,
        finished_at: 0,
        received: 0,
    };
    store::save(e, &Key::Payment(number), &payment);
    store::record(e, &mut book, caller, "payment_proposed", number, None, None);
    Ok(number)
}

fn check_purpose(terms: &Terms, purpose: &Purpose) -> Result<(), Error> {
    let allowed = match purpose {
        Purpose::Buy(asset) | Purpose::Sell(asset) => *asset < terms.assets.len(),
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
    if store::proposal(e).is_some() {
        return Err(Error::NavIsWaiting);
    }
    let terms = store::terms(e);
    let mut book = store::book(e);
    let amount = payment.amount;
    match &payment.purpose {
        Purpose::Buy(asset) => payment.received = buy(e, &terms, &mut book, *asset, amount)?,
        Purpose::Sell(asset) => payment.received = sell(e, &terms, &mut book, *asset, amount)?,
        Purpose::Expense(payee) => {
            bear_cost(e, &terms, &mut book, amount)?;
            pay(e, &terms, &mut book, payee, amount)?;
        }
        Purpose::Fee => {
            if amount > book.fees_due {
                return Err(Error::OverFeesDue);
            }
            book.fees_due -= amount;
            pay(e, &terms, &mut book, &terms.fee_payee, amount)?;
        }
    }
    let status = PaymentStatus::Paid;
    Ok(finish(e, &mut book, caller, number, payment, status, None))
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
/// Without this, a manager and a reviewer working with the desk could trade back and forth
/// and lose a little each time until nothing is left.
fn bear_cost(e: &Env, terms: &Terms, book: &mut Book, cost: i128) -> Result<(), Error> {
    book.spent += cost;
    if book.spent > part(e, book.net_assets, terms.cost_cap_bps) {
        return Err(Error::OverCostCap);
    }
    Ok(())
}

fn buy(e: &Env, terms: &Terms, book: &mut Book, asset: u32, dollars: i128) -> Result<i128, Error> {
    if is_overdue(e, terms, book) {
        return Err(Error::RedeemersFirst);
    }
    spend_cash(book, dollars)?;
    let token = &terms.assets.get_unchecked(asset).token;
    let units = exchange(e, terms, &terms.currency, dollars, token)?;
    let held = book.units.get_unchecked(asset) + units;
    book.units.set(asset, held);

    let scale = feed::scale(e);
    let price = price_of(e, terms, book, asset)?;
    check_exchange(e, terms, book, dollars, mul_div(e, units, price, scale))?;
    let mut whole = book.cash;
    for (i, units) in book.units.clone().iter().enumerate() {
        if units > 0 {
            // Nobody signs for this asset now, so its price is only read.
            let live = feed::live_price(e, terms, book, i as u32).ok_or(Error::FeedSilent)?;
            whole += mul_div(e, units, live.price, scale);
        }
    }
    if mul_div(e, held, price, scale) > part(e, whole, terms.max_holding_bps) {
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

fn sell(e: &Env, terms: &Terms, book: &mut Book, asset: u32, units: i128) -> Result<i128, Error> {
    let held = book.units.get_unchecked(asset);
    if units > held {
        return Err(Error::NotEnoughUnits);
    }
    let token = &terms.assets.get_unchecked(asset).token;
    let dollars = exchange(e, terms, token, units, &terms.currency)?;
    book.units.set(asset, held - units);
    book.cash += dollars;

    let worth = mul_div(e, units, price_of(e, terms, book, asset)?, feed::scale(e));
    check_exchange(e, terms, book, worth, dollars)?;
    Ok(dollars)
}

/// The live price of the asset being traded. The fund remembers it if every feed stands behind
/// it, or if it is the first. Otherwise many small trades could walk the price away from the
/// missing feed.
fn price_of(e: &Env, terms: &Terms, book: &mut Book, asset: u32) -> Result<i128, Error> {
    let live = feed::live_price(e, terms, book, asset).ok_or(Error::FeedSilent)?;
    if live.by_all || book.seen.get_unchecked(asset).trusted == 0 {
        feed::trust(book, asset, live.price);
    }
    Ok(live.price)
}

/// Compares what the fund gave with what it got, both in dollars at the feed's price.
fn check_exchange(
    e: &Env,
    terms: &Terms,
    book: &mut Book,
    gave: i128,
    got: i128,
) -> Result<(), Error> {
    let lost = (gave - got).max(0);
    if lost > part(e, gave, terms.tolerance_bps) {
        return Err(Error::UnfairExchange);
    }
    bear_cost(e, terms, book, lost)
}

/// Exchanges one token for another at the desk and returns what really arrived.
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
    let done = DeskClient::new(e, &terms.desk).try_exchange(&fund, give, &amount, take);
    if !matches!(done, Ok(Ok(_))) {
        return Err(Error::ExchangeFailed);
    }
    Ok(taken.balance(&fund) - before)
}
