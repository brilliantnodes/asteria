//! An investment fund whose rules are code.
//!
//! The contract holds the fund's money, is the only administrator of its share asset, and
//! refuses every call that breaks its terms. There is no owner and no upgrade function.
//!
//! * Two people sign every NAV, at the prices of the moment its period closed ([`nav`]).
//! * The manager trades alone only near the live price. Two people sign any other trade and
//!   every bill ([`payments`]).
//! * Only wallets the compliance officer approved can hold shares ([`people`]).
//! * Every order of a period is dealt at one NAV, and investors collect ([`dealing`]).
//! * An investor who has waited too long can leave without anybody ([`leaving`]).
//! * Other contracts can read the share price like any other price feed ([`quote`]).
#![no_std]

mod dealing;
mod errors;
mod events;
mod feed;
mod leaving;
mod math;
mod nav;
mod opening;
mod payments;
mod people;
mod quote;
mod store;
#[cfg(test)]
mod test;
mod types;
mod views;

use soroban_sdk::{contract, contractimpl, Address, BytesN, Env, Map, String, Symbol, Vec};

pub use errors::Error;
pub use feed::{FeedAsset, PriceData};
pub use types::*;

#[contract]
pub struct Fund;

#[contractimpl]
impl Fund {
    /// Opens the fund. Its share asset must already name this contract as administrator.
    pub fn __constructor(e: Env, terms: Terms, roles: Roles) -> Result<(), Error> {
        opening::open(&e, terms, roles)
    }

    // ---- Investors ----

    /// Asks to be screened, and opens the wallet to the share asset, still locked. `name` is
    /// a seal of the investor's name. Returns the number of the request, counted for each
    /// wallet.
    pub fn ask_screening(e: Env, investor: Address, name: BytesN<32>) -> Result<u32, Error> {
        people::ask_screening(&e, &investor, name)
    }

    /// Shows that the sealed name is not on these lists, by their numbers, without telling it.
    /// Anyone may send the proofs.
    pub fn prove_name(e: Env, wallet: Address, proofs: Map<u32, BytesN<384>>) -> Result<(), Error> {
        people::prove_name(&e, &wallet, proofs)
    }

    /// Pays dollars in for the open period. Returns the number of the order,
    /// counted for each investor.
    pub fn subscribe(e: Env, investor: Address, amount: i128) -> Result<u32, Error> {
        dealing::subscribe(&e, &investor, amount)
    }

    /// Hands shares in for the open period. Returns the number of the order,
    /// counted for each investor.
    pub fn redeem(e: Env, investor: Address, shares: i128) -> Result<u32, Error> {
        dealing::redeem(&e, &investor, shares)
    }

    /// Takes an order back while its period takes orders.
    pub fn cancel(e: Env, investor: Address, order: u32) -> Result<(), Error> {
        dealing::cancel(&e, &investor, order)
    }

    /// Takes an order back when the fund has stalled.
    pub fn reclaim(e: Env, investor: Address, order: u32) -> Result<(), Error> {
        dealing::reclaim(&e, &investor, order)
    }

    /// Sends the investor what an order has earned. Anyone may call this.
    pub fn collect(e: Env, investor: Address, order: u32) -> Result<i128, Error> {
        dealing::collect(&e, &investor, order)
    }

    /// Ends a redemption that has waited too long, with an exact slice of everything the fund
    /// holds. The investor signs alone. `without` names tokens to leave behind for now.
    pub fn leave_in_kind(
        e: Env,
        investor: Address,
        order: u32,
        without: Vec<Address>,
    ) -> Result<Slice, Error> {
        leaving::leave(&e, &investor, order, without)
    }

    /// Sends the investor a token they left behind. Anyone may call this.
    pub fn collect_left(
        e: Env,
        investor: Address,
        order: u32,
        token: Address,
    ) -> Result<i128, Error> {
        leaving::collect_left(&e, &investor, order, &token)
    }

    // ---- The agent, which can only recommend ----

    /// Publishes the fingerprint of a sanctions list. Returns the list number.
    pub fn post_list(
        e: Env,
        agent: Address,
        name: Symbol,
        entries: u32,
        fingerprint: BytesN<32>,
        root: BytesN<32>,
    ) -> Result<u32, Error> {
        people::post_list(&e, &agent, name, entries, fingerprint, root)
    }

    /// Records that a wallet was screened against the current lists.
    pub fn recommend(
        e: Env,
        agent: Address,
        wallet: Address,
        request: u32,
        evidence: BytesN<32>,
        lists: Vec<u32>,
    ) -> Result<(), Error> {
        people::recommend(&e, &agent, &wallet, request, evidence, lists)
    }

    // ---- The compliance officer ----

    /// Approves or refuses a wallet the agent has screened, on exactly this report.
    pub fn decide(
        e: Env,
        officer: Address,
        wallet: Address,
        request: u32,
        evidence: BytesN<32>,
        approve: bool,
        valid_until: u64,
    ) -> Result<(), Error> {
        people::decide(
            &e,
            &officer,
            &wallet,
            request,
            evidence,
            approve,
            valid_until,
        )
    }

    /// Approves or refuses a wallet without the agent. The reason is public.
    pub fn decide_unscreened(
        e: Env,
        officer: Address,
        wallet: Address,
        request: u32,
        approve: bool,
        valid_until: u64,
        reason: String,
    ) -> Result<(), Error> {
        people::decide_unscreened(&e, &officer, &wallet, request, approve, valid_until, reason)
    }

    /// Ends an approval, so that the wallet can only leave. For the officer at any time, and
    /// for anyone once the approval has run out.
    pub fn end_approval(e: Env, caller: Address, wallet: Address) -> Result<(), Error> {
        people::end_approval(&e, &caller, &wallet)
    }

    /// Stops a wallet from receiving, sending or collecting. The reason is public.
    pub fn freeze(e: Env, officer: Address, wallet: Address, reason: String) -> Result<(), Error> {
        people::freeze(&e, &officer, &wallet, reason)
    }

    pub fn unfreeze(e: Env, officer: Address, wallet: Address) -> Result<(), Error> {
        people::unfreeze(&e, &officer, &wallet)
    }

    /// Signs exactly this NAV as third person, when the price feed was silent at the close.
    pub fn confirm_without_feed(e: Env, officer: Address, nav: i128) -> Result<(), Error> {
        nav::confirm_without_feed(&e, &officer, nav)
    }

    // ---- The price feeds ----

    /// Makes the fund ask its price feeds now, so that it notices when one has stopped moving.
    /// Anyone may call this.
    pub fn listen(e: Env) -> Vec<LivePrice> {
        feed::listen(&e)
    }

    // ---- The administrator ----

    /// Closes the open period and opens the next. The fund keeps what it holds and the feeds'
    /// prices of this moment for the NAV. Anyone may do this some time after the period's end.
    pub fn close_period(e: Env, caller: Address) -> Result<u32, Error> {
        dealing::close_period(&e, &caller)
    }

    /// Closes the same period again, at the prices of this moment, if a price was missing or
    /// had jumped, or the reviewer rejected the NAV.
    pub fn close_again(e: Env, administrator: Address) -> Result<(), Error> {
        nav::strike_again(&e, &administrator)
    }

    /// Proposes the NAV of the closed period, with one price for each asset in the terms. Each
    /// has to be exactly the closing price.
    pub fn propose_nav(e: Env, administrator: Address, prices: Vec<i128>) -> Result<Nav, Error> {
        nav::propose(&e, &administrator, prices)
    }

    // ---- The reviewer ----

    /// Approves exactly this NAV and deals the period.
    pub fn approve_nav(e: Env, reviewer: Address, nav: i128) -> Result<Nav, Error> {
        nav::approve(&e, &reviewer, nav)
    }

    pub fn reject_nav(e: Env, reviewer: Address, reason: String) -> Result<(), Error> {
        nav::reject(&e, &reviewer, reason)
    }

    /// Countersigns a trade or a bill and makes it.
    pub fn approve_payment(e: Env, reviewer: Address, payment: u32) -> Result<Payment, Error> {
        payments::approve(&e, &reviewer, payment)
    }

    pub fn decline_payment(
        e: Env,
        reviewer: Address,
        payment: u32,
        reason: String,
    ) -> Result<(), Error> {
        payments::decline(&e, &reviewer, payment, reason)
    }

    // ---- The manager ----

    /// Proposes a trade or a bill. A trade at a price near the live one is made at once.
    /// Anything else waits for the reviewer, and no money moves. Returns its number.
    pub fn propose_payment(
        e: Env,
        manager: Address,
        purpose: Purpose,
        amount: i128,
        memo: String,
    ) -> Result<u32, Error> {
        payments::propose(&e, &manager, purpose, amount, memo)
    }

    pub fn withdraw_payment(e: Env, manager: Address, payment: u32) -> Result<(), Error> {
        payments::withdraw(&e, &manager, payment)
    }

    // ---- Replacing a lost key: two role holders, a notice period, and the new key ----

    pub fn propose_key(e: Env, caller: Address, role: Role, new_key: Address) -> Result<(), Error> {
        people::propose_key(&e, &caller, role, new_key)
    }

    pub fn approve_key(e: Env, caller: Address, role: Role, new_key: Address) -> Result<(), Error> {
        people::approve_key(&e, &caller, role, new_key)
    }

    /// Stops a change: for the present holder of the role or whoever proposed it, and for
    /// any role holder until a second one has agreed.
    pub fn object_key(e: Env, caller: Address) -> Result<(), Error> {
        people::object_key(&e, &caller)
    }

    /// Signed by the new key, once the notice is over.
    pub fn complete_key(e: Env, role: Role) -> Result<(), Error> {
        people::complete_key(&e, role)
    }

    // ---- Reading ----

    pub fn factsheet(e: Env) -> Factsheet {
        views::factsheet(&e)
    }

    /// What the books say must be in the contract, next to what it really holds.
    pub fn reserves(e: Env) -> Vec<Reserve> {
        views::reserves(&e)
    }

    pub fn terms(e: Env) -> Terms {
        store::terms(&e)
    }

    pub fn wallet(e: Env, wallet: Address) -> Option<WalletFile> {
        store::wallet(&e, &wallet)
    }

    pub fn list(e: Env, number: u32) -> Option<SanctionsList> {
        store::load(&e, &store::Key::List(number))
    }

    pub fn period(e: Env, number: u32) -> Option<Period> {
        store::load(&e, &store::Key::Period(number))
    }

    /// The contract note for one order.
    pub fn note(e: Env, investor: Address, order: u32) -> Result<ContractNote, Error> {
        views::note(&e, &investor, order)
    }

    pub fn statement(e: Env, wallet: Address) -> Statement {
        views::statement(&e, &wallet)
    }

    /// What the fund held, and at which prices, when the period that waits for its NAV closed.
    pub fn closing(e: Env) -> Option<Closing> {
        views::closing(&e)
    }

    /// The NAV waiting for approval.
    pub fn nav_waiting(e: Env) -> Option<Nav> {
        store::proposal(&e)
    }

    /// The approved NAV of a period.
    pub fn nav_record(e: Env, period: u32) -> Option<Nav> {
        store::nav(&e, period)
    }

    pub fn payment(e: Env, number: u32) -> Option<Payment> {
        store::load(&e, &store::Key::Payment(number))
    }

    /// What one person did, from their own step number `first` on.
    pub fn trail(e: Env, who: Address, first: u32) -> Vec<Step> {
        views::trail(&e, &who, first)
    }

    // ---- The share price, for other contracts (SEP-40) ----

    /// What prices are counted in: the fund's dollar.
    pub fn base(e: Env) -> FeedAsset {
        FeedAsset::Stellar(store::terms(&e).currency)
    }

    /// The one asset priced here: the fund's share.
    pub fn assets(e: Env) -> Vec<FeedAsset> {
        Vec::from_array(&e, [FeedAsset::Stellar(store::terms(&e).share)])
    }

    pub fn decimals(_e: Env) -> u32 {
        math::DECIMALS
    }

    /// The usual time between two prices, in seconds.
    pub fn resolution(e: Env) -> u32 {
        u32::try_from(store::terms(&e).period).unwrap_or(u32::MAX)
    }

    pub fn lastprice(e: Env, asset: FeedAsset) -> Option<PriceData> {
        quote::latest(&e, &asset)
    }

    /// The price that counted at this time.
    pub fn price(e: Env, asset: FeedAsset, timestamp: u64) -> Option<PriceData> {
        quote::at(&e, &asset, timestamp)
    }

    /// The latest prices, the newest first, up to twenty.
    pub fn prices(e: Env, asset: FeedAsset, records: u32) -> Option<Vec<PriceData>> {
        quote::last(&e, &asset, records)
    }
}
