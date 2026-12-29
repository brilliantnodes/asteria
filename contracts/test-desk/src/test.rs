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
fn sells_and_buys_at_any_price_that_leaves_it_a_margin() {
    let s = shop();
    let gold = TokenClient::new(&s.e, &s.gold);
    s.desk.give_test_dollars(&s.buyer);
    s.desk.give_test_dollars(&s.buyer);
    let (dollars, most) = (2_000 * UNIT, UNIT * 999 / 1_000);
    let buy = |want| {
        s.desk
            .try_exchange(&s.buyer, &s.dollar, &dollars, &s.gold, &want)
    };
    assert_eq!(buy(most + 1), Err(Ok(Error::PriceTooGood)));
    assert_eq!(buy(most), Ok(Ok(most)));
    assert_eq!(gold.balance(&s.buyer), most);

    let (back, most_back) = (most, 1_996_002 * UNIT / 1_000);
    let sell = |want| {
        s.desk
            .try_exchange(&s.buyer, &s.gold, &back, &s.dollar, &want)
    };
    assert_eq!(sell(most_back + 1), Err(Ok(Error::PriceTooGood)));
    // It does not mind being paid more than it asks.
    assert_eq!(sell(1_900 * UNIT), Ok(Ok(1_900 * UNIT)));
    assert_eq!(gold.balance(&s.buyer), 0);
}

#[test]
fn refuses_what_it_cannot_do() {
    let s = shop();
    let refuses = |give, amount, take| match s.desk.try_exchange(&s.buyer, give, &amount, take, &1)
    {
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
    let (one, half) = (UNIT * 99 / 100, UNIT * 49 / 100);
    s.desk
        .exchange(&s.buyer, &s.usdc, &(2_000 * UNIT), gold, &one);
    s.desk.give_test_dollars(&s.buyer);
    s.desk
        .exchange(&s.buyer, dollar, &(1_000 * UNIT), gold, &half);
    let sells = |units, want| {
        s.desk
            .try_exchange(&s.buyer, gold, &units, &s.usdc, &(want * UNIT))
    };
    assert_eq!(sells(one + half, 2_001), Err(Ok(Error::OutOfStock)));
    assert_eq!(sells(one, 1_900), Ok(Ok(1_900 * UNIT)));
}
