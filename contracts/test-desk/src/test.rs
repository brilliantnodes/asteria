extern crate std;

use soroban_sdk::{symbol_short, testutils::Address as _, vec};

use super::*;

const DOLLAR: i128 = 100_000_000_000_000; // the feed has fourteen decimals

struct Shop {
    e: Env,
    desk: TestDeskClient<'static>,
    dollar: Address,
    usdc: Address,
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
    let (dollar, usdc, gold) = (token(), token(), token());
    let feed = e.register(test_feed::TestFeed, ());
    let symbol = symbol_short!("XAU");
    test_feed::TestFeedClient::new(&e, &feed).set(&symbol, &(2_000 * DOLLAR));
    let sells = Map::from_array(&e, [(gold.clone(), symbol)]);
    let dollars = vec![&e, dollar.clone(), usdc.clone()];
    let desk = e.register(TestDesk, (feed, dollars, sells, 10u32));
    let buyer = Address::generate(&e);
    StellarAssetClient::new(&e, &usdc).mint(&buyer, &(5_000 * UNIT));
    for token in [&dollar, &gold] {
        StellarAssetClient::new(&e, token).set_admin(&desk);
    }
    Shop {
        desk: TestDeskClient::new(&e, &desk),
        e,
        dollar,
        usdc,
        gold,
        buyer,
    }
}

#[test]
fn sells_and_buys_at_the_feed_price_less_a_spread() {
    let s = shop();
    let gold = TokenClient::new(&s.e, &s.gold);
    s.desk.give_test_dollars(&s.buyer);
    s.desk.give_test_dollars(&s.buyer);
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
    assert_eq!(refuses(dollar, UNIT, &s.usdc), Error::NotSoldHere);
    // It can create test gold, but not somebody else's dollar.
    let bought = s.desk.exchange(&s.buyer, &s.usdc, &(2_000 * UNIT), gold);
    s.desk.give_test_dollars(&s.buyer);
    let more = s.desk.exchange(&s.buyer, dollar, &(1_000 * UNIT), gold);
    let all = bought + more;
    let takes = |amount| s.desk.try_exchange(&s.buyer, gold, &amount, &s.usdc);
    assert_eq!(takes(all), Err(Ok(Error::OutOfStock)));
    assert!(takes(bought).is_ok());
}
