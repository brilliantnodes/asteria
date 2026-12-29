use soroban_sdk::{contract, contractimpl, symbol_short};

use super::*;
use crate::{refused, PaymentStatus, Purpose};

fn funded() -> World {
    let w = World::new();
    w.holder(1_000);
    w
}

#[test]
fn the_manager_can_never_move_money_alone() {
    let w = funded();
    let r = &w.roles;
    let number = w.propose(Purpose::Buy(0), 100 * UNIT);
    assert_eq!(w.book().cash, 1_000 * UNIT, "a proposal moves nothing");
    for who in [&r.manager, &r.administrator, &r.officer, &r.agent] {
        refused!(w.fund.try_approve_payment(who, &number), NotReviewer);
    }
    let (why, memo) = (w.text("no"), w.text("mine"));
    for who in [&r.reviewer, &r.administrator, &r.officer, &r.agent] {
        refused!(
            w.fund.try_propose_payment(who, &Purpose::Fee, &UNIT, &memo),
            NotManager
        );
        refused!(w.fund.try_withdraw_payment(who, &number), NotManager);
    }
    refused!(
        w.fund.try_decline_payment(&r.manager, &number, &why),
        NotReviewer
    );
    w.fund.approve_payment(&r.reviewer, &number);
    refused!(
        w.fund.try_approve_payment(&r.reviewer, &number),
        PaymentFinished
    );
}

#[test]
fn buying_swaps_dollars_for_gold_in_one_step() {
    let w = funded();
    let payment = w.pay(Purpose::Buy(0), 350 * UNIT);
    assert_eq!(payment.status, PaymentStatus::Paid);
    // A tenth of an ounce, less the desk's 0.1%.
    assert_eq!(payment.received, UNIT / 10 * 999 / 1_000);
    let book = w.book();
    assert_eq!(book.cash, 650 * UNIT);
    assert_eq!(book.units.get_unchecked(0), payment.received);
    assert_eq!(w.gold.balance(&w.fund.address), payment.received);

    let back = w.pay(Purpose::Sell(0), payment.received);
    assert!(back.received > 349 * UNIT);
    assert_eq!(w.book().units.get_unchecked(0), 0);
    assert_eq!(w.book().cash, 650 * UNIT + back.received);
    w.check_promises();
}

#[test]
fn a_proposal_can_be_declined_or_withdrawn() {
    let w = funded();
    let r = &w.roles;
    let one = w.propose(Purpose::Buy(0), 100 * UNIT);
    refused!(
        w.fund.try_decline_payment(&r.reviewer, &one, &w.text("")),
        BadText
    );
    w.fund
        .decline_payment(&r.reviewer, &one, &w.text("Too early"));
    let two = w.propose(Purpose::Buy(0), 100 * UNIT);
    w.fund.withdraw_payment(&r.manager, &two);
    for number in [one, two] {
        refused!(
            w.fund.try_approve_payment(&r.reviewer, &number),
            PaymentFinished
        );
    }
    refused!(w.fund.try_approve_payment(&r.reviewer, &9), PaymentNotFound);
    assert_eq!(w.book().cash, 1_000 * UNIT);
}

#[test]
fn money_goes_only_where_the_terms_say() {
    let w = funded();
    let manager = &w.roles.manager;
    let memo = w.text("consulting");
    let friend = w.stranger(0);
    for purpose in [
        Purpose::Expense(friend),
        Purpose::Expense(manager.clone()),
        Purpose::Buy(2),
        Purpose::Sell(2),
    ] {
        refused!(
            w.fund.try_propose_payment(manager, &purpose, &UNIT, &memo),
            PayeeNotListed
        );
    }
    refused!(
        w.fund
            .try_propose_payment(manager, &Purpose::Fee, &0, &memo),
        BadAmount
    );
}

#[test]
fn expenses_have_a_cap_for_each_period() {
    let w = World::new();
    w.holder(1_000);
    w.price_period(); // the cap follows the latest NAV
    let audit = Purpose::Expense(w.payee.clone());
    let cap = w.book().net_assets / 100;
    w.pay(audit.clone(), cap - UNIT);
    let number = w.propose(audit.clone(), UNIT + 1);
    let reviewer = &w.roles.reviewer;
    refused!(w.fund.try_approve_payment(reviewer, &number), OverCostCap);
    w.pay(audit.clone(), UNIT);
    assert_eq!(w.dollar.balance(&w.payee), cap);
    w.price_period();
    w.pay(audit, UNIT);
    w.check_promises();
}

#[test]
fn only_a_fee_already_earned_can_be_paid() {
    let w = funded();
    let reviewer = &w.roles.reviewer;
    let early = w.propose(Purpose::Fee, UNIT);
    refused!(w.fund.try_approve_payment(reviewer, &early), OverFeesDue);
    w.pass(365 * DAY);
    let nav = w.price_period().nav;
    w.pay(Purpose::Fee, 10 * UNIT);
    assert_eq!(w.dollar.balance(&w.terms.fee_payee), 10 * UNIT);
    refused!(w.fund.try_approve_payment(reviewer, &early), OverFeesDue);
    assert_eq!(w.price_period().nav, nav, "paying it changes no price");
}

/// A NAV speaks of the moment the period closed, so the fund need not stand still for it.
#[test]
fn trades_go_on_while_a_nav_is_waiting() {
    let w = funded();
    w.close();
    let prices = vec![&w.e, GOLD, EURO];
    let nav = w.fund.propose_nav(&w.roles.administrator, &prices);
    w.pay(Purpose::Buy(0), 100 * UNIT);
    assert_eq!(w.fund.nav_waiting(), Some(nav.clone()));
    w.fund.approve_nav(&w.roles.reviewer, &nav.nav);
    assert_eq!(w.book().net_assets, nav.nav);
}

#[test]
fn the_fund_spends_only_its_own_money() {
    let w = funded();
    // Another 5,000 is in the contract, but waiting for its NAV.
    let ben = w.investor(5_000);
    w.fund.subscribe(&ben, &(5_000 * UNIT));
    let reviewer = &w.roles.reviewer;
    let big = w.propose(Purpose::Buy(0), 1_001 * UNIT);
    refused!(w.fund.try_approve_payment(reviewer, &big), NotEnoughCash);
    let none = w.propose(Purpose::Sell(1), 1);
    refused!(w.fund.try_approve_payment(reviewer, &none), NotEnoughUnits);
}

#[test]
fn one_asset_cannot_outgrow_its_limit() {
    let w = funded();
    let reviewer = &w.roles.reviewer;
    let big = w.propose(Purpose::Buy(0), 510 * UNIT);
    refused!(w.fund.try_approve_payment(reviewer, &big), OverHoldingLimit);
    w.pay(Purpose::Buy(0), 490 * UNIT);
    w.pay(Purpose::Buy(1), 490 * UNIT);
    let more = w.propose(Purpose::Buy(0), 15 * UNIT);
    refused!(
        w.fund.try_approve_payment(reviewer, &more),
        OverHoldingLimit
    );
    assert_eq!(w.book().cash, 20 * UNIT, "a refusal undoes the exchange");
    w.check_promises();
}

#[test]
fn investing_needs_a_live_feed() {
    let w = funded();
    let number = w.propose(Purpose::Buy(0), 100 * UNIT);
    w.e.ledger().set_timestamp(w.now() + 901); // the desk still quotes the old price
    let reviewer = &w.roles.reviewer;
    refused!(w.fund.try_approve_payment(reviewer, &number), FeedSilent);
}

/// The desk numbers its refusals from one, like the fund. Passed on, they would name the
/// wrong reason: this one would say that only the administrator may do this.
#[test]
fn a_desk_that_refuses_is_not_mistaken_for_the_fund() {
    let w = funded();
    let number = w.propose(Purpose::Buy(0), 100 * UNIT);
    w.feed.forget(&soroban_sdk::symbol_short!("XAU"));
    let cash = w.book().cash;
    let answer = w.fund.try_approve_payment(&w.roles.reviewer, &number);
    refused!(answer, ExchangeFailed);
    assert_eq!(w.book().cash, cash);
}

/// A desk that takes the money and sends back whatever it was told to.
#[contract]
struct BadDesk;

#[contractimpl]
impl BadDesk {
    pub fn cheat(e: Env, sends: i128, takes: i128) {
        let own = e.storage().instance();
        own.set(&symbol_short!("sends"), &sends);
        own.set(&symbol_short!("takes"), &takes);
    }

    pub fn exchange(e: Env, account: Address, give: Address, _amount: i128, take: Address) -> i128 {
        let own = e.storage().instance();
        let takes: i128 = own.get(&symbol_short!("takes")).unwrap();
        let sends: i128 = own.get(&symbol_short!("sends")).unwrap();
        let desk = e.current_contract_address();
        TokenClient::new(&e, &give).transfer(&account, &desk, &takes);
        TokenClient::new(&e, &take).transfer(&desk, &account, &sends);
        i128::MAX // the fund must not believe this
    }
}

#[test]
fn a_dishonest_desk_gets_nothing() {
    let mut plan = plan();
    let desk = plan.e.register(BadDesk, ());
    let gold = plan.terms.assets.get_unchecked(0).token;
    StellarAssetClient::new(&plan.e, &gold).mint(&desk, &UNIT);
    plan.terms.desk = desk.clone();
    let w = plan.open();
    w.holder(1_000);
    let bad = BadDeskClient::new(&w.e, &desk);
    let number = w.propose(Purpose::Buy(0), 350 * UNIT);
    let reviewer = &w.roles.reviewer;

    // It returns 2% less gold than the feed says the money is worth.
    bad.cheat(&(UNIT / 10 * 98 / 100), &(350 * UNIT));
    refused!(
        w.fund.try_approve_payment(reviewer, &number),
        UnfairExchange
    );
    assert_eq!(w.dollar.balance(&w.fund.address), 1_000 * UNIT);

    bad.cheat(&(UNIT / 10), &(350 * UNIT));
    let paid = w.fund.approve_payment(reviewer, &number);
    assert_eq!(paid.received, UNIT / 10, "measured, not believed");
    w.check_promises();
}

#[test]
fn trading_back_and_forth_cannot_drain_the_fund() {
    let w = funded();
    let start = w.book().net_assets;
    let reviewer = &w.roles.reviewer;
    // The desk keeps 0.1% of each trade, and the two who sign keep trading.
    let mut trades = 0;
    loop {
        let units = w.book().units.get_unchecked(0);
        let (purpose, amount) = match units {
            0 => (Purpose::Buy(0), 450 * UNIT),
            _ => (Purpose::Sell(0), units),
        };
        let number = w.propose(purpose, amount);
        match w.fund.try_approve_payment(reviewer, &number) {
            Ok(_) => trades += 1,
            refusal => {
                refused!(refusal, OverCostCap);
                break;
            }
        }
        assert!(trades < 100, "nothing stops them");
    }
    assert!(trades > 20, "ordinary trading is not in the way");
    assert!(w.book().spent <= start / 100);
    let worth = w.price_period().nav;
    assert!(worth >= start - start / 100 - UNIT / 1_000);
    // The next NAV starts a new count.
    assert_eq!(w.book().spent, 0);
}

#[test]
fn the_books_can_be_held_against_the_ledger() {
    let w = funded();
    w.pay(Purpose::Buy(0), 350 * UNIT);
    let ben = w.investor(50);
    w.fund.subscribe(&ben, &(50 * UNIT));
    StellarAssetClient::new(&w.e, &w.dollar.address).mint(&w.fund.address, &UNIT);
    let found = w.fund.reserves();
    let dollars = found.get_unchecked(0);
    assert_eq!(dollars.token, w.dollar.address);
    assert_eq!(dollars.in_books, 700 * UNIT);
    assert_eq!(
        dollars.in_contract,
        701 * UNIT,
        "a gift is not in the books"
    );
    let gold = found.get_unchecked(1);
    assert_eq!(gold.in_books, gold.in_contract);
    assert_eq!(found.len(), 3);
}

#[test]
fn an_overdue_redemption_comes_before_new_purchases() {
    let mut plan = plan();
    plan.terms.gate_max_wait = 3;
    let w = plan.open();
    let ada = w.holder(1_000);
    w.pay(Purpose::Buy(0), 490 * UNIT);
    w.pay(Purpose::Buy(1), 490 * UNIT);
    let order = w.fund.redeem(&ada, &(w.share.balance(&ada) / 2));
    for _ in 0..4 {
        w.pass(PERIOD);
        w.price_period();
    }
    assert!(w.fund.note(&ada, &order).still_waiting > 0);
    // The manager may sell to pay her, but not buy.
    w.pay(Purpose::Sell(0), w.book().units.get_unchecked(0) / 2);
    let number = w.propose(Purpose::Buy(1), 10 * UNIT);
    refused!(
        w.fund.try_approve_payment(&w.roles.reviewer, &number),
        RedeemersFirst
    );
    w.pay(Purpose::Sell(0), w.book().units.get_unchecked(0));
    w.pay(Purpose::Sell(1), w.book().units.get_unchecked(1));
    w.pass(PERIOD);
    w.price_period();
    assert_eq!(w.fund.note(&ada, &order).still_waiting, 0);
    w.fund.approve_payment(&w.roles.reviewer, &number);
}
