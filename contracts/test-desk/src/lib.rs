//! A stand-in for a broker, for test money only.
//!
//! It exchanges dollar tokens for test assets at any price that leaves it a small margin over
//! the price feed. It is in charge of the test tokens, so it creates what it sells, and it
//! gives test dollars to anyone who asks. Nobody holds a key to it.
//!
//! A real fund would name a real venue here. The fund does not trust the desk: it signs for
//! one exact transfer, measures what arrives, and undoes everything if that is less than
//! agreed.
#![no_std]
use soroban_sdk::{
    contract, contractclient, contracterror, contractimpl, contracttype,
    token::{StellarAssetClient, TokenClient},
    Address, Env, Map, Symbol, Vec,
};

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

#[allow(dead_code)]
#[contractclient(name = "FeedClient")]
pub trait Feed {
    fn decimals(e: Env) -> u32;
    fn lastprice(e: Env, asset: FeedAsset) -> Option<PriceData>;
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    NotSoldHere = 1,
    NoPrice = 2,
    BadAmount = 3,
    /// The desk has too little of a token that it cannot create itself.
    OutOfStock = 4,
    /// The desk does not sell below its price, or buy above it.
    PriceTooGood = 5,
}

#[contracttype]
enum Key {
    Feed,
    Dollars,
    Assets,
    MarginBps,
}

const UNIT: i128 = 10_000_000;
/// Test dollars handed out at a time.
const GIFT: i128 = 1_000 * UNIT;

#[contract]
pub struct TestDesk;

#[contractimpl]
impl TestDesk {
    /// `dollars` are the tokens it takes as one dollar each, its own test dollar first.
    /// `assets` maps each token it sells to the symbol the feed knows it by. `margin_bps` is the
    /// least it earns on an exchange: 5 is 0.05%.
    pub fn __constructor(
        e: Env,
        feed: Address,
        dollars: Vec<Address>,
        assets: Map<Address, Symbol>,
        margin_bps: u32,
    ) {
        let own = e.storage().instance();
        own.set(&Key::Feed, &feed);
        own.set(&Key::Dollars, &dollars);
        own.set(&Key::Assets, &assets);
        own.set(&Key::MarginBps, &margin_bps);
    }

    /// Gives a wallet a thousand test dollars. The wallet has to accept the token first.
    pub fn give_test_dollars(e: Env, to: Address) {
        let dollars: Vec<Address> = e.storage().instance().get(&Key::Dollars).unwrap();
        StellarAssetClient::new(&e, &dollars.first_unchecked()).mint(&to, &GIFT);
    }

    /// Takes `amount` of `give` from `account` and sends back exactly `want` of `take`, unless
    /// that is more than its price allows. Exactly one of the two must be a dollar.
    pub fn exchange(
        e: Env,
        account: Address,
        give: Address,
        amount: i128,
        take: Address,
        want: i128,
    ) -> Result<i128, Error> {
        account.require_auth();
        if amount <= 0 || want <= 0 {
            return Err(Error::BadAmount);
        }
        let own = e.storage().instance();
        own.extend_ttl(17_280, 30 * 17_280);
        let dollars: Vec<Address> = own.get(&Key::Dollars).unwrap();
        let margin: u32 = own.get(&Key::MarginBps).unwrap();
        let less_margin = |amount: i128| amount - amount * margin as i128 / 10_000;

        let most = if dollars.contains(&give) {
            let (price, scale) = price_of(&e, &take)?;
            less_margin(amount) * scale / price
        } else if dollars.contains(&take) {
            let (price, scale) = price_of(&e, &give)?;
            less_margin(amount * price / scale)
        } else {
            return Err(Error::NotSoldHere);
        };
        if want > most {
            return Err(Error::PriceTooGood);
        }

        let desk = e.current_contract_address();
        let stock = TokenClient::new(&e, &take);
        let missing = want - stock.balance(&desk);
        if missing > 0 {
            let own_token = StellarAssetClient::new(&e, &take);
            if own_token.admin() != desk {
                return Err(Error::OutOfStock);
            }
            own_token.mint(&desk, &missing);
        }
        TokenClient::new(&e, &give).transfer(&account, &desk, &amount);
        stock.transfer(&desk, &account, &want);
        Ok(want)
    }
}

/// The feed's price of an asset, and how many price units make one dollar.
fn price_of(e: &Env, asset: &Address) -> Result<(i128, i128), Error> {
    let own = e.storage().instance();
    let assets: Map<Address, Symbol> = own.get(&Key::Assets).unwrap();
    let symbol = assets.get(asset.clone()).ok_or(Error::NotSoldHere)?;
    let feed = FeedClient::new(e, &own.get(&Key::Feed).unwrap());
    let found = feed.lastprice(&FeedAsset::Other(symbol));
    let price = found.ok_or(Error::NoPrice)?.price;
    Ok((price, 10i128.pow(feed.decimals())))
}

#[cfg(test)]
mod test;
