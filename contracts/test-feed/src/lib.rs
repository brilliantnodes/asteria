//! A price feed for the tests, with the SEP-40 functions the fund uses. Anyone can set a
//! price, so it is never deployed: on testnet the fund reads Reflector.
#![no_std]
use soroban_sdk::{contract, contractimpl, contracttype, Address, Env, Symbol};

#[contracttype]
#[derive(Clone)]
pub enum FeedAsset {
    Stellar(Address),
    Other(Symbol),
}

#[contracttype]
#[derive(Clone)]
pub struct PriceData {
    pub price: i128,
    pub timestamp: u64,
}

#[contracttype]
enum Key {
    Price(Symbol),
    Broken,
}

#[contract]
pub struct TestFeed;

#[contractimpl]
impl TestFeed {
    /// Sets a price as of now.
    pub fn set(e: Env, symbol: Symbol, price: i128) {
        let timestamp = e.ledger().timestamp();
        let found = PriceData { price, timestamp };
        e.storage().instance().set(&Key::Price(symbol), &found);
    }

    pub fn forget(e: Env, symbol: Symbol) {
        e.storage().instance().remove(&Key::Price(symbol));
    }

    /// Makes every price request fail, like a feed that has stopped working.
    pub fn break_down(e: Env, broken: bool) {
        e.storage().instance().set(&Key::Broken, &broken);
    }

    pub fn decimals(_e: Env) -> u32 {
        14
    }

    pub fn lastprice(e: Env, asset: FeedAsset) -> Option<PriceData> {
        let own = e.storage().instance();
        assert!(!own.get(&Key::Broken).unwrap_or(false), "feed is down");
        match asset {
            FeedAsset::Other(symbol) => own.get(&Key::Price(symbol)),
            FeedAsset::Stellar(_) => None,
        }
    }
}
