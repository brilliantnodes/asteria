//! Where everything is kept.
//!
//! Records that grow with use each have their own entry, so no call ever loads a list of
//! investors. A transaction names its entries before it is sent, so orders and history are
//! numbered for each person, not for the whole fund: with one shared counter, two investors
//! acting in the same few seconds would aim at the same entry and one of them would fail.
use soroban_sdk::{
    contracttype, xdr::ToXdr, Address, Env, IntoVal, String, Symbol, TryFromVal, Val,
};

use crate::errors::Error;
use crate::events::Recorded;
use crate::types::*;

const DAY: u32 = 17_280; // ledgers, at five seconds each
const KEEP_FOR: u32 = 120 * DAY;
const RENEW_BELOW: u32 = 100 * DAY;

#[contracttype]
pub enum Key {
    // In the contract's own entry, loaded with every call.
    Terms,
    Roles,
    Book,
    FeedDecimals,
    Handover,
    // One entry each.
    Wallet(Address),
    Order(Address, u32),
    Period(u32),
    /// Of the latest period that closed.
    Closing,
    Proposal,
    Nav(u32),
    Payment(u32),
    List(u32),
    LatestList(Symbol),
    StepsBy(Address),
    Step(Address, u32),
}

pub fn terms(e: &Env) -> Terms {
    fixed(e, &Key::Terms)
}

pub fn roles(e: &Env) -> Roles {
    fixed(e, &Key::Roles)
}

pub fn book(e: &Env) -> Book {
    fixed(e, &Key::Book)
}

pub fn feed_decimals(e: &Env) -> u32 {
    fixed(e, &Key::FeedDecimals)
}

/// Reads an entry that the constructor always writes.
fn fixed<T: TryFromVal<Env, Val>>(e: &Env, key: &Key) -> T {
    e.storage().instance().get(key).unwrap()
}

/// Writes to the contract's own entry and keeps it, and the code, alive.
pub fn put<T: IntoVal<Env, Val>>(e: &Env, key: &Key, value: &T) {
    let own = e.storage().instance();
    own.set(key, value);
    own.extend_ttl(RENEW_BELOW, KEEP_FOR);
}

pub fn load<T: TryFromVal<Env, Val>>(e: &Env, key: &Key) -> Option<T> {
    e.storage().persistent().get(key)
}

pub fn save<T: IntoVal<Env, Val>>(e: &Env, key: &Key, value: &T) {
    let entries = e.storage().persistent();
    entries.set(key, value);
    entries.extend_ttl(key, RENEW_BELOW, KEEP_FOR);
}

pub fn remove(e: &Env, key: &Key) {
    e.storage().persistent().remove(key);
}

pub fn wallet(e: &Env, wallet: &Address) -> Option<WalletFile> {
    load(e, &Key::Wallet(wallet.clone()))
}

pub fn order(e: &Env, investor: &Address, number: u32) -> Result<Order, Error> {
    load(e, &Key::Order(investor.clone(), number)).ok_or(Error::OrderNotFound)
}

/// Periods are written when they open, so any number up to the open one exists.
pub fn period(e: &Env, number: u32) -> Period {
    load(e, &Key::Period(number)).unwrap()
}

pub fn nav(e: &Env, period: u32) -> Option<Nav> {
    load(e, &Key::Nav(period))
}

pub fn closing(e: &Env) -> Option<Closing> {
    load(e, &Key::Closing)
}

pub fn proposal(e: &Env) -> Option<Nav> {
    load(e, &Key::Proposal)
}

/// Whether this person has taken a step in the history, or has held a role.
pub fn is_known(e: &Env, who: &Address) -> bool {
    e.storage().persistent().has(&Key::StepsBy(who.clone()))
}

/// Keeps a place in the history for someone who gives up a role, even if they never took a step.
pub fn remember(e: &Env, who: &Address) {
    if !is_known(e, who) {
        save(e, &Key::StepsBy(who.clone()), &0u32);
    }
}

/// Adds one line to the fund's history, in the contract and as an event.
/// Public nodes forget events after about a week. The contract does not.
pub fn record(
    e: &Env,
    book: &mut Book,
    who: &Address,
    what: &str,
    number: u32,
    wallet: Option<&Address>,
    note: Option<String>,
) {
    book.steps += 1;
    let step = Step {
        place: book.steps,
        at: e.ledger().timestamp(),
        who: who.clone(),
        what: Symbol::new(e, what),
        number,
        wallet: wallet.cloned(),
        note,
    };
    let count = Key::StepsBy(who.clone());
    let own = load(e, &count).unwrap_or(0u32) + 1;
    save(e, &count, &own);
    save(e, &Key::Step(who.clone(), own), &step);
    let mut sealed = book.seal.clone().to_bytes();
    sealed.append(&step.clone().to_xdr(e));
    book.seal = e.crypto().sha256(&sealed).to_bytes();
    put(e, &Key::Book, book);
    Recorded {
        what: step.what.clone(),
        who: step.who.clone(),
        step,
    }
    .publish(e);
}
