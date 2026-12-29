use soroban_sdk::{contract, contractimpl, symbol_short};

use super::*;
use crate::math::mul_div;
use crate::{refused, PaymentStatus, Purpose};

fn funded() -> World {
    let w = World::new();
    w.holder(1_000);
    w
}

/// A purchase of gold at a price that needs the reviewer.
fn dear() -> Purpose {
    Purpose::Buy(0, GOLD * 102 / 100)
}

/// Proposes for the manager and returns the refusal, if it is one.
macro_rules! try_propose {
    ($w:expr, $purpose:expr, $amount:expr) => {
        $w.fund
            .try_propose_payment(&$w.roles.manager, &$purpose, &$amount, &$w.text("test"))
    };
}

/// Near the live price it does not matter who is on the other side, so nobody else signs.
#[test]
fn the_manager_trades_alone_only_near_the_live_price() {
    let w = funded();
    let (highest, lowest) = (GOLD * 101 / 100, GOLD * 99 / 100);
    let status = |number| w.fund.payment(&number).unwrap().status;
    let bought = w.propose(Purpose::Buy(0, highest), 100 * UNIT);
    let sold = w.propose(Purpose::Sell(0, lowest), UNIT / 100);
    for number in [bought, sold] {
        let trade = w.fund.payment(&number).unwrap();
        assert_eq!(trade.status, PaymentStatus::Paid);
        assert_eq!((trade.live_price, trade.finished_at), (GOLD, w.now()));
    }

    // One step further, in either direction, and it waits.
    let before = w.book();
    for purpose in [
        Purpose::Buy(0, highest + 1),
        Purpose::Buy(0, lowest - 1),
        Purpose::Sell(0, highest + 1),
        Purpose::Sell(0, lowest - 1),
    ] {
        let number = w.propose(purpose, UNIT / 100);
        assert_eq!(status(number), PaymentStatus::Proposed);
        assert_eq!(w.fund.payment(&number).unwrap().live_price, GOLD);
    }
    let after = w.book();
    assert_eq!((after.cash, after.units), (before.cash, before.units));
}

/// The two who sign can agree on another price, for a good reason, and the loss counts.
#[test]
fn the_reviewer_can_sign_a_price_further_away() {
    let w = funded();
    let number = w.propose(dear(), 100 * UNIT);
    let trade = w.fund.approve_payment(&w.roles.reviewer, &number);
    let units = mul_div(&w.e, 100 * UNIT, PRICE, GOLD * 102 / 100);
    assert_eq!((trade.received, trade.live_price), (units, GOLD));
    let lost = 100 * UNIT - mul_div(&w.e, units, GOLD, PRICE);
    assert_eq!(w.book().spent, lost);
    assert!(lost > 19 * UNIT / 10);

    // The live price that counts is the one of the moment the money moves.
    let later = w.propose(dear(), 100 * UNIT);
    let now = GOLD * 1_015 / 1_000;
    w.set_prices(now, EURO);
    let trade = w.fund.approve_payment(&w.roles.reviewer, &later);
    assert_eq!(trade.live_price, now);
    // Not even both of them can waste more than the limit.
    let number = w.propose(Purpose::Buy(0, GOLD * 105 / 100), 300 * UNIT);
    refused!(
        w.fund.try_approve_payment(&w.roles.reviewer, &number),
        OverCostCap
    );
}

/// One wrong number from a feed must not be enough to sell the fund's gold for nearly nothing.
#[test]
fn a_live_price_that_jumped_brings_the_reviewer_in() {
    let w = funded();
    w.pay(w.buying(0), 400 * UNIT);
    let units = w.book().units.get_unchecked(0);
    w.set_prices(GOLD / 2, EURO);
    let number = w.propose(w.selling(0), units);
    let waits = w.fund.payment(&number).unwrap();
    assert_eq!(waits.status, PaymentStatus::Proposed);
    assert_eq!(waits.live_price, GOLD / 2);
    assert_eq!(w.book().units.get_unchecked(0), units);
    // Asking again changes nothing: the fund does not get used to it.
    let again = w.propose(w.selling(0), units);
    let status = |number| w.fund.payment(&number).unwrap().status;
    assert_eq!(status(again), PaymentStatus::Proposed);

    // If the reviewer agrees that the market has really moved, the manager is free again.
    w.fund.approve_payment(&w.roles.reviewer, &number);
    let next = w.propose(w.buying(0), UNIT);
    assert_eq!(status(next), PaymentStatus::Paid);
}

/// A feed that was silent on the first day leaves the fund nothing to compare with.
#[test]
fn the_first_price_ever_heard_needs_the_reviewer() {
    let plan = plan();
    let feed = TestFeedClient::new(&plan.e, &plan.terms.feed);
    feed.forget(&symbol_short!("XAU"));
    let w = plan.open();
    w.holder(1_000);
    w.set_prices(GOLD, EURO);
    let number = w.propose(w.buying(0), UNIT);
    let status = |number| w.fund.payment(&number).unwrap().status;
    assert_eq!(status(number), PaymentStatus::Proposed);
    w.fund.approve_payment(&w.roles.reviewer, &number);
    assert_eq!(status(w.propose(w.buying(0), UNIT)), PaymentStatus::Paid);
}

#[test]
fn the_manager_can_never_pay_a_bill_alone() {
    let w = funded();
    let r = &w.roles;
    let number = w.propose(Purpose::Expense(w.payee.clone()), UNIT);
    assert_eq!(w.book().cash, 1_000 * UNIT, "a proposal moves nothing");
    for who in [&r.manager, &r.administrator, &r.officer, &r.agent] {
        refused!(w.fund.try_approve_payment(who, &number), NotReviewer);
    }
    let (why, memo) = (w.text("no"), w.text("mine"));
    for who in [&r.reviewer, &r.administrator, &r.officer, &r.agent] {
        for purpose in [Purpose::Fee, w.buying(0)] {
            refused!(
                w.fund.try_propose_payment(who, &purpose, &UNIT, &memo),
                NotManager
            );
        }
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
    let payment = w.pay(w.buying(0), 350 * UNIT);
    assert_eq!(payment.status, PaymentStatus::Paid);
    // A tenth of an ounce, less the 0.1% that the price is above the live one.
    assert_eq!(payment.received, UNIT / 10 * 1_000 / 1_001);
    let book = w.book();
    assert_eq!(book.cash, 650 * UNIT);
    assert_eq!(book.units.get_unchecked(0), payment.received);
    assert_eq!(w.gold.balance(&w.fund.address), payment.received);

    let back = w.pay(w.selling(0), payment.received);
    assert!(back.received > 349 * UNIT);
    assert_eq!(w.book().units.get_unchecked(0), 0);
    assert_eq!(w.book().cash, 650 * UNIT + back.received);
    w.check_promises();
}

#[test]
fn a_proposal_can_be_declined_or_withdrawn() {
    let w = funded();
    let r = &w.roles;
    let one = w.propose(dear(), 100 * UNIT);
    refused!(
        w.fund.try_decline_payment(&r.reviewer, &one, &w.text("")),
        BadText
    );
    w.fund
        .decline_payment(&r.reviewer, &one, &w.text("Too early"));
    let two = w.propose(dear(), 100 * UNIT);
    w.fund.withdraw_payment(&r.manager, &two);
    let three = w.propose(w.buying(0), 100 * UNIT); // made at once
    for number in [one, two, three] {
        refused!(
            w.fund.try_approve_payment(&r.reviewer, &number),
            PaymentFinished
        );
        refused!(
            w.fund.try_withdraw_payment(&r.manager, &number),
            PaymentFinished
        );
    }
    refused!(w.fund.try_approve_payment(&r.reviewer, &9), PaymentNotFound);
    assert_eq!(w.book().cash, 900 * UNIT);
}

#[test]
fn money_goes_only_where_the_terms_say() {
    let w = funded();
    let friend = w.stranger(0);
    for purpose in [
        Purpose::Expense(friend),
        Purpose::Expense(w.roles.manager.clone()),
        Purpose::Buy(2, GOLD),
        Purpose::Sell(2, GOLD),
    ] {
        refused!(try_propose!(w, purpose, UNIT), PayeeNotListed);
    }
    refused!(try_propose!(w, Purpose::Fee, 0), BadAmount);
    for price in [0, -GOLD] {
        refused!(try_propose!(w, Purpose::Buy(0, price), UNIT), BadAmount);
        refused!(try_propose!(w, Purpose::Sell(0, price), UNIT), BadAmount);
    }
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
    w.pay(w.buying(0), 100 * UNIT);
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
    refused!(try_propose!(w, w.buying(0), 1_001 * UNIT), NotEnoughCash);
    refused!(try_propose!(w, w.selling(1), 1), NotEnoughUnits);
    let big = w.propose(dear(), 1_001 * UNIT);
    refused!(
        w.fund.try_approve_payment(&w.roles.reviewer, &big),
        NotEnoughCash
    );
}

#[test]
fn one_asset_cannot_outgrow_its_limit() {
    let w = funded();
    refused!(try_propose!(w, w.buying(0), 510 * UNIT), OverHoldingLimit);
    w.pay(w.buying(0), 490 * UNIT);
    w.pay(w.buying(1), 490 * UNIT);
    refused!(try_propose!(w, w.buying(0), 15 * UNIT), OverHoldingLimit);
    let more = w.propose(dear(), 15 * UNIT);
    refused!(
        w.fund.try_approve_payment(&w.roles.reviewer, &more),
        OverHoldingLimit
    );
    assert_eq!(w.book().cash, 20 * UNIT, "a refusal undoes the exchange");
    w.check_promises();
}

#[test]
fn investing_needs_a_live_feed() {
    let w = funded();
    let number = w.propose(dear(), 100 * UNIT);
    w.e.ledger().set_timestamp(w.now() + 901); // the desk still quotes the old price
    refused!(try_propose!(w, w.buying(0), 100 * UNIT), FeedSilent);
    refused!(
        w.fund.try_approve_payment(&w.roles.reviewer, &number),
        FeedSilent
    );
}

/// The desk numbers its refusals from one, like the fund. Passed on, they would name the
/// wrong reason: this one would say that only the screening agent may do this.
#[test]
fn a_desk_that_refuses_is_not_mistaken_for_the_fund() {
    let w = funded();
    let cash = w.book().cash;
    // The desk does not sell at the live price itself, or below it.
    for price in [GOLD, GOLD * 995 / 1_000] {
        let answer = try_propose!(w, Purpose::Buy(0, price), 100 * UNIT);
        refused!(answer, ExchangeFailed);
    }
    assert_eq!(w.book().cash, cash);
    assert_eq!(w.book().payments, 0, "nothing is written down");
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

    pub fn exchange(
        e: Env,
        account: Address,
        give: Address,
        _amount: i128,
        take: Address,
        _want: i128,
    ) -> i128 {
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
    let agreed = Purpose::Buy(0, GOLD);

    // It keeps the last unit of what was agreed.
    bad.cheat(&(UNIT / 10 - 1), &(350 * UNIT));
    refused!(try_propose!(w, agreed, 350 * UNIT), UnfairExchange);
    assert_eq!(w.dollar.balance(&w.fund.address), 1_000 * UNIT);
    // It takes more than was signed for.
    bad.cheat(&(UNIT / 10), &(350 * UNIT + 1));
    refused!(try_propose!(w, agreed, 350 * UNIT), ExchangeFailed);

    bad.cheat(&(UNIT / 10 + 5), &(350 * UNIT));
    let number = w.propose(agreed, 350 * UNIT);
    let paid = w.fund.payment(&number).unwrap();
    assert_eq!(paid.received, UNIT / 10 + 5, "measured, not believed");
    w.check_promises();
}

#[test]
fn trading_back_and_forth_cannot_drain_the_fund() {
    // The manager alone, a little off the live price, and then with the reviewer's help.
    for (off, least) in [(10, 20), (100, 1), (250, 0)] {
        let w = funded();
        let start = w.book().net_assets;
        let mut trades = 0;
        loop {
            let units = w.book().units.get_unchecked(0);
            let (purpose, amount) = match units {
                0 => (Purpose::Buy(0, GOLD * (10_000 + off) / 10_000), 450 * UNIT),
                _ => (Purpose::Sell(0, GOLD * (10_000 - off) / 10_000), units),
            };
            let refusal = match try_propose!(w, purpose, amount) {
                Ok(Ok(number)) => {
                    let trade = w.fund.payment(&number).unwrap();
                    if trade.status == PaymentStatus::Paid {
                        trades += 1;
                        continue;
                    }
                    let signed = w.fund.try_approve_payment(&w.roles.reviewer, &number);
                    if signed.is_ok() {
                        trades += 1;
                        continue;
                    }
                    signed.map(|_| 0u32)
                }
                Err(refusal) => Err(refusal),
                other => panic!("{other:?}"),
            };
            match refusal {
                Err(Ok(why)) => assert_eq!(why, crate::Error::OverCostCap),
                other => panic!("{other:?}"),
            }
            break;
        }
        assert!(trades >= least && trades < 100, "{trades} at {off}");
        assert!(w.book().spent <= start / 100);
        let worth = w.price_period().nav;
        assert!(worth >= start - start / 100 - UNIT / 1_000);
        // The next NAV starts a new count.
        assert_eq!(w.book().spent, 0);
    }
}

#[test]
fn the_books_can_be_held_against_the_ledger() {
    let w = funded();
    w.pay(w.buying(0), 350 * UNIT);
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
    w.pay(w.buying(0), 490 * UNIT);
    w.pay(w.buying(1), 490 * UNIT);
    let order = w.fund.redeem(&ada, &(w.share.balance(&ada) / 2));
    for _ in 0..4 {
        w.pass(MONTH);
        w.price_period();
    }
    assert!(w.fund.note(&ada, &order).still_waiting > 0);
    // The manager may sell to pay her, but not buy.
    w.pay(w.selling(0), w.book().units.get_unchecked(0) / 2);
    refused!(try_propose!(w, w.buying(1), 10 * UNIT), RedeemersFirst);
    w.pay(w.selling(0), w.book().units.get_unchecked(0));
    w.pay(w.selling(1), w.book().units.get_unchecked(1));
    w.pass(MONTH);
    w.price_period();
    assert_eq!(w.fund.note(&ada, &order).still_waiting, 0);
    w.pay(w.buying(1), 10 * UNIT);
}
