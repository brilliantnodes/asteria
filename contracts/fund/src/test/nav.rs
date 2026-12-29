use soroban_sdk::symbol_short;

use super::*;
use crate::{refused, LivePrice, Purpose, Source};

/// A fund that holds cash and gold.
fn invested() -> World {
    let w = World::new();
    w.holder(1_000);
    w.pay(w.buying(0), 400 * UNIT);
    w
}

/// The same, with its period closed.
fn ready() -> World {
    let w = invested();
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

/// There is one right price for a moment in the past, so there is no margin.
#[test]
fn only_exactly_the_closing_price_is_accepted() {
    let w = ready();
    let admin = &w.roles.administrator;
    for gold in [GOLD * 101 / 100, GOLD * 99 / 100, GOLD + 1, GOLD - 1] {
        refused!(
            w.fund.try_propose_nav(admin, &prices(&w, gold)),
            NotTheClosingPrice
        );
    }
    let nav = w.fund.propose_nav(admin, &prices(&w, GOLD));
    assert_eq!(nav.lines.get_unchecked(0).price, GOLD);
}

/// The administrator can take a week over it, as after the end of a month.
#[test]
fn the_nav_is_that_of_the_moment_the_period_closed() {
    let w = invested();
    let r = &w.roles;
    w.close();
    let closed_at = w.now();
    let closing = w.fund.closing().unwrap();
    assert_eq!((closing.period, closing.at), (2, closed_at));
    assert_eq!(closing.prices.get_unchecked(0).price, GOLD);

    // The market moves, the manager trades and pays, and a new investor puts money in.
    w.pass(3 * DAY);
    w.set_prices(GOLD * 12 / 10, EURO);
    w.pay(w.selling(0), closing.units.get_unchecked(0) / 2);
    w.pay(w.buying(1), 100 * UNIT);
    w.pay(Purpose::Expense(w.payee.clone()), UNIT);
    let ben = w.investor(500);
    w.fund.subscribe(&ben, &(500 * UNIT));
    w.pass(3 * DAY);
    w.set_prices(GOLD * 13 / 10, EURO);
    refused!(
        w.fund
            .try_propose_nav(&r.administrator, &prices(&w, GOLD * 13 / 10)),
        NotTheClosingPrice
    );
    assert_eq!(w.fund.closing(), Some(closing.clone()));

    let nav = w.fund.propose_nav(&r.administrator, &prices(&w, GOLD));
    assert_eq!((nav.closed_at, nav.proposed_at), (closed_at, w.now()));
    assert_eq!((nav.cash, nav.shares), (closing.cash, closing.shares));
    let line = nav.lines.get_unchecked(0);
    assert_eq!(
        (line.units, line.price),
        (closing.units.get_unchecked(0), GOLD)
    );
    // Trades go on while the reviewer looks at it.
    w.pay(w.buying(1), 10 * UNIT);
    let approved = w.fund.approve_nav(&r.reviewer, &nav.nav);
    assert_eq!((approved.nav, approved.fee), (nav.nav, nav.fee));
    assert_eq!(w.fund.closing(), None, "nothing waits any more");

    // The next one counts everything that has happened since.
    w.close();
    let later = w.fund.closing().unwrap();
    assert_eq!(later.cash, w.book().cash);
    assert_eq!(later.units, w.book().units);
    assert_eq!(later.prices.get_unchecked(0).price, GOLD * 13 / 10);
}

/// What a holder of the fund's shares has does not depend on when the signatures arrive.
#[test]
fn the_time_of_the_signatures_changes_no_price() {
    let nav_after = |days| {
        let w = invested();
        w.pass(30 * DAY);
        w.close();
        w.pass(days * DAY);
        w.set_prices(GOLD * (100 + days as i128) / 100, EURO);
        w.fund
            .propose_nav(&w.roles.administrator, &prices(&w, GOLD));
        w.pass(days * DAY);
        let nav = w.fund.approve_nav(&w.roles.reviewer, &w.waiting_nav());
        // The next fee starts where this one ended, so no day is paid twice or left out.
        assert_eq!(w.book().fees_until, nav.closed_at);
        (nav.nav, nav.fee, nav.share_price)
    };
    assert_eq!(nav_after(0), nav_after(3));
}

/// What is spent between the close and the approval counts for the period that is open then,
/// and lowers its NAV, not the one of the closed period.
#[test]
fn costs_after_the_close_belong_to_the_next_period() {
    let w = World::new();
    w.holder(1_000);
    let expense = || Purpose::Expense(w.payee.clone());
    w.pay(expense(), 6 * UNIT);
    w.close();
    assert_eq!(w.book().spent, 0, "the next period starts at nothing");
    w.pay(expense(), 3 * UNIT);
    let reviewer = &w.roles.reviewer;
    w.fund
        .propose_nav(&w.roles.administrator, &prices(&w, GOLD));
    let nav = w.fund.approve_nav(reviewer, &w.waiting_nav());
    assert_eq!(nav.nav, 994 * UNIT);
    assert_eq!(w.book().spent, 3 * UNIT);
    let over = w.propose(expense(), 7 * UNIT);
    refused!(w.fund.try_approve_payment(reviewer, &over), OverCostCap);
    w.pay(expense(), 6 * UNIT);
}

/// Somebody who leaves in kind between the close and the approval takes an exact slice, so a
/// share of the others is worth what it was.
#[test]
fn leaving_in_kind_after_the_close_changes_no_share_price() {
    let w = World::new();
    let ada = w.holder(1_000);
    w.holder(1_000);
    w.pay(w.buying(0), 800 * UNIT);
    // All the cash is spent, so her redemption has to wait.
    w.pay(w.buying(1), 900 * UNIT);
    w.pay(w.buying(1), w.book().cash.min(90 * UNIT));
    let order = w.fund.redeem(&ada, &w.share.balance(&ada));
    w.pass(91 * DAY);
    w.close();
    let closing = w.fund.closing().unwrap();
    w.fund.leave_in_kind(&ada, &order, &vec![&w.e]);
    let nav = w
        .fund
        .propose_nav(&w.roles.administrator, &prices(&w, GOLD));
    assert_eq!(nav.shares, closing.shares);
    w.fund.approve_nav(&w.roles.reviewer, &nav.nav);
    let book = w.book();
    let price = crate::math::mul_div(&w.e, book.net_assets, UNIT, book.shares);
    assert!((price - nav.share_price).abs() <= 1);
    let next = w.price_period();
    assert!((next.share_price - nav.share_price).abs() <= 1);
}

/// A period that nobody could ever price would lock its orders in.
#[test]
fn a_fund_that_is_worth_nothing_does_not_close() {
    let mut plan = plan();
    plan.terms.max_holding_bps = 10_000;
    let w = plan.open();
    let ada = w.holder(1_000);
    w.pass(300 * DAY);
    w.price_period(); // a fee is due now
    w.pay(w.buying(0), w.book().cash);
    let order = w.fund.redeem(&ada, &UNIT);
    w.set_prices(1, EURO);
    refused!(
        w.fund.try_close_period(&w.roles.administrator),
        NavNotPositive
    );
    w.fund.cancel(&ada, &order);
    w.set_prices(GOLD, EURO);
    w.price_period();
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
    let w = invested();
    // Someone sends the fund dollars and gold to push the price up.
    let fund = &w.fund.address;
    StellarAssetClient::new(&w.e, &w.dollar.address).mint(fund, &(5_000 * UNIT));
    StellarAssetClient::new(&w.e, &w.gold.address).mint(fund, &(5 * UNIT));
    w.close();
    let nav = w
        .fund
        .propose_nav(&w.roles.administrator, &prices(&w, GOLD));
    assert!(nav.nav <= 1_000 * UNIT && nav.nav > 999 * UNIT);
}

#[test]
fn a_silent_feed_needs_a_third_signature() {
    let w = invested();
    let r = &w.roles;
    w.feed.forget(&symbol_short!("XAU"));
    w.close();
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
    let silent = |before_the_close: fn(&World)| {
        let w = invested();
        before_the_close(&w);
        w.close();
        w.fund
            .propose_nav(&w.roles.administrator, &prices(&w, GOLD))
            .feed_silent
    };
    assert!(!silent(|w| w.e.ledger().set_timestamp(w.now() + 900)));
    assert!(silent(|w| w.e.ledger().set_timestamp(w.now() + 901)));
    assert!(silent(|w| w.feed.break_down(&true)));
    assert!(!silent(|w| {
        w.feed.break_down(&true);
        w.feed.break_down(&false);
    }));
}

#[test]
fn three_signatures_cannot_replace_a_closing_price() {
    let w = ready();
    let r = &w.roles;
    w.feed.break_down(&true);
    refused!(
        w.fund
            .try_propose_nav(&r.administrator, &prices(&w, GOLD * 105 / 100)),
        NotTheClosingPrice
    );
    w.fund.propose_nav(&r.administrator, &prices(&w, GOLD));
    refused!(
        w.fund
            .try_confirm_without_feed(&r.officer, &w.waiting_nav()),
        ConfirmationNotNeeded
    );
}

#[test]
fn a_rejected_nav_can_be_proposed_again() {
    let w = ready();
    let r = &w.roles;
    let first = w.fund.propose_nav(&r.administrator, &prices(&w, GOLD));
    refused!(w.fund.try_reject_nav(&r.reviewer, &w.text("")), BadText);
    w.fund.reject_nav(&r.reviewer, &w.text("Let me look again"));
    assert_eq!(w.fund.nav_waiting(), None);
    w.set_prices(GOLD * 102 / 100, EURO);
    let again = w.fund.propose_nav(&r.administrator, &prices(&w, GOLD));
    assert_eq!(first, again);
    w.fund.approve_nav(&r.reviewer, &w.waiting_nav());
}

/// A feed can be wrong for one moment, and that moment can be the close. There is only one NAV
/// that the administrator can propose then. The reviewer rejects it, and that is enough to
/// close again. The orders stay locked in.
#[test]
fn a_wrong_price_at_the_close_does_not_last() {
    let w = invested();
    let r = &w.roles;
    let admin = &r.administrator;
    let eve = w.investor(5_000);
    w.pass(PERIOD - 1);
    let order = w.fund.subscribe(&eve, &(5_000 * UNIT));
    w.pass(DAY);
    w.set_prices(GOLD * 95 / 100, EURO);
    w.fund.close_period(&eve);
    let locked = w.fund.period(&2);
    w.pass(60);
    refused!(
        w.fund.try_propose_nav(admin, &prices(&w, GOLD)),
        NotTheClosingPrice
    );
    for who in [&eve, &r.reviewer, &r.manager, &r.officer] {
        refused!(w.fund.try_close_again(who), NotAdministrator);
    }
    refused!(w.fund.try_close_again(admin), ClosingStands);
    w.fund.propose_nav(admin, &prices(&w, GOLD * 95 / 100));
    refused!(w.fund.try_close_again(admin), NavAlreadyWaiting);
    w.fund
        .reject_nav(&r.reviewer, &w.text("Gold was not there"));
    assert!(w.fund.closing().unwrap().rejected);

    w.fund.close_again(admin);
    let closing = w.fund.closing().unwrap();
    assert_eq!((closing.period, closing.at), (2, w.now()));
    assert_eq!(closing.prices.get_unchecked(0).price, GOLD);
    assert_eq!(w.fund.period(&2), locked, "nothing else has changed");
    assert_eq!(w.book().open_period, 3);
    refused!(w.fund.try_cancel(&eve, &order), PeriodClosed);
    // Now there is nothing wrong with it any more.
    refused!(w.fund.try_close_again(admin), ClosingStands);
    w.fund.propose_nav(admin, &prices(&w, GOLD));
    let nav = w.fund.approve_nav(&r.reviewer, &w.waiting_nav());
    assert_eq!(nav.closed_at, closing.at);
    refused!(w.fund.try_close_again(admin), NothingToPrice);
}

/// Whoever has to sign must not be able to wait until the market makes an old price a gift for
/// somebody. After some days the prices count no longer, and only a new close helps.
#[test]
fn closing_prices_grow_too_old_to_sign() {
    let mut plan = plan();
    plan.terms.sign_within = 3 * DAY;
    let w = plan.open();
    let r = &w.roles;
    w.holder(1_000);
    w.pay(w.buying(0), 400 * UNIT);
    w.close();
    w.pass(3 * DAY - 1);
    let nav = w.fund.propose_nav(&r.administrator, &prices(&w, GOLD));
    refused!(w.fund.try_close_again(&r.administrator), NavAlreadyWaiting);
    w.pass(1);
    refused!(w.fund.try_approve_nav(&r.reviewer, &nav.nav), ClosingTooOld);
    w.set_prices(GOLD * 104 / 100, EURO);
    w.fund.close_again(&r.administrator);
    assert_eq!(w.fund.nav_waiting(), None);
    let fresh = w
        .fund
        .propose_nav(&r.administrator, &prices(&w, GOLD * 104 / 100));
    assert!(fresh.nav > nav.nav);
    w.fund.approve_nav(&r.reviewer, &fresh.nav);

    // The same if nobody has proposed anything.
    w.close();
    w.pass(3 * DAY);
    refused!(
        w.fund.try_propose_nav(&r.administrator, &prices(&w, GOLD)),
        ClosingTooOld
    );
    w.fund.close_again(&r.administrator);
}

/// What the manager did between the two closes counts, because the NAV now speaks of the second.
#[test]
fn a_period_closed_again_counts_everything_until_then() {
    let w = invested();
    let r = &w.roles;
    w.feed.forget(&symbol_short!("XAU"));
    w.close();
    w.pass(DAY);
    w.pay(w.selling(0), w.book().units.get_unchecked(0) / 2);
    w.pay(Purpose::Expense(w.payee.clone()), UNIT);
    w.fund.close_again(&r.administrator);
    let (book, closing) = (w.book(), w.fund.closing().unwrap());
    assert_eq!((closing.cash, closing.units), (book.cash, book.units));
    let nav = w.fund.propose_nav(&r.administrator, &prices(&w, GOLD));
    assert!(!nav.feed_silent);
    w.fund.approve_nav(&r.reviewer, &nav.nav);
    assert_eq!(w.book().fees_until, w.now());
}

/// Silence at the close hides that the fund is worth nothing. Its period can wait for a better
/// day, as if it had never closed.
#[test]
fn a_silent_close_does_not_trap_a_fund_that_is_worth_nothing() {
    let mut plan = plan();
    plan.terms.max_holding_bps = 10_000;
    let w = plan.open();
    w.holder(1_000);
    w.pass(300 * DAY);
    w.price_period(); // a fee is due now
    w.pay(w.buying(0), w.book().cash);
    let r = &w.roles;
    w.feed.forget(&symbol_short!("XAU"));
    w.close();
    w.set_prices(1, EURO);
    refused!(w.fund.try_close_again(&r.administrator), NavNotPositive);
    w.set_prices(GOLD / 2, EURO); // far from what it was, and right
    w.fund.close_again(&r.administrator);
    let nav = w.fund.propose_nav(&r.administrator, &prices(&w, GOLD / 2));
    w.fund.approve_nav(&r.reviewer, &nav.nav);
    w.close();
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
    let w = invested();
    let r = &w.roles;
    let held = w.book().units.get_unchecked(0);
    w.close();
    w.fund.propose_nav(&r.administrator, &prices(&w, GOLD));
    let nav = w.fund.approve_nav(&r.reviewer, &w.waiting_nav());
    assert_eq!(w.fund.nav_record(&2), Some(nav.clone()));
    let line = nav.lines.get_unchecked(0);
    assert_eq!((line.price, line.feed_price), (GOLD, GOLD));
    assert_eq!(line.units, held);

    // Without a closing price, it shows that no feed gave this one.
    w.feed.forget(&symbol_short!("XAU"));
    w.close();
    let said = GOLD + GOLD / 200;
    w.fund.propose_nav(&r.administrator, &prices(&w, said));
    w.fund.confirm_without_feed(&r.officer, &w.waiting_nav());
    let nav = w.fund.approve_nav(&r.reviewer, &w.waiting_nav());
    let line = nav.lines.get_unchecked(0);
    assert_eq!((line.price, line.feed_price), (said, 0));
}

#[test]
fn a_signature_covers_one_amount_only() {
    let w = invested();
    let r = &w.roles;
    // Only without a closing price can two proposals differ.
    w.feed.break_down(&true);
    w.close();
    let first = w.fund.propose_nav(&r.administrator, &prices(&w, GOLD)).nav;
    w.fund.reject_nav(&r.reviewer, &w.text("Check the cash"));
    // Another proposal takes its place before the old signatures arrive.
    w.fund
        .propose_nav(&r.administrator, &prices(&w, GOLD + GOLD / 100));
    refused!(w.fund.try_approve_nav(&r.reviewer, &first), NavChanged);
    refused!(
        w.fund.try_confirm_without_feed(&r.officer, &first),
        NavChanged
    );
}

#[test]
fn a_feed_that_falls_silent_after_the_close_changes_nothing() {
    let w = ready();
    let r = &w.roles;
    w.feed.break_down(&true);
    w.e.ledger().set_timestamp(w.now() + 3 * DAY);
    let nav = w.fund.propose_nav(&r.administrator, &prices(&w, GOLD));
    assert!(!nav.feed_silent);
    w.fund.approve_nav(&r.reviewer, &nav.nav);
}

#[test]
fn a_feed_that_is_back_after_the_close_does_not_give_the_closing_price() {
    let w = invested();
    let r = &w.roles;
    w.feed.break_down(&true);
    w.close();
    w.feed.break_down(&false);
    let nav = w.fund.propose_nav(&r.administrator, &prices(&w, GOLD));
    assert!(nav.feed_silent);
    refused!(
        w.fund.try_approve_nav(&r.reviewer, &nav.nav),
        OfficerMustConfirm
    );
    w.fund.confirm_without_feed(&r.officer, &nav.nav);
    w.fund.approve_nav(&r.reviewer, &nav.nav);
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
        w.pay(w.buying(asset), 125 * UNIT);
    }
    assert_eq!(w.book().cash, 0);
    for _ in 0..23 {
        w.fund.redeem(&ada, &(UNIT / 10));
        w.close();
        price(&w);
    }
    // Then the manager sells, and one NAV pays all of them.
    w.pay(w.selling(0), w.book().units.get_unchecked(0) / 2);
    w.fund.redeem(&ada, &(UNIT / 10));
    w.close();
    let used = w.e.cost_estimate().resources();
    std::println!("closing it: {used:?}");
    assert!(used.instructions < 40_000_000 && used.write_bytes < 40_000);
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
    let close_after = |seconds, last: i128| {
        let mut plan = plan();
        plan.terms.price_max_still = 4 * DAY;
        let w = plan.open();
        w.holder(1_000);
        w.pay(w.buying(0), 400 * UNIT);
        // The feed repeats itself with a fresh time, as a broken one did on the test network.
        w.pass(seconds);
        w.set_prices(last, EURO);
        w.close();
        w.fund.closing().unwrap().prices.get_unchecked(0).price
    };
    assert_eq!(close_after(4 * DAY, GOLD), GOLD, "a long weekend is fine");
    assert_eq!(close_after(4 * DAY + 1, GOLD), 0);
    // One small move shows that it is alive again.
    assert_eq!(close_after(4 * DAY + 1, GOLD + 1), GOLD + 1);
}

#[test]
fn without_a_feed_a_price_stays_near_the_last_one() {
    let w = invested();
    let r = &w.roles;
    w.feed.break_down(&true);
    w.close();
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
    w.pay(w.buying(0), 400 * UNIT);
    (w, second)
}

/// Closes the period and says whether the NAV at this gold price would need the officer.
fn needs_officer(w: &World, gold: i128) -> bool {
    w.close();
    w.fund
        .propose_nav(&w.roles.administrator, &prices(w, gold))
        .feed_silent
}

/// Has the waiting NAV signed by everybody it needs.
fn sign(w: &World) {
    let nav = w.fund.nav_waiting().unwrap();
    if nav.feed_silent {
        w.fund.confirm_without_feed(&w.roles.officer, &nav.nav);
    }
    w.fund.approve_nav(&w.roles.reviewer, &nav.nav);
}

#[test]
fn two_feeds_that_disagree_count_as_none() {
    let (w, second) = with_second_feed();
    let r = &w.roles;
    let symbol = symbol_short!("GOLD");
    second.set(&symbol, &(GOLD * 102 / 100));
    assert!(needs_officer(&w, GOLD));
    refused!(
        w.fund.try_approve_nav(&r.reviewer, &w.waiting_nav()),
        OfficerMustConfirm
    );
    sign(&w);
    // If they agree well enough, the first one gives the price, to the last digit.
    let near = GOLD * 1_005 / 1_000;
    second.set(&symbol, &near);
    w.close();
    let found = w.fund.closing().unwrap().prices.get_unchecked(0);
    assert_eq!((found.price, found.answers), (GOLD, vec![&w.e, GOLD, near]));
    refused!(
        w.fund.try_propose_nav(&r.administrator, &prices(&w, near)),
        NotTheClosingPrice
    );
}

#[test]
fn nothing_is_bought_while_two_feeds_disagree() {
    let (w, second) = with_second_feed();
    let buying = w.buying(0);
    let waits = w.propose(Purpose::Buy(0, GOLD * 102 / 100), 10 * UNIT);
    second.set(&symbol_short!("GOLD"), &(GOLD / 2));
    let r = &w.roles;
    let propose = |amount| {
        w.fund
            .try_propose_payment(&r.manager, &buying, &amount, &w.text("gold"))
    };
    refused!(propose(10 * UNIT), FeedSilent);
    refused!(w.fund.try_approve_payment(&r.reviewer, &waits), FeedSilent);
}

#[test]
fn a_second_feed_stands_in_for_the_first() {
    let (w, second) = with_second_feed();
    let r = &w.roles;
    w.feed.forget(&symbol_short!("XAU"));
    second.set(&symbol_short!("GOLD"), &(GOLD * 105 / 100));
    w.close();
    refused!(
        w.fund.try_propose_nav(&r.administrator, &prices(&w, GOLD)),
        NotTheClosingPrice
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
    w.close();
    refused!(
        w.fund
            .try_propose_nav(&r.administrator, &prices(&w, GOLD * 130 / 100)),
        TooFarFromLastPrice
    );
    let nav = w
        .fund
        .propose_nav(&r.administrator, &prices(&w, GOLD * 109 / 100));
    assert!(nav.feed_silent);
    sign(&w);

    // Nor in small steps. Without the other feed only an approved NAV moves the price it is
    // compared with, and what three people signed without any feed moves nothing.
    assert_eq!(set(118).price, 0);
    assert_eq!(set(109).price, GOLD * 109 / 100);
    assert!(!needs_officer(&w, GOLD * 109 / 100));
    assert_eq!(set(118).price, 0);
    set(109);
    sign(&w);
    assert_eq!(set(118).price, GOLD * 118 / 100);
}

/// The approval may come long after the close. By then the fund can know a newer price, and the
/// old one must not take its place.
#[test]
fn an_approval_does_not_bring_an_old_price_back() {
    let w = invested();
    let r = &w.roles;
    w.close();
    for step in 1..=3 {
        w.pass(DAY);
        w.set_prices(GOLD * (100 + 8 * step) / 100, EURO);
        w.fund.listen();
    }
    w.fund.propose_nav(&r.administrator, &prices(&w, GOLD));
    w.fund.approve_nav(&r.reviewer, &w.waiting_nav());
    w.feed.break_down(&true);
    assert!(needs_officer(&w, GOLD * 124 / 100));
}

/// Not even if the price has been back at the old number in the meantime.
#[test]
fn a_price_that_came_back_is_still_the_newest() {
    let w = invested();
    let r = &w.roles;
    w.close();
    for gold in [GOLD * 109 / 100, GOLD] {
        w.pass(DAY);
        w.set_prices(gold, EURO);
        w.fund.listen();
    }
    let heard_at = w.now();
    w.pass(DAY);
    w.fund.propose_nav(&r.administrator, &prices(&w, GOLD));
    w.fund.approve_nav(&r.reviewer, &w.waiting_nav());
    assert_eq!(w.book().seen.get_unchecked(0).trusted_at, heard_at);
}

/// The limit counts from what the feeds said last, not from the last NAV months ago. Otherwise
/// a market that rose slowly would look like a jump on the day a feed falls silent.
#[test]
fn a_slow_rise_is_no_jump_when_a_feed_falls_silent() {
    for feeds in [1, 2] {
        let (w, second) = match feeds {
            1 => {
                let w = invested();
                let second = TestFeedClient::new(&w.e, &w.feed.address);
                (w, second)
            }
            _ => with_second_feed(),
        };
        for day in 1..=12 {
            w.pass(DAY);
            let price = GOLD * (100 + day) / 100;
            w.set_prices(price, EURO);
            second.set(&symbol_short!("GOLD"), &price);
            assert_eq!(w.fund.listen().get_unchecked(0).price, price);
        }
        w.feed.forget(&symbol_short!("XAU"));
        let silent = needs_officer(&w, GOLD * 112 / 100);
        assert_eq!(silent, feeds == 1, "the second feed is enough");
    }
}

/// Two feeds do not make the same mistake, so any price they agree on is remembered.
#[test]
fn a_jump_that_two_feeds_agree_on_is_remembered() {
    let (w, second) = with_second_feed();
    let price = GOLD * 115 / 100;
    w.set_prices(price, EURO);
    second.set(&symbol_short!("GOLD"), &price);
    w.fund.listen();
    second.break_down(&true);
    assert!(!needs_officer(&w, price));
}

#[test]
fn small_trades_on_one_feed_do_not_move_the_price_either() {
    let (w, second) = with_second_feed();
    let compared = || w.book().seen.get_unchecked(0).trusted;
    w.pay(w.buying(0), UNIT);
    assert_eq!(compared(), GOLD);
    // Both feeds stand behind this price.
    let higher = GOLD * 1_005 / 1_000;
    w.set_prices(higher, EURO);
    second.set(&symbol_short!("GOLD"), &higher);
    w.pay(w.buying(0), UNIT);
    assert_eq!(compared(), higher);
    second.break_down(&true);
    w.set_prices(GOLD * 1_009 / 1_000, EURO);
    w.pay(w.selling(0), 100);
    assert_eq!(compared(), higher);
}

/// Otherwise anyone could wait for one wrong number and make the fund remember it, and an
/// honest price would be refused for as long as the feed stays silent.
#[test]
fn one_wrong_number_is_not_remembered() {
    let w = World::new();
    w.holder(1_000);
    w.pay(w.buying(0), 400 * UNIT);
    w.pass(DAY);
    w.set_prices(GOLD * 2, EURO);
    assert_eq!(w.fund.listen().get_unchecked(0).price, GOLD * 2);
    // Buying one asset reads the price of the others, but nobody signs for those.
    w.pay(w.buying(1), 10 * UNIT);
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
        w.pay(w.buying(0), 400 * UNIT);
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
            refused!(proposed, NotTheClosingPrice);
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
    let silent = || {
        let silent = needs_officer(&w, GOLD);
        sign(&w);
        silent
    };
    w.pass(DAY + 1);
    second.set(&symbol, &GOLD);
    assert!(silent(), "both have repeated one number for too long");
    // One that moves is enough, whichever it is. The first one gives the price if it counts.
    w.set_prices(GOLD + 1, EURO);
    assert!(!needs_officer(&w, GOLD + 1));
    sign(&w);
    w.pass(DAY + 1);
    w.set_prices(GOLD + 1, EURO);
    second.set(&symbol, &(GOLD + 2));
    assert!(!needs_officer(&w, GOLD + 2));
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
