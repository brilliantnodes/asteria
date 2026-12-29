//! What the fund writes down. Amounts have seven decimals, like every Stellar asset.
pub use fund_terms::{AssetTerms, Roles, Source, Terms};
use soroban_sdk::{contracttype, Address, BytesN, String, Symbol, Vec};

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Role {
    Manager = 0,
    Administrator = 1,
    Reviewer = 2,
    Officer = 3,
    Agent = 4,
}

/// The fund's own accounts. NAV is worked out from these, never from raw balances,
/// so a stray transfer to the contract cannot move the price.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Book {
    /// Dollars that belong to the fund.
    pub cash: i128,
    /// Dollars paid in for orders that have no NAV yet. Not part of the fund.
    pub waiting: i128,
    /// Dollars set aside for investors to collect. Not part of the fund.
    pub owed: i128,
    /// Units held of each asset, in the order of the terms.
    pub units: Vec<i128>,
    /// Tokens that investors left behind and may still collect: dollars first, then each
    /// asset. Not part of the fund.
    pub left: Vec<i128>,
    /// What the feeds last said about each asset, in the same order.
    pub seen: Vec<Seen>,
    /// Shares in issue, including those handed in and not yet cancelled.
    pub shares: i128,
    pub fees_due: i128,
    pub fees_until: u64,
    /// What the fund was worth once the latest period had been dealt.
    pub net_assets: i128,
    /// Expenses and trading costs in the open period.
    pub spent: i128,
    /// Shares handed in and not paid yet.
    pub leaving: i128,
    /// The period taking orders now.
    pub open_period: u32,
    /// The latest period with an approved NAV.
    pub priced: u32,
    /// The oldest period with redemptions still to pay.
    pub queue_from: u32,
    pub payments: u32,
    pub lists: u32,
    /// How many steps the history has.
    pub steps: u32,
    /// The seal on the history. Each step is hashed together with the seal before it, so
    /// whoever has all the steps can prove that none is missing or changed.
    pub seal: BytesN<32>,
}

impl Book {
    /// Whether a closed period still has no NAV.
    pub fn is_nav_due(&self) -> bool {
        self.open_period > self.priced + 1
    }
}

/// What the fund remembers of an asset's price.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Seen {
    /// The latest answer of each of its feeds, the first one first.
    pub heard: Vec<Heard>,
    /// The price that new ones are compared with: the latest live one that the feeds agreed on,
    /// or that two people signed for. Zero until there is one.
    pub trusted: i128,
    /// The moment it speaks of.
    pub trusted_at: u64,
}

/// One feed's latest answer, to notice when it has stopped moving.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Heard {
    pub price: i128,
    /// When the fund first heard exactly this number.
    pub since: u64,
}

/// What the feeds say about one asset at this moment.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct LivePrice {
    /// The price that counts, or zero if none does.
    pub price: i128,
    /// Each feed's own price, or zero if it is silent, too old or has stopped moving.
    pub answers: Vec<i128>,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Standing {
    Unknown = 0,
    Approved = 1,
    Refused = 2,
    Frozen = 3,
}

/// What the fund knows about one wallet.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct WalletFile {
    /// The seal of the name the officer approved: a hash of the name, a secret number and the
    /// wallet. The name itself is never on the ledger.
    pub name: Option<BytesN<32>>,
    pub standing: Standing,
    /// How many times this wallet has asked. The agent and the officer name the request
    /// they mean, so nobody can swap in another name after being screened.
    pub request: u32,
    /// The seal of the name in the latest request.
    pub asked_name: BytesN<32>,
    /// When the latest request was made. Zero once it has been decided.
    pub asked_at: u64,
    /// When the agent screened that request. Zero if it has not.
    ///
    /// The record proves that a screening took place. It says what was checked, never what
    /// was found, because a public result could warn the person screened.
    pub screened_at: u64,
    /// SHA-256 of the agent's private file on the request.
    pub evidence: Option<BytesN<32>>,
    /// The copies of the sanctions lists it was checked against.
    pub lists: Vec<u32>,
    /// The lists that the name in the latest request was proved not to be on.
    pub cleared: Vec<u32>,
    pub decided_at: u64,
    /// From this time on the wallet cannot subscribe, and anyone may lock it. It can still leave.
    pub valid_until: u64,
    /// How many orders it has placed. Orders are numbered from one for each wallet.
    pub orders: u32,
}

/// One copy of an official sanctions list, identified by its fingerprint.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SanctionsList {
    pub name: Symbol,
    pub entries: u32,
    /// SHA-256 of the list as the agent keeps it.
    pub fingerprint: BytesN<32>,
    /// The root of the tree of its names, which proofs are checked against. Anyone can work
    /// it out again from the official list.
    pub root: BytesN<32>,
    pub posted_at: u64,
}

/// One dealing period. Everybody in it is treated alike.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Period {
    pub number: u32,
    pub opened_at: u64,
    /// When it stops taking orders, unless the administrator closes it sooner. It is later if
    /// the period before it still has no NAV then.
    pub ends_at: u64,
    /// Zero until somebody closes it.
    pub closed_at: u64,
    /// Dollars subscribed.
    pub subscribed: i128,
    /// Subscriptions still to be collected, and the shares left for them.
    pub subscribers: u32,
    pub issued: i128,
    pub issued_left: i128,
    /// Shares handed in.
    pub redeeming: i128,
    /// How many of those shares have been paid out so far, and for how much.
    pub redeemed: i128,
    pub paid: i128,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum OrderKind {
    Subscribe = 0,
    Redeem = 1,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum OrderStatus {
    Live = 0,
    /// Paid in full and collected.
    Settled = 1,
    Cancelled = 2,
    /// Taken back after the fund stalled.
    Reclaimed = 3,
    /// Paid with a slice of everything the fund holds.
    InKind = 4,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Order {
    pub kind: OrderKind,
    /// Dollars for a subscription, shares for a redemption.
    pub amount: i128,
    pub period: u32,
    pub placed_at: u64,
    pub status: OrderStatus,
    /// Shares or dollars collected so far, or left behind for later.
    pub collected: i128,
    /// What the investor took in kind: one slice if the order ended that way, or none.
    pub in_kind: Vec<Slice>,
    /// Parts of that slice that the investor left behind and may still collect.
    pub left: Vec<Left>,
}

/// A token that waits in the contract for an investor who left the fund without it.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Left {
    pub token: Address,
    pub amount: i128,
}

/// One investor's exact part of what the fund holds.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Slice {
    /// The shares handed in for it.
    pub shares: i128,
    pub cash: i128,
    /// Units of each asset, in the order of the terms.
    pub units: Vec<i128>,
}

/// What the fund was at the moment a period closed. The NAV of that period is worked out from
/// this and nothing else, however long the signatures take and whatever the market or the
/// manager does meanwhile. If a price was missing or wrong at that moment, or the signatures
/// took too long, the administrator can close the same period again, at a new one.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Closing {
    pub period: u32,
    pub at: u64,
    pub cash: i128,
    /// Units held of each asset, in the order of the terms.
    pub units: Vec<i128>,
    pub shares: i128,
    /// The management fee owed, without the part this period has earned.
    pub fees_due: i128,
    /// What the feeds said about each asset, in the same order.
    pub prices: Vec<ClosingPrice>,
    /// Whether the reviewer has rejected a NAV worked out from this.
    pub rejected: bool,
}

/// The price of one asset at the moment a period closed.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ClosingPrice {
    /// The price that counts, or zero if the feeds were silent. The NAV uses exactly this one.
    pub price: i128,
    /// When the feed took it.
    pub at: u64,
    /// Each feed's own price, or zero if it was silent, too old or had stopped moving.
    pub answers: Vec<i128>,
    /// What the fund remembered at that moment. If the feeds were silent, the administrator's
    /// price has to stay near this one.
    pub trusted: i128,
}

/// One asset in a NAV: what the administrator said and what the feed said at the close.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct NavLine {
    pub symbol: Symbol,
    pub units: i128,
    pub price: i128,
    /// The closing price. Zero when the feed was silent at the close.
    pub feed_price: i128,
    pub feed_at: u64,
    pub value: i128,
}

/// A NAV, first as a proposal and then, once approved, for good.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Nav {
    pub period: u32,
    /// The moment it speaks of: when the period closed, for the last time if that was repeated.
    pub closed_at: u64,
    pub lines: Vec<NavLine>,
    pub cash: i128,
    /// Management fee earned since the last NAV.
    pub fee: i128,
    pub fees_due: i128,
    pub nav: i128,
    pub shares: i128,
    /// Dollars for one whole share. Shown for people; dealing uses the exact ratio.
    pub share_price: i128,
    pub proposed_at: u64,
    /// Zero until the reviewer approves.
    pub approved_at: u64,
    /// True when at least one asset had no closing price, because the feed was silent.
    pub feed_silent: bool,
    pub officer_confirmed: bool,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Purpose {
    /// Buy the asset with this number in the terms, at this price. The amount is in dollars.
    /// Prices have as many decimals as the feed's.
    Buy(u32, i128),
    /// Sell the asset with this number in the terms, at this price. The amount is in units.
    Sell(u32, i128),
    /// Pay a listed payee.
    Expense(Address),
    /// Pay the management fee already earned.
    Fee,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum PaymentStatus {
    Proposed = 0,
    Paid = 1,
    Declined = 2,
    Withdrawn = 3,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Payment {
    pub purpose: Purpose,
    pub amount: i128,
    pub memo: String,
    pub proposed_at: u64,
    pub status: PaymentStatus,
    pub finished_at: u64,
    /// What came back in the same transaction: units bought, or dollars from a sale.
    pub received: i128,
    /// For a trade, what the feed said when it was made, or proposed if it still waits. How far
    /// the manager's price is from this one decides who has to sign.
    pub live_price: i128,
}

/// A role on its way to a new key.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct KeyChange {
    pub role: Role,
    pub new_key: Address,
    pub proposed_by: Address,
    /// Zero until a second role holder approves.
    pub effective_at: u64,
}

/// One line of the fund's history, kept under the name of whoever took the step.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Step {
    /// Its place in the whole fund's history, counted from one.
    pub place: u32,
    pub at: u64,
    pub who: Address,
    pub what: Symbol,
    /// The period, order, payment or list concerned. Zero if none.
    pub number: u32,
    pub wallet: Option<Address>,
    pub note: Option<String>,
}

// What the read functions return.

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Factsheet {
    pub name: String,
    pub roles: Roles,
    pub book: Book,
    pub open_since: u64,
    /// When the open period stops taking orders.
    pub ends_at: u64,
    /// The period waiting for a NAV. Zero if none.
    pub to_price: u32,
    pub nav_waiting: bool,
    pub share_price: i128,
}

/// One token: what the books say must be there, for the fund and for investors who still have
/// something to collect, and what the contract really holds.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Reserve {
    pub token: Address,
    pub in_books: i128,
    pub in_contract: i128,
}

/// The contract note for one order, worked out from the order and its period.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ContractNote {
    pub investor: Address,
    pub number: u32,
    pub order: Order,
    /// True once the order's period has an approved NAV.
    pub priced: bool,
    /// The price of one share at that NAV.
    pub share_price: i128,
    /// What the order has earned so far: shares, or dollars.
    pub due: i128,
    pub to_collect: i128,
    /// Shares still waiting behind the redemption gate.
    pub still_waiting: i128,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Statement {
    pub wallet: Address,
    pub standing: Standing,
    pub at: u64,
    pub shares: i128,
    pub share_price: i128,
    pub value: i128,
    /// The latest orders, newest first.
    pub notes: Vec<ContractNote>,
}
