//! The fund's share price, offered to other contracts through SEP-40: the same interface
//! that Reflector uses and that this fund reads its own prices from.
//!
//! A lending market, a wallet or another fund can read what a share is worth without
//! learning anything about Asteria. Every price here was signed by two people.
use soroban_sdk::{Address, Env, Vec};

use crate::feed::{FeedAsset, PriceData};
use crate::store;
use crate::types::*;

/// Most prices one read returns.
const PAGE: u32 = 20;

/// The latest price of a share, if this is the fund's share and a NAV was ever approved.
pub fn latest(e: &Env, asset: &FeedAsset) -> Option<PriceData> {
    of_period(e, asset, store::book(e).priced)
}

/// The price that counted at a moment in the past: the last one taken at or before it.
pub fn at(e: &Env, asset: &FeedAsset, moment: u64) -> Option<PriceData> {
    // Prices are in order of time, so each look halves the periods that are left.
    let (mut before, mut after) = (0, store::book(e).priced + 1);
    while after - before > 1 {
        let middle = before + (after - before) / 2;
        match of_period(e, asset, middle) {
            Some(found) if found.timestamp <= moment => before = middle,
            _ => after = middle,
        }
    }
    of_period(e, asset, before)
}

/// Up to twenty prices, the newest first.
pub fn last(e: &Env, asset: &FeedAsset, records: u32) -> Option<Vec<PriceData>> {
    let priced = store::book(e).priced;
    let oldest = priced.saturating_sub(records.min(PAGE));
    let periods = (oldest + 1..=priced).rev();
    let found = Vec::from_iter(e, periods.filter_map(|period| of_period(e, asset, period)));
    (!found.is_empty()).then_some(found)
}

fn of_period(e: &Env, asset: &FeedAsset, period: u32) -> Option<PriceData> {
    let share: Address = store::terms(e).share;
    if *asset != FeedAsset::Stellar(share) {
        return None;
    }
    store::nav(e, period).map(|nav: Nav| PriceData {
        price: nav.share_price,
        timestamp: nav.proposed_at,
    })
}
