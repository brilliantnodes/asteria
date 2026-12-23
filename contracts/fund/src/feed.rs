//! Reading the price feed through SEP-40, the interface Reflector uses.
use soroban_sdk::{contractclient, contracttype, Env, Symbol};

use crate::store;
use crate::types::Terms;

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum FeedAsset {
    Stellar(soroban_sdk::Address),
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

/// The latest price of one asset, or nothing if the feed is silent: no answer,
/// a price that makes no sense, or one that is too old. A feed that fails outright
/// counts as silent too, so a broken feed cannot lock investors in.
pub fn live_price(e: &Env, terms: &Terms, symbol: &Symbol) -> Option<PriceData> {
    let answer = FeedClient::new(e, &terms.feed).try_lastprice(&FeedAsset::Other(symbol.clone()));
    let Ok(Ok(Some(found))) = answer else {
        return None;
    };
    let now = e.ledger().timestamp();
    let fresh = found.timestamp.saturating_add(terms.price_max_age) >= now;
    (found.price > 0 && fresh).then_some(found)
}

/// How many feed price units make one dollar.
pub fn scale(e: &Env) -> i128 {
    10i128.pow(store::feed_decimals(e))
}
