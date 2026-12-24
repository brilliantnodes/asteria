//! The share price as other contracts read it.
use super::*;
use crate::{FeedAsset, PriceData};

#[test]
fn the_share_price_reads_like_any_price_feed() {
    let w = World::new();
    let share = FeedAsset::Stellar(w.terms.share.clone());
    assert_eq!(w.fund.assets(), vec![&w.e, share.clone()]);
    assert_eq!(w.fund.base(), FeedAsset::Stellar(w.terms.currency.clone()));
    assert_eq!(w.fund.decimals(), w.share.decimals());
    assert_eq!(w.fund.resolution() as u64, PERIOD);
    assert_eq!(w.fund.lastprice(&share), None, "no NAV yet");
    assert_eq!(w.fund.prices(&share, &5), None);

    w.holder(1_000);
    let nav = w.fund.nav_record(&1).unwrap();
    let price = PriceData {
        price: nav.share_price,
        timestamp: nav.proposed_at,
    };
    assert_eq!(w.fund.lastprice(&share), Some(price));
}

#[test]
fn it_knows_only_its_own_share() {
    let w = World::new();
    w.holder(1_000);
    for other in [
        FeedAsset::Stellar(w.terms.currency.clone()),
        FeedAsset::Other(symbol_short!("XAU")),
    ] {
        assert_eq!(w.fund.lastprice(&other), None);
        assert_eq!(w.fund.price(&other, &w.now()), None);
        assert_eq!(w.fund.prices(&other, &5), None);
    }
}

#[test]
fn past_prices_can_be_found() {
    let w = World::new();
    let share = FeedAsset::Stellar(w.terms.share.clone());
    let start = w.now();
    w.pass(DAY);
    w.holder(1_000);
    let mut times = std::vec![w.now()];
    for _ in 0..24 {
        w.pass(PERIOD);
        w.price_period();
        times.push(w.now());
    }
    let at = |time: u64| w.fund.price(&share, &time).map(|found| found.timestamp);
    assert_eq!(at(start), None);
    for time in &times {
        assert_eq!(at(*time), Some(*time));
        assert_eq!(at(*time + PERIOD - 1), Some(*time), "until the next one");
    }
    let last = w.fund.prices(&share, &3).unwrap();
    let found: std::vec::Vec<_> = last.iter().map(|price| price.timestamp).collect();
    assert_eq!(found, [times[24], times[23], times[22]]);
    assert_eq!(w.fund.prices(&share, &100).unwrap().len(), 20);
}
