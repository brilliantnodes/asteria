use soroban_sdk::{
    contract, contractimpl,
    testutils::{Address as _, IssuerFlags},
    token::StellarAssetClient,
    vec, Address, Env,
};

use super::*;

/// Tries to open a fund after changing the plan. Any refusal undoes the opening.
fn opens(change: impl FnOnce(&mut Plan)) -> bool {
    let mut plan = plan();
    change(&mut plan);
    let attempt = std::panic::AssertUnwindSafe(|| plan.open());
    std::panic::catch_unwind(attempt).is_ok()
}

#[test]
fn a_sound_plan_opens() {
    assert!(opens(|_| {}));
    let w = World::new();
    let sheet = w.fund.factsheet();
    assert_eq!(sheet.book.open_period, 1);
    assert_eq!(sheet.to_price, 0);
    assert_eq!(sheet.share_price, 10 * UNIT);
    assert_eq!(sheet.closes_at, w.now() + PERIOD);
    assert_eq!(w.fund.terms(), w.terms);
    assert_eq!(w.fund.trail(&w.fund.address, &1).len(), 1);
}

#[test]
fn one_person_cannot_hold_two_roles() {
    assert!(!opens(|p| p.roles.reviewer = p.roles.manager.clone()));
    assert!(!opens(|p| p.roles.agent = p.roles.officer.clone()));
    assert!(!opens(|p| p.roles.manager = p.terms.desk.clone()));
    assert!(!opens(|p| p.roles.manager = p.address.clone()));
    // Whoever is paid by the fund does not sign for it.
    assert!(!opens(|p| p
        .terms
        .payees
        .push_back(p.roles.manager.clone())));
    assert!(!opens(|p| p.terms.fee_payee = p.roles.reviewer.clone()));
}

#[test]
fn a_share_asset_that_anyone_could_hold_is_refused() {
    let share_with = |flag: Option<IssuerFlags>| {
        opens(move |p| {
            let asset =
                p.e.register_stellar_asset_contract_v2(Address::generate(&p.e));
            if let Some(flag) = flag {
                asset.issuer().set_flag(flag);
            }
            p.terms.share = asset.address();
        })
    };
    assert!(!share_with(None));
    assert!(!share_with(Some(IssuerFlags::RequiredFlag)), "no freeze");
    assert!(!share_with(Some(IssuerFlags::RevocableFlag)), "no lock");
}

/// Says that it is locked and that the fund is in charge, and keeps its own rules.
#[contract]
struct FakeShare;

#[contractimpl]
impl FakeShare {
    pub fn set_admin(e: Env, admin: Address) {
        e.storage().instance().set(&0, &admin);
    }

    pub fn admin(e: Env) -> Address {
        e.storage().instance().get(&0).unwrap()
    }

    pub fn set_authorized(e: Env, wallet: Address, authorized: bool) {
        e.storage().instance().set(&wallet, &authorized);
    }

    pub fn authorized(e: Env, wallet: Address) -> bool {
        e.storage().instance().get(&wallet).unwrap_or(false)
    }
}

#[test]
#[should_panic(expected = "Error(Contract, #102)")]
fn a_share_with_code_of_its_own_is_refused() {
    let mut plan = plan();
    plan.terms.share = plan.e.register(FakeShare, ());
    plan.open();
}

#[test]
#[should_panic(expected = "Error(Contract, #103)")]
fn the_fund_must_be_in_charge_of_its_shares() {
    let Plan {
        e, terms, roles, ..
    } = plan();
    e.register(Fund, (terms, roles)); // nobody handed the asset over
}

#[test]
fn unsound_terms_are_refused() {
    assert!(!opens(|p| p.terms.name = text(&p.e, "")));
    assert!(!opens(|p| p.terms.first_price = 0));
    assert!(!opens(|p| p.terms.min_subscription = 0));
    assert!(!opens(|p| p.terms.period = 0));
    assert!(!opens(|p| p.terms.period = u64::MAX));
    assert!(!opens(|p| p.terms.min_period = p.terms.period + 1));
    assert!(!opens(|p| p.terms.stall = u64::MAX));
    assert!(!opens(|p| p.terms.key_notice = 0));
    assert!(!opens(|p| p.terms.gate_bps = 0));
    assert!(!opens(|p| p.terms.gate_bps = 10_001));
    assert!(!opens(|p| p.terms.tolerance_bps = 10_000));
    assert!(!opens(|p| p.terms.silent_move_bps = 10_000));
    assert!(!opens(|p| p.terms.price_max_still = 0));
    assert!(!opens(|p| p.terms.exit_after = 0));
    assert!(!opens(|p| p.terms.exit_after = u64::MAX));
    // Money paid to the fund itself would drop out of its books.
    assert!(!opens(|p| p.terms.fee_payee = p.address.clone()));
    assert!(!opens(|p| p.terms.payees = vec![&p.e, p.address.clone()]));
    assert!(!opens(|p| {
        let mut asset = p.terms.assets.get_unchecked(0);
        let (feed, symbol) = (p.terms.feed.clone(), asset.symbol.clone());
        let source = crate::Source { feed, symbol };
        asset.others = vec![&p.e, source.clone(), source.clone(), source];
        p.terms.assets.set(0, asset);
    }));
    assert!(!opens(|p| p.terms.required_lists = vec![&p.e]));
    assert!(!opens(|p| p.terms.assets = vec![&p.e]));
    assert!(!opens(|p| {
        let mut asset = p.terms.assets.get_unchecked(0);
        asset.token = p.terms.currency.clone();
        p.terms.assets.set(0, asset);
    }));
}

#[test]
fn nobody_else_can_create_or_unlock_shares() {
    let w = World::new();
    let share = StellarAssetClient::new(&w.e, &w.terms.share);
    let thief = w.stranger(0);
    w.e.set_auths(&[]);
    assert!(share.try_mint(&thief, &1).is_err());
    assert!(share.try_set_authorized(&thief, &true).is_err());
    assert!(share.try_set_admin(&thief).is_err());
}
