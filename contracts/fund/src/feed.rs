//! Reading the price feed through SEP-40, the interface Reflector uses.
use soroban_sdk::{contractclient, contracttype, Address, Env, Symbol};

use crate::math::is_near;
use crate::store;
use crate::types::*;

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum FeedAsset {
    Stellar(Address),
    Other(Symbol),
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PriceData {
    pub price: i128,
    pub timestamp: u64,
}

#[allow(dead_code)]
#[contractclient(name = "FeedClient")]
pub trait Feed {
    fn decimals(e: Env) -> u32;
    fn lastprice(e: Env, asset: FeedAsset) -> Option<PriceData>;
}

/// The price of one asset that counts now, or nothing if the feeds are silent. The fund
/// remembers what it heard, so the book has to be saved afterwards.
///
/// The first feed counts unless its price is too old or has not moved for too long. The
/// other feeds of the asset have to agree with it. If the first is silent, they stand in.
pub fn live_price(e: &Env, terms: &Terms, book: &mut Book, asset: u32) -> Option<PriceData> {
    let AssetTerms { symbol, others, .. } = terms.assets.get_unchecked(asset);
    let mut seen = book.seen.get_unchecked(asset);
    let now = e.ledger().timestamp();
    let mut found = ask(e, terms, &terms.feed, &symbol).filter(|found| {
        if found.price != seen.price {
            seen.price = found.price;
            seen.since = now;
        }
        now - seen.since <= terms.price_max_still
    });
    let mut agreed = true;
    for source in others.iter() {
        let other = ask(e, terms, &source.feed, &source.symbol);
        if let (Some(one), Some(two)) = (&found, &other) {
            agreed &= is_near(e, two.price, one.price, terms.tolerance_bps);
        }
        found = found.or(other);
    }
    let found = found.filter(|_| agreed);
    if let Some(found) = &found {
        seen.trusted = found.price;
    }
    book.seen.set(asset, seen);
    found
}

/// One feed's latest price: nothing if it fails, does not know the asset, or gives a price
/// that makes no sense or is too old. A feed that fails outright does not fail the fund.
fn ask(e: &Env, terms: &Terms, feed: &Address, symbol: &Symbol) -> Option<PriceData> {
    let answer = FeedClient::new(e, feed).try_lastprice(&FeedAsset::Other(symbol.clone()));
    let Ok(Ok(Some(found))) = answer else {
        return None;
    };
    let fresh = found.timestamp.saturating_add(terms.price_max_age) >= e.ledger().timestamp();
    (found.price > 0 && fresh).then_some(found)
}

/// How many feed price units make one dollar.
pub fn scale(e: &Env) -> i128 {
    10i128.pow(store::feed_decimals(e))
}
