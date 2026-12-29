//! Leaving with a slice of everything, when nobody else is there to help.
use super::*;
use crate::{refused, OrderStatus};

/// A fund that is almost fully invested, one investor who wants out, and one who stays.
fn invested() -> (World, Address, Address, u32) {
    let w = World::new();
    let leaver = w.investor(1_000);
    let stayer = w.investor(3_000);
    let orders = [
        w.fund.subscribe(&leaver, &(1_000 * UNIT)),
        w.fund.subscribe(&stayer, &(3_000 * UNIT)),
    ];
    w.price_period();
    w.fund.collect(&leaver, &orders[0]);
    w.fund.collect(&stayer, &orders[1]);
    w.pay(w.buying(0), 1_900 * UNIT);
    w.pay(w.buying(1), 1_900 * UNIT);
    let order = w.fund.redeem(&leaver, &w.share.balance(&leaver));
    (w, leaver, stayer, order)
}

fn nothing(w: &World) -> Vec<Address> {
    Vec::new(&w.e)
}

/// What a share stands for: cash and units for each million shares.
fn behind_a_share(w: &World) -> [i128; 3] {
    let book = w.book();
    let each = |total: i128| total * 1_000_000 / book.shares;
    let (gold, euro) = (book.units.get_unchecked(0), book.units.get_unchecked(1));
    [each(book.cash - book.fees_due), each(gold), each(euro)]
}

#[test]
fn an_investor_leaves_when_everybody_else_is_gone() {
    let (w, leaver, _, order) = invested();
    w.feed.break_down(&true);
    w.e.ledger().set_timestamp(w.now() + 90 * DAY);
    let before = w.book();
    let slice = w.fund.leave_in_kind(&leaver, &order, &nothing(&w));

    // A quarter of the shares is a quarter of everything.
    let gold = before.units.get_unchecked(0);
    assert_eq!(slice.units.get_unchecked(0), gold / 4);
    assert_eq!(slice.cash, before.cash / 4);
    assert_eq!(w.gold.balance(&leaver), slice.units.get_unchecked(0));
    assert_eq!(w.euro.balance(&leaver), slice.units.get_unchecked(1));
    assert_eq!(w.dollar.balance(&leaver), slice.cash);
    assert_eq!(w.book().shares, before.shares - slice.shares);

    let note = w.fund.note(&leaver, &order);
    assert_eq!(note.order.status, OrderStatus::InKind);
    assert_eq!(note.order.in_kind, vec![&w.e, slice]);
    assert_eq!((note.to_collect, note.still_waiting), (0, 0));
    w.check_promises();
}

#[test]
fn only_the_investor_signs() {
    let (w, leaver, _, order) = invested();
    w.pass(90 * DAY);
    w.fund.leave_in_kind(&leaver, &order, &nothing(&w));
    let signed = w.e.auths();
    assert_eq!(signed.len(), 1);
    assert_eq!(signed[0].0, leaver);
}

#[test]
fn nobody_else_can_make_an_investor_leave() {
    let (w, leaver, _, order) = invested();
    w.pass(90 * DAY);
    w.e.set_auths(&[]);
    assert!(w
        .fund
        .try_leave_in_kind(&leaver, &order, &nothing(&w))
        .is_err());
}

#[test]
fn it_is_there_only_for_those_who_waited() {
    let (w, leaver, _, order) = invested();
    let none = nothing(&w);
    refused!(
        w.fund.try_leave_in_kind(&leaver, &order, &none),
        StillInLine
    );
    w.pass(90 * DAY - 1);
    refused!(
        w.fund.try_leave_in_kind(&leaver, &order, &none),
        StillInLine
    );
    w.pass(1);
    w.fund.leave_in_kind(&leaver, &order, &none);
    refused!(
        w.fund.try_leave_in_kind(&leaver, &order, &none),
        OrderFinished
    );
}

#[test]
fn a_frozen_wallet_stays_and_an_expired_one_may_go() {
    let (w, leaver, _, order) = invested();
    w.pass(400 * DAY);
    w.fund
        .freeze(&w.roles.officer, &leaver, &w.text("Under review"));
    let none = nothing(&w);
    refused!(
        w.fund.try_leave_in_kind(&leaver, &order, &none),
        WalletFrozen
    );
    w.fund.unfreeze(&w.roles.officer, &leaver);
    w.fund.leave_in_kind(&leaver, &order, &none);
}

#[test]
fn those_who_stay_keep_what_they_had() {
    let (w, leaver, _, order) = invested();
    // A fee has built up, and it is part of the sum.
    w.pass(MONTH);
    w.price_period();
    w.pass(60 * DAY);
    assert!(w.book().fees_due > 0);
    let before = behind_a_share(&w);
    w.fund.leave_in_kind(&leaver, &order, &nothing(&w));
    for (now, before) in behind_a_share(&w).iter().zip(before) {
        assert!((0..=1).contains(&(now - before)), "{now} after {before}");
    }
}

#[test]
fn money_already_earned_comes_along() {
    let (w, leaver, _, order) = invested();
    w.pass(MONTH);
    w.price_period(); // the fund had cash for a part of the redemption
    let note = w.fund.note(&leaver, &order);
    assert!(note.to_collect > 0 && note.still_waiting > 0);
    w.pass(60 * DAY);
    let slice = w.fund.leave_in_kind(&leaver, &order, &nothing(&w));
    assert_eq!(slice.shares, note.still_waiting);
    assert_eq!(w.dollar.balance(&leaver), note.to_collect + slice.cash);
    assert!(w.book().owed <= 1);
    assert_eq!(w.fund.note(&leaver, &order).to_collect, 0);
}

#[test]
fn an_order_that_was_paid_in_full_cannot_be_taken_twice() {
    let w = World::new();
    let ada = w.holder(1_000);
    let order = w.fund.redeem(&ada, &UNIT);
    w.price_period();
    w.pass(90 * DAY);
    refused!(
        w.fund.try_leave_in_kind(&ada, &order, &nothing(&w)),
        NothingWaiting
    );
    assert!(w.fund.collect(&ada, &order) > 0);
}

#[test]
fn a_nav_that_waits_stays_fair() {
    let (w, leaver, stayer, order) = invested();
    w.pass(2 * MONTH);
    w.price_period();
    w.pass(MONTH);
    let new = w.investor(1_000);
    let entry = w.fund.subscribe(&new, &(1_000 * UNIT));
    w.close();
    let prices = vec![&w.e, GOLD, EURO];
    let nav = w.fund.propose_nav(&w.roles.administrator, &prices);
    // The investor leaves between the proposal and the approval. Nobody has to start again.
    w.fund.leave_in_kind(&leaver, &order, &nothing(&w));
    w.fund.approve_nav(&w.roles.reviewer, &nav.nav);

    let shares = w.share.balance(&stayer);
    let after = w.book();
    let stayed = nav.nav * shares / nav.shares;
    let all = stayed + 1_000 * UNIT;
    assert!((after.net_assets - all).abs() < 10, "{}", after.net_assets);
    w.fund.collect(&new, &entry);
    assert_eq!(
        w.share.balance(&new),
        1_000 * UNIT * nav.shares / nav.nav,
        "bought at the same price"
    );

    // The next NAV finds the same price for each share.
    let next = w.price_period();
    let moved = next.share_price - nav.share_price;
    assert!((-10..=10).contains(&moved), "moved by {moved}");
    w.check_promises();
}

#[test]
fn everyone_can_leave_in_kind() {
    let (w, leaver, stayer, first) = invested();
    let second = w.fund.redeem(&stayer, &w.share.balance(&stayer));
    w.pass(90 * DAY);
    w.fund.leave_in_kind(&leaver, &first, &nothing(&w));
    w.fund.leave_in_kind(&stayer, &second, &nothing(&w));
    let book = w.book();
    assert_eq!((book.shares, book.net_assets), (0, 0));
    assert_eq!(book.units, vec![&w.e, 0, 0]);
    assert!(book.cash <= 1);
    w.check_promises();
}

#[test]
fn a_token_that_cannot_be_sent_waits_for_the_investor() {
    let (w, leaver, _, order) = invested();
    w.pass(90 * DAY);
    let before = w.book();
    let gold = &w.gold.address;
    let without = vec![&w.e, gold.clone()];
    let slice = w.fund.leave_in_kind(&leaver, &order, &without);
    let mine = slice.units.get_unchecked(0);
    assert_eq!(mine, before.units.get_unchecked(0) / 4);
    assert_eq!(w.gold.balance(&leaver), 0);
    assert!(w.euro.balance(&leaver) > 0);
    // It is no longer the fund's, so no price and no other investor counts on it.
    let books = before.units.get_unchecked(0) - mine;
    assert_eq!(w.book().units.get_unchecked(0), books);
    assert_eq!(w.gold.balance(&w.fund.address), books + mine);
    w.price_period();

    // Anyone may send it on, once, and only to the investor.
    assert_eq!(w.fund.collect_left(&leaver, &order, gold), mine);
    assert_eq!(w.gold.balance(&leaver), mine);
    let euro = &w.euro.address;
    for token in [gold, euro] {
        refused!(
            w.fund.try_collect_left(&leaver, &order, token),
            NothingToCollect
        );
    }
    w.check_promises();
}

#[test]
fn dollars_left_behind_wait_with_what_the_order_had_earned() {
    let w = World::new();
    let leaver = w.holder(1_000);
    let order = w.fund.redeem(&leaver, &w.share.balance(&leaver));
    w.pass(MONTH);
    w.price_period(); // the gate pays a tenth
    w.pass(60 * DAY);
    let before = w.book();
    let owed = w.fund.note(&leaver, &order).to_collect;
    let dollar = &w.dollar.address;
    let without = vec![&w.e, dollar.clone()];
    let slice = w.fund.leave_in_kind(&leaver, &order, &without);
    assert!(owed > 0 && slice.cash > 0);
    assert_eq!(w.dollar.balance(&leaver), 0);
    assert_eq!(w.book().cash, before.cash - slice.cash);
    assert_eq!(w.book().owed, before.owed - owed);
    let sent = w.fund.collect_left(&leaver, &order, dollar);
    assert_eq!(sent, slice.cash + owed);
    assert_eq!(w.dollar.balance(&leaver), sent);
    w.check_promises();
}

/// If a token's issuer takes some back, it has to show before the first investor collects.
#[test]
fn the_reserves_include_what_was_left_behind() {
    let (w, leaver, _, order) = invested();
    let e = &w.e;
    w.pass(90 * DAY);
    let (gold, dollar) = (&w.gold.address, &w.dollar.address);
    let sums = || Vec::from_iter(e, w.fund.reserves().iter().map(|line| line.in_books));
    let before = sums();
    let without = vec![e, gold.clone(), dollar.clone()];
    let slice = w.fund.leave_in_kind(&leaver, &order, &without);
    let left = vec![e, slice.cash, slice.units.get_unchecked(0), 0];
    assert_eq!(w.book().left, left);
    let gone = vec![e, 0, 0, slice.units.get_unchecked(1)];
    let after = before.iter().zip(gone.iter()).map(|(sum, gone)| sum - gone);
    assert_eq!(sums(), Vec::from_iter(e, after));
    for line in w.fund.reserves().iter() {
        assert_eq!(line.in_contract, line.in_books);
    }
    w.fund.collect_left(&leaver, &order, gold);
    w.fund.collect_left(&leaver, &order, dollar);
    assert_eq!(w.book().left, vec![e, 0, 0, 0]);
    w.check_promises();
}

#[test]
fn a_frozen_wallet_waits_for_what_it_left_behind() {
    let (w, leaver, _, order) = invested();
    w.pass(90 * DAY);
    let gold = &w.gold.address;
    let without = vec![&w.e, gold.clone()];
    w.fund.leave_in_kind(&leaver, &order, &without);
    let officer = &w.roles.officer;
    w.fund.freeze(officer, &leaver, &w.text("Under review"));
    refused!(w.fund.try_collect_left(&leaver, &order, gold), WalletFrozen);
    w.fund.unfreeze(officer, &leaver);
    assert!(w.fund.collect_left(&leaver, &order, gold) > 0);
}

/// Someone who gives up a slice must not make the last crumb of a share worth all of it.
/// The next investor would then pay in and get no share at all.
#[test]
fn leaving_tokens_behind_does_not_move_the_share_price() {
    let w = World::new();
    let mallory = w.holder(1_000);
    let order = w.fund.redeem(&mallory, &(w.share.balance(&mallory) - UNIT));
    for _ in 0..3 {
        w.pass(MONTH);
        w.price_period();
    }
    let ada = w.investor(600);
    let entry = w.fund.subscribe(&ada, &(600 * UNIT));
    w.close();
    let without = vec![&w.e, w.dollar.address.clone()];
    w.fund.leave_in_kind(&mallory, &order, &without);
    assert_eq!(w.book().shares, UNIT, "one share is left");

    let prices = vec![&w.e, GOLD, EURO];
    let nav = w.fund.propose_nav(&w.roles.administrator, &prices);
    assert!(nav.share_price < 10 * UNIT, "{}", nav.share_price);
    w.fund.approve_nav(&w.roles.reviewer, &nav.nav);
    assert!(w.fund.collect(&ada, &entry) > 60 * UNIT);
    w.check_promises();
}

#[test]
fn a_fee_the_cash_cannot_cover_shrinks() {
    let w = World::new();
    let ada = w.holder(1_000);
    w.pay(w.buying(0), 500 * UNIT);
    w.pay(w.buying(1), 495 * UNIT);
    let order = w.fund.redeem(&ada, &(w.share.balance(&ada) / 2));
    // Two years of fees are more than the five dollars left in cash.
    for _ in 0..24 {
        w.pass(MONTH);
        w.price_period();
    }
    let before = w.book();
    assert!(before.fees_due > before.cash);
    let slice = w.fund.leave_in_kind(&ada, &order, &nothing(&w));
    assert_eq!(slice.cash, 0);
    let after = w.book();
    assert!(after.fees_due < before.fees_due && after.fees_due >= 0);
    w.check_promises();
}

/// Runs the compiled contract with eight assets, and measures it.
#[test]
fn the_largest_slice_fits_in_one_transaction() {
    let w = widest_plan().open_compiled();
    let ada = w.holder_at(1_000, &Vec::from_array(&w.e, [GOLD; 8]));
    for asset in 0..8 {
        w.pay(w.buying(asset), 120 * UNIT);
    }
    let order = w.fund.redeem(&ada, &(50 * UNIT));
    w.pass(90 * DAY);
    let slice = w.fund.leave_in_kind(&ada, &order, &nothing(&w));
    let used = w.e.cost_estimate().resources();
    std::println!("largest slice: {used:?}");
    assert!(slice.units.iter().all(|units| units > 0));
    assert!(used.instructions < 40_000_000 && used.mem_bytes < 10_000_000);
    assert!(used.memory_read_entries + used.write_entries < 80);
    assert!(used.write_entries < 40 && used.write_bytes < 40_000);
}
