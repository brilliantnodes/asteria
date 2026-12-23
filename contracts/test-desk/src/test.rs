extern crate std;

use soroban_sdk::{symbol_short, testutils::Address as _, token::StellarAssetClient};

use super::*;

const UNIT: i128 = 10_000_000;
const DOLLAR: i128 = 100_000_000_000_000; // the feed has fourteen decimals

struct Shop {
    e: Env,
    desk: TestDeskClient<'static>,
    dollar: Address,
    gold: Address,
    buyer: Address,
}

fn shop() -> Shop {
    let e = Env::default();
    e.mock_all_auths();
    let token = || {
        let issuer = Address::generate(&e);
        e.register_stellar_asset_contract_v2(issuer).address()
    };
    let (dollar, gold) = (token(), token());
    let feed = e.register(test_feed::TestFeed, ());
    let symbol = symbol_short!("XAU");
    test_feed::TestFeedClient::new(&e, &feed).set(&symbol, &(2_000 * DOLLAR));
    let sells = Map::from_array(&e, [(gold.clone(), symbol)]);
    let desk = e.register(TestDesk, (feed, dollar.clone(), sells, 10u32));
    let buyer = Address::generate(&e);
    StellarAssetClient::new(&e, &gold).mint(&desk, &(10 * UNIT));
    StellarAssetClient::new(&e, &dollar).mint(&buyer, &(100_000 * UNIT));
    Shop {
        desk: TestDeskClient::new(&e, &desk),
        e,
        dollar,
        gold,
        buyer,
    }
}

#[test]
fn sells_and_buys_at_the_feed_price_less_a_spread() {
    let s = shop();
    let gold = TokenClient::new(&s.e, &s.gold);
    let bought = s
        .desk
        .exchange(&s.buyer, &s.dollar, &(2_000 * UNIT), &s.gold);
    assert_eq!(bought, UNIT * 999 / 1_000);
    assert_eq!(gold.balance(&s.buyer), bought);

    let got = s.desk.exchange(&s.buyer, &s.gold, &bought, &s.dollar);
    assert_eq!(got, 1_996_002 * UNIT / 1_000);
    assert_eq!(gold.balance(&s.buyer), 0);
}

#[test]
fn refuses_what_it_cannot_do() {
    let s = shop();
    let refuses = |give, amount, take| match s.desk.try_exchange(&s.buyer, give, &amount, take) {
        Err(Ok(why)) => why,
        other => std::panic!("{other:?}"),
    };
    let (dollar, gold) = (&s.dollar, &s.gold);
    let stranger = Address::generate(&s.e);
    assert_eq!(refuses(dollar, 0, gold), Error::BadAmount);
    assert_eq!(refuses(dollar, UNIT, &stranger), Error::NotSoldHere);
    assert_eq!(refuses(gold, UNIT, &stranger), Error::NotSoldHere);
    assert_eq!(refuses(dollar, 50_000 * UNIT, gold), Error::OutOfStock);
}
