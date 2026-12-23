use soroban_sdk::symbol_short;

use super::*;
use crate::{refused, Purpose};

/// A fund that holds cash and gold, with its period closed.
fn ready() -> World {
    let w = World::new();
    w.holder(1_000);
    w.pay(Purpose::Buy(0), 400 * UNIT);
    w.close();
    w
}

fn prices(w: &World, gold: i128) -> Vec<i128> {
    vec![&w.e, gold, EURO]
}

#[test]
fn nobody_can_do_both_halves() {
    let w = ready();
    let fair = prices(&w, GOLD);
    let r = &w.roles;
    for who in [&r.reviewer, &r.manager, &r.officer, &r.agent] {
        refused!(w.fund.try_propose_nav(who, &fair), NotAdministrator);
    }
    refused!(w.fund.try_approve_nav(&r.reviewer), NoNavWaiting);
    w.fund.propose_nav(&r.administrator, &fair);
    for who in [&r.administrator, &r.manager, &r.officer, &r.agent] {
        refused!(w.fund.try_approve_nav(who), NotReviewer);
        refused!(w.fund.try_reject_nav(who, &w.text("no")), NotReviewer);
    }
    w.fund.approve_nav(&r.reviewer);
    refused!(w.fund.try_approve_nav(&r.reviewer), NoNavWaiting);
}

#[test]
fn a_nav_needs_a_closed_period() {
    let w = World::new();
    let fair = prices(&w, GOLD);
    let admin = &w.roles.administrator;
    refused!(w.fund.try_propose_nav(admin, &fair), NothingToPrice);
    w.close();
    w.fund.propose_nav(admin, &fair);
    refused!(w.fund.try_propose_nav(admin, &fair), NavAlreadyWaiting);
    w.fund.approve_nav(&w.roles.reviewer);
    refused!(w.fund.try_propose_nav(admin, &fair), NothingToPrice);
}

#[test]
fn a_price_far_from_the_feed_is_refused() {
    let w = ready();
    let admin = &w.roles.administrator;
    for gold in [
        GOLD * 105 / 100,
        GOLD * 95 / 100,
        GOLD + GOLD / 100 + 1,
        GOLD - GOLD / 100 - 1,
    ] {
        refused!(
            w.fund.try_propose_nav(admin, &prices(&w, gold)),
            PriceOutsideTolerance
        );
    }
    w.fund.propose_nav(admin, &prices(&w, GOLD + GOLD / 100));
}

#[test]
fn prices_must_be_complete_and_positive() {
    let w = ready();
    let admin = &w.roles.administrator;
    let few = vec![&w.e, GOLD];
    refused!(w.fund.try_propose_nav(admin, &few), BadPrices);
    refused!(w.fund.try_propose_nav(admin, &prices(&w, 0)), BadPrices);
    refused!(w.fund.try_propose_nav(admin, &prices(&w, -1)), BadPrices);
    // The fund holds no euro, so what is said about it changes nothing.
    let nav = w.fund.propose_nav(admin, &vec![&w.e, GOLD, 0]);
    assert_eq!(nav.lines.get_unchecked(1).value, 0);
}

#[test]
fn the_fund_counts_its_own_units() {
    let w = ready();
    // Someone sends the fund dollars and gold to push the price up.
    let fund = &w.fund.address;
    StellarAssetClient::new(&w.e, &w.dollar.address).mint(fund, &(5_000 * UNIT));
    StellarAssetClient::new(&w.e, &w.gold.address).mint(fund, &(5 * UNIT));
    let nav = w
        .fund
        .propose_nav(&w.roles.administrator, &prices(&w, GOLD));
    assert!(nav.nav <= 1_000 * UNIT && nav.nav > 999 * UNIT);
}

#[test]
fn a_silent_feed_needs_a_third_signature() {
    let w = ready();
    let r = &w.roles;
    w.feed.forget(&symbol_short!("XAU"));
    let nav = w.fund.propose_nav(&r.administrator, &prices(&w, GOLD));
    assert!(nav.feed_silent);
    refused!(w.fund.try_approve_nav(&r.reviewer), OfficerMustConfirm);
    for who in [&r.administrator, &r.reviewer, &r.manager, &r.agent] {
        refused!(w.fund.try_confirm_without_feed(who), NotOfficer);
    }
    w.fund.confirm_without_feed(&r.officer);
    refused!(
        w.fund.try_confirm_without_feed(&r.officer),
        ConfirmationNotNeeded
    );
    let nav = w.fund.approve_nav(&r.reviewer);
    assert!(nav.officer_confirmed && nav.feed_silent);
}

#[test]
fn an_old_price_or_a_broken_feed_counts_as_silent() {
    let w = ready();
    let r = &w.roles;
    w.e.ledger().set_timestamp(w.now() + 901);
    let nav = w.fund.propose_nav(&r.administrator, &prices(&w, GOLD));
    assert!(nav.feed_silent);
    w.fund.reject_nav(&r.reviewer, &w.text("Wait for the feed"));

    w.pass(1);
    w.feed.break_down(&true);
    let nav = w.fund.propose_nav(&r.administrator, &prices(&w, GOLD));
    assert!(nav.feed_silent);
    w.fund.reject_nav(&r.reviewer, &w.text("Wait for the feed"));

    w.feed.break_down(&false);
    let nav = w.fund.propose_nav(&r.administrator, &prices(&w, GOLD));
    assert!(!nav.feed_silent);
    refused!(
        w.fund.try_confirm_without_feed(&r.officer),
        ConfirmationNotNeeded
    );
}

#[test]
fn a_live_feed_that_disagrees_blocks_even_three_signatures() {
    let w = ready();
    let r = &w.roles;
    w.feed.break_down(&true);
    w.fund
        .propose_nav(&r.administrator, &prices(&w, GOLD * 2));
    w.fund.confirm_without_feed(&r.officer);
    w.feed.break_down(&false);
    refused!(w.fund.try_approve_nav(&r.reviewer), PriceOutsideTolerance);
}

#[test]
fn a_price_that_moved_since_the_proposal_is_refused() {
    let w = ready();
    let r = &w.roles;
    w.fund.propose_nav(&r.administrator, &prices(&w, GOLD));
    w.set_prices(GOLD * 102 / 100, EURO);
    refused!(w.fund.try_approve_nav(&r.reviewer), PriceOutsideTolerance);
    refused!(
        w.fund.try_reject_nav(&r.reviewer, &w.text("")),
        ReasonMissing
    );
    w.fund.reject_nav(&r.reviewer, &w.text("Gold moved"));
    assert_eq!(w.fund.nav_waiting(), None);
    w.fund
        .propose_nav(&r.administrator, &prices(&w, GOLD * 102 / 100));
    w.fund.approve_nav(&r.reviewer);
}

#[test]
fn the_management_fee_builds_up_with_time() {
    let w = World::new();
    w.holder(1_000);
    w.pass(365 * DAY);
    let nav = w.price_period();
    assert_eq!(nav.fee, 10 * UNIT, "1% of 1,000 for a year");
    assert_eq!(nav.nav, 990 * UNIT);
    assert_eq!(nav.share_price, 99 * UNIT / 10);
    let again = w.price_period();
    assert_eq!((again.fee, again.nav), (0, 990 * UNIT));
}

#[test]
fn the_record_keeps_both_prices() {
    let w = ready();
    let said = GOLD + GOLD / 200;
    let admin = &w.roles.administrator;
    w.fund.propose_nav(admin, &prices(&w, said));
    let nav = w.fund.approve_nav(&w.roles.reviewer);
    assert_eq!(w.fund.nav_record(&2), Some(nav.clone()));
    let line = nav.lines.get_unchecked(0);
    assert_eq!((line.price, line.feed_price), (said, GOLD));
    assert_eq!(line.units, w.book().units.get_unchecked(0));
}
