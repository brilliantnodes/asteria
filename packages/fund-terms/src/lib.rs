//! What is agreed when a fund opens: its rules and its people.
//!
//! The registry and the fund share these two records and nothing else.
#![no_std]
use soroban_sdk::{contracttype, Address, String, Symbol, Vec};

/// The rules of one fund. They are fixed when it opens and no function changes them.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Terms {
    pub name: String,
    /// The dollar token investors pay in and are paid out in.
    pub currency: Address,
    /// The fund's own share asset.
    pub share: Address,
    /// A price feed with the SEP-40 interface.
    pub feed: Address,
    /// The only counterparty the fund buys from and sells to.
    pub desk: Address,
    /// What the fund may invest in.
    pub assets: Vec<AssetTerms>,
    /// Who may be paid an expense.
    pub payees: Vec<Address>,
    /// Who receives the management fee.
    pub fee_payee: Address,
    /// Sanctions lists that every screening must cover.
    pub required_lists: Vec<Symbol>,
    /// The contract that checks proofs that a sealed name is not on a list. With one, the
    /// officer can approve a screened wallet only after such a proof for every required list.
    pub name_check: Option<Address>,
    /// Price of one share while none are in issue.
    pub first_price: i128,
    pub min_subscription: i128,
    /// How long a dealing period takes orders, in seconds. `price_max_age` after that anyone may
    /// close it.
    pub period: u64,
    /// The administrator may not close a period sooner than this, in seconds. Rushing
    /// through periods would get around the redemption gate. If it is as long as `period`, nobody
    /// can close early, and then nobody can tell an investor when that will happen.
    pub min_period: u64,
    /// How far from the live price the manager may trade without the reviewer, and how far the
    /// feeds of one asset may be from each other. 100 is 1%. A NAV has no such margin: it uses
    /// the closing price.
    pub tolerance_bps: u32,
    /// A feed price older than this many seconds counts as silent.
    pub price_max_age: u64,
    /// So does a price that the fund has seen unchanged for longer than this many seconds. A
    /// feed that has stopped can go on repeating its last number as if it were new.
    pub price_max_still: u64,
    /// How far a price may be from the last one the fund remembers before it needs a second look.
    /// If the feed is silent at the close, this binds all three people who sign such a NAV. If
    /// only some of an asset's feeds are silent, it binds the others. And while a live price is
    /// further away than this, the manager cannot trade without the reviewer.
    pub silent_move_bps: u32,
    /// Most that one period pays to redeemers, as a share of NAV.
    pub gate_bps: u32,
    /// The gate never holds back less than this amount.
    pub gate_floor: i128,
    /// After waiting this many periods, a redemption is no longer gated.
    pub gate_max_wait: u32,
    /// After this many seconds, a redemption that is not fully paid can be taken in kind. The
    /// investor signs alone. Long enough for an ordinary redemption to be paid first.
    pub exit_after: u64,
    /// Largest part of the fund one asset may be, measured after a purchase.
    pub max_holding_bps: u32,
    /// Most that expenses and trading costs may add up to in one period, as a share of the fund.
    /// This is all that the manager, alone or with the reviewer, could waste, as long as the price
    /// feed is right. A trade at a stale price loses more than the fund can notice.
    pub cost_cap_bps: u32,
    /// Management fee a year.
    pub fee_bps: u32,
    /// Longest a wallet approval may last, in seconds.
    pub max_approval: u64,
    /// How long after a close its NAV can be signed, in seconds. Then its prices are too old: a
    /// signer who could wait for ever could wait until they suit somebody. The administrator has
    /// to close the period again.
    pub sign_within: u64,
    /// After this many seconds without a NAV, orders can be taken back.
    pub stall: u64,
    /// Notice before a replaced key takes effect, in seconds.
    pub key_notice: u64,
}

/// One asset the fund may hold, and the symbol the feed knows it by.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AssetTerms {
    pub token: Address,
    pub symbol: Symbol,
    /// Other feeds to compare with, up to two. All that answer have to agree, or none counts.
    /// While one of them is silent, the others can move the price only by `silent_move_bps` a NAV.
    pub others: Vec<Source>,
}

/// One more price feed, and the symbol it knows the asset by.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Source {
    pub feed: Address,
    pub symbol: Symbol,
}

/// Five different addresses. None of them can invest.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Roles {
    pub manager: Address,
    pub administrator: Address,
    pub reviewer: Address,
    pub officer: Address,
    pub agent: Address,
}
