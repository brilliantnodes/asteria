use soroban_sdk::symbol_short;

use super::*;
use crate::{refused, LivePrice, Purpose, Source};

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
    refused!(
        w.fund.try_approve_nav(&r.reviewer, &w.waiting_nav()),
        NoNavWaiting
    );
    w.fund.propose_nav(&r.administrator, &fair);
    for who in [&r.administrator, &r.manager, &r.officer, &r.agent] {
        refused!(w.fund.try_approve_nav(who, &w.waiting_nav()), NotReviewer);
        refused!(w.fund.try_reject_nav(who, &w.text("no")), NotReviewer);
    }
    w.fund.approve_nav(&r.reviewer, &w.waiting_nav());
    refused!(
        w.fund.try_approve_nav(&r.reviewer, &w.waiting_nav()),
        NoNavWaiting
    );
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
    w.fund.approve_nav(&w.roles.reviewer, &w.waiting_nav());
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
    refused!(
        w.fund.try_approve_nav(&r.reviewer, &w.waiting_nav()),
        OfficerMustConfirm
    );
    for who in [&r.administrator, &r.reviewer, &r.manager, &r.agent] {
        refused!(
            w.fund.try_confirm_without_feed(who, &w.waiting_nav()),
            NotOfficer
        );
    }
    w.fund.confirm_without_feed(&r.officer, &w.waiting_nav());
    refused!(
        w.fund
            .try_confirm_without_feed(&r.officer, &w.waiting_nav()),
        ConfirmationNotNeeded
    );
    let nav = w.fund.approve_nav(&r.reviewer, &w.waiting_nav());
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
        w.fund
            .try_confirm_without_feed(&r.officer, &w.waiting_nav()),
        ConfirmationNotNeeded
    );
}

#[test]
fn a_live_feed_that_disagrees_blocks_even_three_signatures() {
    let w = ready();
    let r = &w.roles;
    w.feed.break_down(&true);
    w.fund
        .propose_nav(&r.administrator, &prices(&w, GOLD * 105 / 100));
    w.fund.confirm_without_feed(&r.officer, &w.waiting_nav());
    w.feed.break_down(&false);
    refused!(
        w.fund.try_approve_nav(&r.reviewer, &w.waiting_nav()),
        PriceOutsideTolerance
    );
}

#[test]
fn a_price_that_moved_since_the_proposal_is_refused() {
    let w = ready();
    let r = &w.roles;
    w.fund.propose_nav(&r.administrator, &prices(&w, GOLD));
    w.set_prices(GOLD * 102 / 100, EURO);
    refused!(
        w.fund.try_approve_nav(&r.reviewer, &w.waiting_nav()),
        PriceOutsideTolerance
    );
    refused!(w.fund.try_reject_nav(&r.reviewer, &w.text("")), BadText);
    w.fund.reject_nav(&r.reviewer, &w.text("Gold moved"));
    assert_eq!(w.fund.nav_waiting(), None);
    w.fund
        .propose_nav(&r.administrator, &prices(&w, GOLD * 102 / 100));
    w.fund.approve_nav(&r.reviewer, &w.waiting_nav());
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
    let nav = w.fund.approve_nav(&w.roles.reviewer, &w.waiting_nav());
    assert_eq!(w.fund.nav_record(&2), Some(nav.clone()));
    let line = nav.lines.get_unchecked(0);
    assert_eq!((line.price, line.feed_price), (said, GOLD));
    assert_eq!(line.units, w.book().units.get_unchecked(0));
}

#[test]
fn a_signature_covers_one_amount_only() {
    let w = ready();
    let r = &w.roles;
    let fair = w.fund.propose_nav(&r.administrator, &prices(&w, GOLD)).nav;
    w.fund.reject_nav(&r.reviewer, &w.text("Check the cash"));
    // Another proposal takes its place before the reviewer's old signature arrives.
    w.fund
        .propose_nav(&r.administrator, &prices(&w, GOLD + GOLD / 100));
    refused!(w.fund.try_approve_nav(&r.reviewer, &fair), NavChanged);
    w.feed.break_down(&true);
    refused!(
        w.fund.try_confirm_without_feed(&r.officer, &fair),
        NavChanged
    );
}

#[test]
fn a_feed_that_falls_silent_before_the_approval_needs_the_officer() {
    let w = ready();
    let r = &w.roles;
    let nav = w.fund.propose_nav(&r.administrator, &prices(&w, GOLD));
    assert!(!nav.feed_silent);
    w.e.ledger().set_timestamp(w.now() + 3 * DAY);
    refused!(
        w.fund.try_approve_nav(&r.reviewer, &nav.nav),
        OfficerMustConfirm
    );
    w.fund.confirm_without_feed(&r.officer, &nav.nav);
    let nav = w.fund.approve_nav(&r.reviewer, &nav.nav);
    assert!(nav.feed_silent && nav.officer_confirmed);
}

#[test]
fn a_feed_that_is_back_and_agrees_needs_no_officer() {
    let w = ready();
    let r = &w.roles;
    w.feed.break_down(&true);
    let nav = w.fund.propose_nav(&r.administrator, &prices(&w, GOLD));
    assert!(nav.feed_silent);
    w.feed.break_down(&false);
    let nav = w.fund.approve_nav(&r.reviewer, &nav.nav);
    assert!(!nav.feed_silent);
    assert_eq!(nav.lines.get_unchecked(0).feed_price, GOLD);
}

#[test]
fn no_fee_is_charged_on_fees_already_owed() {
    let w = World::new();
    w.holder(1_000);
    w.pass(365 * DAY);
    assert_eq!(w.price_period().fee, 10 * UNIT);
    w.pass(365 * DAY);
    assert_eq!(w.price_period().fee, 99 * UNIT / 10, "1% of 990");
}

/// Runs the compiled contract, with as many assets, lists and waiting periods as one NAV can
/// ever meet, and measures it. On 23 December 2026 the test network allowed 400 million
/// instructions, 200 written entries and 132,096 written bytes in one transaction.
#[test]
fn the_largest_nav_fits_in_one_transaction() {
    let mut plan = widest_plan();
    let e = plan.e.clone();
    plan.terms.gate_max_wait = 1;
    let w = plan.open_compiled();
    let r = w.roles.clone();
    let same = Vec::from_array(&e, [GOLD; 8]);
    let price = |w: &World| {
        w.fund.propose_nav(&r.administrator, &same);
        w.fund.approve_nav(&r.reviewer, &w.waiting_nav());
    };
    let ada = w.investor(1_000);
    let order = w.fund.subscribe(&ada, &(1_000 * UNIT));
    w.close();
    price(&w);
    w.fund.collect(&ada, &order);
    // All the money is invested, so redemptions have to wait, period after period.
    for asset in 0..8 {
        w.pay(Purpose::Buy(asset), 125 * UNIT);
    }
    assert_eq!(w.book().cash, 0);
    for _ in 0..23 {
        w.fund.redeem(&ada, &(UNIT / 10));
        w.close();
        price(&w);
    }
    // Then the manager sells, and one NAV pays all of them.
    w.pay(Purpose::Sell(0), w.book().units.get_unchecked(0) / 2);
    w.fund.redeem(&ada, &(UNIT / 10));
    w.close();
    w.fund.propose_nav(&r.administrator, &same);
    let amount = w.waiting_nav();
    let before = w.book().queue_from;
    w.fund.approve_nav(&r.reviewer, &amount);
    let used = w.e.cost_estimate().resources();
    assert_eq!(w.book().queue_from - before, 24);
    std::println!("largest NAV: {used:?}");
    assert!(used.instructions < 40_000_000 && used.mem_bytes < 10_000_000);
    assert!(used.memory_read_entries + used.write_entries < 80);
    assert!(used.write_entries < 40 && used.write_bytes < 40_000);
}

#[test]
fn a_price_that_stands_still_too_long_counts_as_silent() {
    let mut plan = plan();
    plan.terms.price_max_still = 4 * DAY;
    let w = plan.open();
    w.holder(1_000);
    w.pay(Purpose::Buy(0), 400 * UNIT);
    let r = &w.roles;
    // The feed repeats itself with a fresh time, as a broken one did on the test network.
    w.pass(4 * DAY);
    w.close();
    let nav = w.fund.propose_nav(&r.administrator, &prices(&w, GOLD));
    assert!(!nav.feed_silent, "a long weekend is fine");
    w.pass(1);
    refused!(
        w.fund.try_approve_nav(&r.reviewer, &nav.nav),
        OfficerMustConfirm
    );
    refused!(
        w.fund
            .try_approve_payment(&r.reviewer, &w.propose(Purpose::Buy(0), UNIT)),
        NavIsWaiting
    );
    // One small move shows that it is alive again.
    w.set_prices(GOLD + 1, EURO);
    assert!(!w.fund.approve_nav(&r.reviewer, &nav.nav).feed_silent);
}

#[test]
fn without_a_feed_a_price_stays_near_the_last_one() {
    let w = ready();
    let r = &w.roles;
    w.feed.break_down(&true);
    for far in [GOLD * 111 / 100, GOLD * 89 / 100, GOLD * 1_000] {
        refused!(
            w.fund.try_propose_nav(&r.administrator, &prices(&w, far)),
            TooFarFromLastPrice
        );
    }
    // The limit counts from the last price a feed gave, so it cannot be walked away step by step.
    for refused in [false, true] {
        let next = GOLD * if refused { 118 } else { 109 } / 100;
        let attempt = w.fund.try_propose_nav(&r.administrator, &prices(&w, next));
        if refused {
            refused!(attempt, TooFarFromLastPrice);
            continue;
        }
        w.fund.confirm_without_feed(&r.officer, &w.waiting_nav());
        w.fund.approve_nav(&r.reviewer, &w.waiting_nav());
        w.close();
    }
}

/// A fund whose gold is checked against a second feed, which calls it by another name.
fn with_second_feed() -> (World, TestFeedClient<'static>) {
    open_with_second_feed(plan())
}

fn open_with_second_feed(mut plan: Plan) -> (World, TestFeedClient<'static>) {
    let feed = plan.e.register(TestFeed, ());
    let second = TestFeedClient::new(&plan.e, &feed);
    let symbol = symbol_short!("GOLD");
    second.set(&symbol, &GOLD);
    let mut gold = plan.terms.assets.get_unchecked(0);
    gold.others = vec![&plan.e, Source { feed, symbol }];
    plan.terms.assets.set(0, gold);
    let w = plan.open();
    w.holder(1_000);
    w.pay(Purpose::Buy(0), 400 * UNIT);
    w.close();
    (w, second)
}

#[test]
fn two_feeds_that_disagree_count_as_none() {
    let (w, second) = with_second_feed();
    let r = &w.roles;
    second.set(&symbol_short!("GOLD"), &(GOLD * 102 / 100));
    let nav = w.fund.propose_nav(&r.administrator, &prices(&w, GOLD));
    assert!(nav.feed_silent);
    refused!(
        w.fund.try_approve_nav(&r.reviewer, &nav.nav),
        OfficerMustConfirm
    );
    second.set(&symbol_short!("GOLD"), &(GOLD * 1_005 / 1_000));
    let nav = w.fund.approve_nav(&r.reviewer, &nav.nav);
    assert!(!nav.feed_silent);
    assert_eq!(nav.lines.get_unchecked(0).feed_price, GOLD);
}

#[test]
fn nothing_is_bought_while_two_feeds_disagree() {
    let (w, second) = with_second_feed();
    let nav = w
        .fund
        .propose_nav(&w.roles.administrator, &prices(&w, GOLD));
    w.fund.approve_nav(&w.roles.reviewer, &nav.nav);
    second.set(&symbol_short!("GOLD"), &(GOLD / 2));
    let number = w.propose(Purpose::Buy(0), 10 * UNIT);
    refused!(
        w.fund.try_approve_payment(&w.roles.reviewer, &number),
        FeedSilent
    );
}

#[test]
fn a_second_feed_stands_in_for_the_first() {
    let (w, second) = with_second_feed();
    let r = &w.roles;
    w.feed.forget(&symbol_short!("XAU"));
    second.set(&symbol_short!("GOLD"), &(GOLD * 105 / 100));
    refused!(
        w.fund.try_propose_nav(&r.administrator, &prices(&w, GOLD)),
        PriceOutsideTolerance
    );
    let nav = w
        .fund
        .propose_nav(&r.administrator, &prices(&w, GOLD * 105 / 100));
    assert!(!nav.feed_silent);
    // Once it is approved, it is what the next price is compared with if both are gone.
    w.fund.approve_nav(&r.reviewer, &nav.nav);
    second.break_down(&true);
    w.close();
    refused!(
        w.fund
            .try_propose_nav(&r.administrator, &prices(&w, GOLD * 94 / 100)),
        TooFarFromLastPrice
    );
}

/// Whoever can push one feed must not get far while the other one stands still.
#[test]
fn one_feed_alone_cannot_move_the_price_far() {
    let mut plan = plan();
    plan.terms.price_max_still = DAY;
    let (w, second) = open_with_second_feed(plan);
    let r = &w.roles;
    let symbol = symbol_short!("GOLD");
    let set = |percent: i128| {
        second.set(&symbol, &(GOLD * percent / 100));
        w.fund.listen().get_unchecked(0)
    };
    w.pass(DAY + 1); // the first feed goes on repeating its number
    let LivePrice { price, answers } = set(130);
    assert_eq!((price, answers.get_unchecked(0)), (0, 0));
    assert_eq!(answers.get_unchecked(1), GOLD * 130 / 100);
    // Now it is as if both were silent: the officer signs, and only for a price nearby.
    let propose = |percent| {
        w.fund
            .try_propose_nav(&r.administrator, &prices(&w, GOLD * percent / 100))
    };
    refused!(propose(130), TooFarFromLastPrice);
    let nav = propose(109).unwrap().unwrap();
    assert!(nav.feed_silent);
    refused!(
        w.fund.try_approve_nav(&r.reviewer, &nav.nav),
        OfficerMustConfirm
    );
    w.fund.reject_nav(&r.reviewer, &w.text("Again"));

    // Nor in small steps. Without the other feed only an approved NAV moves the price it is
    // compared with.
    assert_eq!(set(109).price, GOLD * 109 / 100);
    let nav = propose(109).unwrap().unwrap();
    assert!(!nav.feed_silent);
    assert_eq!(set(118).price, 0);
    set(109);
    w.fund.approve_nav(&r.reviewer, &nav.nav);
    assert_eq!(set(118).price, GOLD * 118 / 100);
}

/// The limit counts from what the feeds said last, not from the last NAV months ago. Otherwise
/// a market that rose slowly would look like a jump on the day a feed falls silent.
#[test]
fn a_slow_rise_is_no_jump_when_a_feed_falls_silent() {
    for feeds in [1, 2] {
        let (w, second) = match feeds {
            1 => {
                let w = ready();
                let second = TestFeedClient::new(&w.e, &w.feed.address);
                (w, second)
            }
            _ => with_second_feed(),
        };
        let r = &w.roles;
        for day in 1..=12 {
            w.pass(DAY);
            let price = GOLD * (100 + day) / 100;
            w.set_prices(price, EURO);
            second.set(&symbol_short!("GOLD"), &price);
            assert_eq!(w.fund.listen().get_unchecked(0).price, price);
        }
        w.feed.forget(&symbol_short!("XAU"));
        let nav = w
            .fund
            .propose_nav(&r.administrator, &prices(&w, GOLD * 112 / 100));
        assert_eq!(nav.feed_silent, feeds == 1, "the second feed is enough");
    }
}

/// Two feeds do not make the same mistake, so any price they agree on is remembered.
#[test]
fn a_jump_that_two_feeds_agree_on_is_remembered() {
    let (w, second) = with_second_feed();
    let r = &w.roles;
    let price = GOLD * 115 / 100;
    w.set_prices(price, EURO);
    second.set(&symbol_short!("GOLD"), &price);
    w.fund.listen();
    second.break_down(&true);
    let nav = w.fund.propose_nav(&r.administrator, &prices(&w, price));
    assert!(!nav.feed_silent);
}

#[test]
fn small_trades_on_one_feed_do_not_move_the_price_either() {
    let (w, second) = with_second_feed();
    let r = &w.roles;
    let nav = w.fund.propose_nav(&r.administrator, &prices(&w, GOLD));
    w.fund.approve_nav(&r.reviewer, &nav.nav);
    let compared = || w.book().seen.get_unchecked(0).trusted;
    w.pay(Purpose::Buy(0), UNIT);
    assert_eq!(compared(), GOLD);
    // Both feeds stand behind this price.
    let higher = GOLD * 1_005 / 1_000;
    w.set_prices(higher, EURO);
    second.set(&symbol_short!("GOLD"), &higher);
    w.pay(Purpose::Buy(0), UNIT);
    assert_eq!(compared(), higher);
    second.break_down(&true);
    w.set_prices(GOLD * 1_009 / 1_000, EURO);
    w.pay(Purpose::Sell(0), 100);
    assert_eq!(compared(), higher);
}

/// Otherwise anyone could wait for one wrong number and make the fund remember it, and an
/// honest price would be refused for as long as the feed stays silent.
#[test]
fn one_wrong_number_is_not_remembered() {
    let w = World::new();
    w.holder(1_000);
    w.pay(Purpose::Buy(0), 400 * UNIT);
    w.pass(DAY);
    w.set_prices(GOLD * 2, EURO);
    assert_eq!(w.fund.listen().get_unchecked(0).price, GOLD * 2);
    // Buying one asset reads the price of the others, but nobody signs for those.
    w.pay(Purpose::Buy(1), 10 * UNIT);
    w.pass(PERIOD);
    w.feed.forget(&symbol_short!("XAU"));
    w.close();
    let honest = vec![&w.e, GOLD, EURO];
    let nav = w.fund.propose_nav(&w.roles.administrator, &honest);
    assert!(nav.feed_silent);
    w.fund.confirm_without_feed(&w.roles.officer, &nav.nav);
    w.fund.approve_nav(&w.roles.reviewer, &nav.nav);
}

/// The clock of a price that stands still runs from the day the fund first hears it, so the
/// fund has to listen between two NAVs. Anyone can make it.
#[test]
fn listening_every_day_finds_a_feed_that_stopped() {
    for listens in [false, true] {
        let mut plan = plan();
        plan.terms.price_max_still = DAY;
        let w = plan.open();
        w.holder(1_000);
        w.pay(Purpose::Buy(0), 400 * UNIT);
        let stuck = GOLD * 102 / 100;
        for _ in 0..30 {
            w.pass(DAY);
            w.set_prices(stuck, EURO);
            if listens {
                w.fund.listen();
            }
        }
        w.close();
        let real = vec![&w.e, GOLD * 97 / 100, EURO];
        let proposed = w.fund.try_propose_nav(&w.roles.administrator, &real);
        if listens {
            assert!(proposed.unwrap().unwrap().feed_silent, "the officer signs");
        } else {
            refused!(proposed, PriceOutsideTolerance);
        }
    }
}

#[test]
fn listening_says_what_each_feed_answers() {
    let (w, second) = with_second_feed();
    let gold = |w: &World| {
        let LivePrice { price, answers } = w.fund.listen().get_unchecked(0);
        (price, answers.get_unchecked(0), answers.get_unchecked(1))
    };
    assert_eq!(gold(&w), (GOLD, GOLD, GOLD));
    let symbol = symbol_short!("GOLD");
    second.set(&symbol, &(GOLD * 2));
    assert_eq!(gold(&w), (0, GOLD, GOLD * 2), "they disagree");
    w.feed.forget(&symbol_short!("XAU"));
    assert_eq!(gold(&w), (0, 0, GOLD * 2), "too far without the first");
    second.set(&symbol, &(GOLD * 11 / 10));
    assert_eq!(gold(&w), (GOLD * 11 / 10, 0, GOLD * 11 / 10));
    second.break_down(&true);
    assert_eq!(gold(&w), (0, 0, 0));
}

/// Each feed is watched by itself: a second one that stopped does not stand in for the first.
#[test]
fn two_feeds_that_both_stopped_count_as_none() {
    let mut plan = plan();
    plan.terms.price_max_still = DAY;
    let (w, second) = open_with_second_feed(plan);
    let symbol = symbol_short!("GOLD");
    let r = &w.roles;
    let same = prices(&w, GOLD);
    let propose = || w.fund.propose_nav(&r.administrator, &same).feed_silent;
    let again = || w.fund.reject_nav(&r.reviewer, &w.text("Again"));
    w.pass(DAY + 1);
    second.set(&symbol, &GOLD);
    assert!(propose(), "both have repeated one number for too long");
    again();
    // One that moves is enough, whichever it is.
    second.set(&symbol, &(GOLD + 1));
    assert!(!propose());
    again();
    w.set_prices(GOLD + 1, EURO);
    assert!(!propose());
}

#[test]
fn a_price_from_the_future_counts_only_if_it_is_near() {
    let w = ready();
    let later = |seconds| {
        let now = w.now();
        w.e.ledger().set_timestamp(now + seconds);
        w.set_prices(GOLD, EURO);
        w.e.ledger().set_timestamp(now);
        w.fund.listen().get_unchecked(0).price
    };
    assert_eq!(later(900), GOLD);
    assert_eq!(later(901), 0);
}
