use super::*;
use crate::{refused, OrderStatus, Purpose};

#[test]
fn money_waits_apart_until_the_nav() {
    let w = World::new();
    let ada = w.investor(100);
    let order = w.fund.subscribe(&ada, &(100 * UNIT));
    assert_eq!(w.dollar.balance(&ada), 0);
    let book = w.book();
    assert_eq!((book.cash, book.waiting), (0, 100 * UNIT));
    refused!(w.fund.try_collect(&ada, &order), NothingToCollect);

    w.price_period();
    let book = w.book();
    assert_eq!((book.cash, book.waiting), (100 * UNIT, 0));
    assert_eq!(book.shares, 10 * UNIT, "ten dollars a share at first");

    let note = w.fund.note(&ada, &order);
    assert_eq!((note.due, note.to_collect), (10 * UNIT, 10 * UNIT));
    assert_eq!(w.fund.collect(&ada, &order), 10 * UNIT);
    assert_eq!(w.share.balance(&ada), 10 * UNIT);
    refused!(w.fund.try_collect(&ada, &order), OrderFinished);
    let note = w.fund.note(&ada, &order);
    assert_eq!((note.due, note.to_collect), (10 * UNIT, 0));
}

#[test]
fn small_and_nonsense_orders_are_refused() {
    let w = World::new();
    let ada = w.holder(100);
    refused!(w.fund.try_subscribe(&ada, &(10 * UNIT - 1)), BelowMinimum);
    refused!(w.fund.try_subscribe(&ada, &-UNIT), BelowMinimum);
    refused!(w.fund.try_redeem(&ada, &0), BadAmount);
    refused!(w.fund.try_redeem(&ada, &-1), BadAmount);
    assert!(w.fund.try_redeem(&ada, &(11 * UNIT)).is_err(), "too many");
    refused!(w.fund.try_collect(&ada, &99), OrderNotFound);
}

#[test]
fn everyone_in_a_period_deals_at_one_price() {
    let w = World::new();
    let ada = w.holder(1_000);
    // The fund buys gold, and gold rises by 20%.
    w.pay(Purpose::Buy(0), 400 * UNIT);
    let (ben, cyd) = (w.investor(300), w.investor(300));
    let early = w.fund.subscribe(&ben, &(300 * UNIT));
    w.pass(PERIOD);
    let late = w.fund.subscribe(&cyd, &(300 * UNIT));
    w.close();
    w.set_prices(GOLD * 12 / 10, EURO);
    let prices = vec![&w.e, GOLD * 12 / 10, EURO];
    w.fund.propose_nav(&w.roles.administrator, &prices);
    let nav = w.fund.approve_nav(&w.roles.reviewer, &w.waiting_nav());
    assert!(nav.share_price > 10 * UNIT);

    assert_eq!(w.fund.collect(&ben, &early), w.fund.collect(&cyd, &late));
    // Newcomers paid the new price, so the early holder keeps the whole gain.
    let worth = |who| w.fund.statement(who).value;
    assert!(worth(&ada) > 1_078 * UNIT && worth(&ada) <= nav.nav);
    assert!((worth(&ben) - 300 * UNIT).abs() < 100);
    w.check_promises();
}

#[test]
fn an_order_can_be_cancelled_only_while_its_period_is_open() {
    let w = World::new();
    let ada = w.holder(100);
    let sell = w.fund.redeem(&ada, &(2 * UNIT));
    assert_eq!(w.share.balance(&ada), 8 * UNIT);
    w.fund.cancel(&ada, &sell);
    assert_eq!(w.share.balance(&ada), 10 * UNIT);
    assert_eq!(
        w.fund.note(&ada, &sell).order.status,
        OrderStatus::Cancelled
    );
    refused!(w.fund.try_cancel(&ada, &sell), OrderFinished);

    let ben = w.investor(50);
    let buy = w.fund.subscribe(&ben, &(50 * UNIT));
    refused!(w.fund.try_cancel(&ada, &9), OrderNotFound);
    w.close();
    refused!(w.fund.try_cancel(&ben, &buy), PeriodClosed);
    let next = w.fund.redeem(&ada, &UNIT);
    assert_eq!(w.fund.note(&ada, &next).order.period, 3, "never shut out");
}

#[test]
fn anyone_may_close_a_period_whose_time_is_up() {
    let w = World::new();
    let passer_by = w.stranger(0);
    refused!(w.fund.try_close_period(&passer_by), PeriodNotOver);
    w.pass(PERIOD - 1);
    refused!(w.fund.try_close_period(&passer_by), PeriodNotOver);
    w.pass(1);
    assert_eq!(w.fund.close_period(&passer_by), 1);
    w.pass(PERIOD);
    // One period at a time: the first still has no NAV.
    refused!(w.fund.try_close_period(&passer_by), EarlierPeriodNotPriced);
    refused!(
        w.fund.try_close_period(&w.roles.administrator),
        EarlierPeriodNotPriced
    );
}

#[test]
fn anyone_may_collect_but_only_the_investor_is_paid() {
    let w = World::new();
    let ada = w.investor(100);
    let order = w.fund.subscribe(&ada, &(100 * UNIT));
    w.price_period();
    w.e.set_auths(&[]);
    w.fund.collect(&ada, &order); // signed by nobody
    assert_eq!(w.share.balance(&ada), 10 * UNIT);
}

#[test]
fn the_gate_holds_back_and_pays_the_oldest_first() {
    let w = World::new();
    let ada = w.holder(1_000);
    let ben = w.holder(1_000);
    let first = w.fund.redeem(&ada, &(50 * UNIT));
    let nav = w.price_period();
    let gate = nav.nav / 10;
    let paid = w.fund.note(&ada, &first).due;
    assert!(paid <= gate && paid > gate - 100, "{paid} of {gate}");

    // Ben asks later, so Ada's request comes first at the next NAV.
    let second = w.fund.redeem(&ben, &(50 * UNIT));
    let nav = w.price_period();
    assert_eq!(w.fund.note(&ben, &second).due, 0);
    refused!(w.fund.try_collect(&ben, &second), NothingToCollect);
    let more = w.fund.note(&ada, &first).due - paid;
    assert!(more <= nav.nav / 10 && more > nav.nav / 10 - 100);

    // Ada collects twice, and never more than she is due.
    let before = w.dollar.balance(&ada);
    let got = w.fund.collect(&ada, &first);
    assert_eq!(got, paid + more);
    refused!(w.fund.try_collect(&ada, &first), NothingToCollect);
    w.price_period();
    let got = got + w.fund.collect(&ada, &first);
    assert_eq!(w.dollar.balance(&ada) - before, got);
    assert_eq!(w.fund.note(&ada, &first).still_waiting, 0);
    assert_eq!(w.fund.note(&ada, &first).order.status, OrderStatus::Settled);
    assert!(got <= 500 * UNIT && got > 499 * UNIT);
    assert!(
        w.fund.note(&ben, &second).due > 0,
        "what is left goes to Ben"
    );
    w.check_promises();
}

#[test]
fn after_twelve_periods_the_gate_no_longer_applies() {
    let mut plan = plan();
    plan.terms.gate_bps = 1;
    plan.terms.gate_floor = 0;
    let w = plan.open();
    let ada = w.holder(1_000);
    let order = w.fund.redeem(&ada, &(100 * UNIT));
    for _ in 0..12 {
        w.price_period();
        assert!(w.fund.note(&ada, &order).still_waiting > 98 * UNIT);
    }
    w.price_period();
    assert_eq!(w.fund.note(&ada, &order).still_waiting, 0);
    assert!(w.fund.collect(&ada, &order) > 999 * UNIT);
    assert_eq!(w.book().shares, 0);
    w.check_promises();
}

#[test]
fn a_redemption_is_never_paid_with_money_the_fund_does_not_have() {
    let mut plan = plan();
    plan.terms.gate_bps = 10_000;
    plan.terms.max_holding_bps = 10_000;
    let w = plan.open();
    let ada = w.holder(1_000);
    w.pay(Purpose::Buy(0), 900 * UNIT);
    let order = w.fund.redeem(&ada, &(100 * UNIT));
    w.price_period();
    let note = w.fund.note(&ada, &order);
    assert!(note.due <= 100 * UNIT && note.due > 99 * UNIT);
    assert!(note.still_waiting > 89 * UNIT);
    w.check_promises();

    // The manager sells the gold and everyone is paid.
    w.pay(Purpose::Sell(0), w.book().units.get_unchecked(0));
    w.price_period();
    assert_eq!(w.fund.note(&ada, &order).still_waiting, 0);
    w.fund.collect(&ada, &order);
    w.check_promises();
}

#[test]
fn a_fund_that_was_emptied_starts_again_at_the_first_price() {
    let mut plan = plan();
    plan.terms.gate_bps = 10_000;
    let w = plan.open();
    let ada = w.holder(1_000);
    let out = w.fund.redeem(&ada, &(100 * UNIT));
    w.price_period();
    w.fund.collect(&ada, &out);
    assert_eq!(w.book().shares, 0);
    let ben = w.holder(500);
    assert_eq!(w.share.balance(&ben), 50 * UNIT);
}

#[test]
fn a_stalled_fund_gives_orders_back() {
    let w = World::new();
    let ada = w.holder(100);
    let ben = w.investor(50);
    let buy = w.fund.subscribe(&ben, &(50 * UNIT));
    let sell = w.fund.redeem(&ada, &(4 * UNIT));
    refused!(w.fund.try_reclaim(&ben, &buy), NotStalled);
    w.close();
    w.pass(7 * DAY - 1);
    refused!(w.fund.try_reclaim(&ben, &buy), NotStalled);
    w.pass(1);
    w.fund.reclaim(&ben, &buy);
    w.fund.reclaim(&ada, &sell);
    assert_eq!(w.dollar.balance(&ben), 50 * UNIT);
    assert_eq!(w.share.balance(&ada), 10 * UNIT);
    refused!(w.fund.try_reclaim(&ben, &buy), OrderFinished);

    // The NAV can still come later, and deals only what is left.
    let nav = w
        .fund
        .propose_nav(&w.roles.administrator, &vec![&w.e, GOLD, EURO]);
    w.fund.approve_nav(&w.roles.reviewer, &w.waiting_nav());
    assert_eq!(nav.shares, w.book().shares);
    refused!(w.fund.try_collect(&ben, &buy), OrderFinished);
    w.check_promises();
}

#[test]
fn a_priced_period_cannot_be_reclaimed() {
    let w = World::new();
    let ada = w.investor(100);
    let order = w.fund.subscribe(&ada, &(100 * UNIT));
    w.price_period();
    w.pass(30 * DAY);
    refused!(w.fund.try_reclaim(&ada, &order), NotStalled);
}

#[test]
fn rounding_leaves_no_share_behind() {
    let w = World::new();
    w.holder(1_000);
    w.pay(Purpose::Buy(0), 333 * UNIT + 7); // makes the share price uneven
    let sums = [10 * UNIT + 1, 11 * UNIT + 3, 17 * UNIT + 9];
    let people = sums.map(|sum| {
        let who = w.investor(20);
        let order = w.fund.subscribe(&who, &sum);
        (who, order)
    });
    w.price_period();
    let before = w.share.balance(&w.fund.address);
    let got: i128 = people
        .iter()
        .map(|(who, order)| w.fund.collect(who, order))
        .sum();
    assert_eq!(got, before);
    assert_eq!(w.share.balance(&w.fund.address), 0);
}

#[test]
fn a_statement_shows_the_latest_orders_first() {
    let w = World::new();
    let ada = w.holder(100);
    let order = w.fund.redeem(&ada, &UNIT);
    let page = w.fund.statement(&ada);
    assert_eq!(page.shares, 9 * UNIT);
    assert_eq!(page.value, 9 * page.share_price);
    assert_eq!(page.notes.len(), 2);
    assert_eq!(page.notes.get_unchecked(0).number, order);
    let empty = w.fund.statement(&w.stranger(0));
    assert_eq!((empty.shares, empty.notes.len()), (0, 0));
}

#[test]
fn periods_cannot_be_rushed() {
    let mut plan = plan();
    plan.terms.min_period = DAY;
    let w = plan.open();
    let admin = &w.roles.administrator;
    refused!(w.fund.try_close_period(admin), PeriodNotOver);
    w.pass(DAY - 1);
    refused!(w.fund.try_close_period(admin), PeriodNotOver);
    w.pass(1);
    let anyone = w.stranger(0);
    refused!(w.fund.try_close_period(&anyone), PeriodNotOver);
    w.fund.close_period(admin);
}
