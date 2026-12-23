use soroban_sdk::{symbol_short, token::StellarAssetClient, vec, xdr::ToXdr, Bytes, Symbol};

use super::*;
use crate::{refused, Standing, Step};

#[test]
fn ask_screen_decide() {
    let w = World::new();
    let ada = w.stranger(100);
    w.fund.ask_screening(&ada, &w.text("Ada Example"));
    let lists = w.post_lists();
    w.fund.recommend(&w.roles.agent, &ada, &w.print(9), &lists);

    let file = w.fund.wallet(&ada).unwrap();
    assert_eq!(
        file.standing,
        Standing::Unknown,
        "the agent decides nothing"
    );
    assert_eq!(file.lists, lists);

    let until = w.now() + 30 * DAY;
    w.fund.decide(&w.roles.officer, &ada, &true, &until);
    let file = w.fund.wallet(&ada).unwrap();
    assert_eq!(file.standing, Standing::Approved);
    assert_eq!(file.valid_until, until);
    assert!(StellarAssetClient::new(&w.e, &w.terms.share).authorized(&ada));
}

#[test]
fn only_the_officer_decides() {
    let w = World::new();
    let ada = w.stranger(100);
    w.fund.ask_screening(&ada, &w.text("Ada Example"));
    let lists = w.post_lists();
    w.fund.recommend(&w.roles.agent, &ada, &w.print(9), &lists);
    let until = w.now() + DAY;
    let r = &w.roles;
    for who in [&r.agent, &r.manager, &r.administrator, &r.reviewer, &ada] {
        refused!(w.fund.try_decide(who, &ada, &true, &until), NotOfficer);
        let why = w.text("because");
        refused!(
            w.fund.try_decide_unscreened(who, &ada, &true, &until, &why),
            NotOfficer
        );
        refused!(w.fund.try_freeze(who, &ada, &why), NotOfficer);
        refused!(w.fund.try_unfreeze(who, &ada), NotOfficer);
    }
}

#[test]
fn a_role_needs_its_own_signature() {
    let w = World::new();
    let ada = w.stranger(100);
    w.fund.ask_screening(&ada, &w.text("Ada Example"));
    w.e.set_auths(&[]);
    // Naming the officer without the officer's signature gets nowhere.
    let attempt = w
        .fund
        .try_decide(&w.roles.officer, &ada, &true, &(w.now() + 1));
    assert!(attempt.is_err());
    assert!(w.fund.try_close_period(&w.roles.administrator).is_err());
    assert!(w.fund.try_approve_nav(&w.roles.reviewer).is_err());
    assert!(w.fund.try_subscribe(&ada, &UNIT).is_err());
}

#[test]
fn one_signature_covers_each_investor_step() {
    let w = World::new();
    let ada = w.stranger(100);
    w.fund.ask_screening(&ada, &w.text("Ada Example"));
    let signed = w.e.auths();
    assert_eq!(signed.len(), 1);
    assert_eq!(signed[0].0, ada);
    let ben = w.investor(100);
    w.fund.subscribe(&ben, &(50 * UNIT));
    let signed = w.e.auths();
    assert_eq!(signed.len(), 1);
    assert_eq!(signed[0].0, ben);
}

#[test]
fn the_officer_waits_for_the_agent_or_gives_a_reason() {
    let w = World::new();
    let ada = w.stranger(100);
    let officer = &w.roles.officer;
    let until = w.now() + DAY;
    refused!(
        w.fund.try_decide(officer, &ada, &true, &until),
        NothingAsked
    );
    w.fund.ask_screening(&ada, &w.text("Ada Example"));
    refused!(w.fund.try_decide(officer, &ada, &true, &until), NotScreened);
    refused!(
        w.fund
            .try_decide_unscreened(officer, &ada, &true, &until, &w.text("")),
        ReasonMissing
    );
    let why = w.text("Agent offline, checked by hand");
    w.fund.decide_unscreened(officer, &ada, &true, &until, &why);
    let last = w.fund.trail(officer, &1).get_unchecked(0);
    assert_eq!(last.note, Some(why));
    assert_eq!(last.wallet, Some(ada));
}

#[test]
fn screening_needs_the_current_lists() {
    let w = World::new();
    let ada = w.stranger(100);
    let agent = &w.roles.agent;
    w.fund.ask_screening(&ada, &w.text("Ada Example"));
    let file = w.print(9);
    let none = vec![&w.e];
    refused!(
        w.fund.try_recommend(agent, &ada, &file, &none),
        ListsNotCurrent
    );
    let old = w.post_lists();
    let newer = w
        .fund
        .post_list(agent, &symbol_short!("UN"), &1_001, &w.print(3));
    refused!(
        w.fund.try_recommend(agent, &ada, &file, &old),
        ListsNotCurrent
    );
    let current = vec![&w.e, old.get_unchecked(0), newer];
    w.fund.recommend(agent, &ada, &file, &current);
}

#[test]
fn only_the_agent_records_screenings() {
    let w = World::new();
    let ada = w.stranger(100);
    w.fund.ask_screening(&ada, &w.text("Ada Example"));
    let lists = w.post_lists();
    let (file, name) = (w.print(9), symbol_short!("UN"));
    for who in [&w.roles.officer, &w.roles.manager, &ada] {
        refused!(w.fund.try_recommend(who, &ada, &file, &lists), NotAgent);
        refused!(w.fund.try_post_list(who, &name, &1, &file), NotAgent);
    }
    let nobody = w.stranger(0);
    refused!(
        w.fund.try_recommend(&w.roles.agent, &nobody, &file, &lists),
        NothingAsked
    );
}

#[test]
fn an_unapproved_wallet_cannot_invest() {
    let w = World::new();
    let ada = w.stranger(100);
    let sum = 20 * UNIT;
    refused!(w.fund.try_subscribe(&ada, &sum), WalletNotApproved);
    w.fund.ask_screening(&ada, &w.text("Ada Example"));
    refused!(w.fund.try_subscribe(&ada, &sum), WalletNotApproved);
    let (officer, why) = (&w.roles.officer, w.text("No"));
    w.fund.decide_unscreened(officer, &ada, &false, &0, &why);
    assert_eq!(w.fund.wallet(&ada).unwrap().standing, Standing::Refused);
    refused!(w.fund.try_subscribe(&ada, &sum), WalletNotApproved);
}

#[test]
fn stellar_itself_blocks_a_transfer_to_an_unapproved_wallet() {
    let w = World::new();
    let ada = w.holder(100);
    let mallory = w.stranger(0);
    assert!(w.share.try_transfer(&ada, &mallory, &UNIT).is_err());
    // Between approved wallets the same transfer goes through.
    let ben = w.investor(0);
    w.share.transfer(&ada, &ben, &UNIT);
    assert_eq!(w.share.balance(&ben), UNIT);
}

#[test]
fn role_holders_cannot_invest() {
    let w = World::new();
    let r = &w.roles;
    let name = w.text("Insider");
    let (desk, fund) = (&w.terms.desk, &w.fund.address);
    for who in [
        &r.manager,
        &r.administrator,
        &r.reviewer,
        &r.officer,
        &r.agent,
        desk,
        fund,
    ] {
        refused!(w.fund.try_ask_screening(who, &name), RoleHolderCannotInvest);
    }
}

#[test]
fn an_approval_has_an_end() {
    let w = World::new();
    let ada = w.stranger(100);
    w.fund.ask_screening(&ada, &w.text("Ada Example"));
    let (officer, why) = (&w.roles.officer, w.text("By hand"));
    for until in [w.now(), w.now() + 366 * DAY] {
        refused!(
            w.fund
                .try_decide_unscreened(officer, &ada, &true, &until, &why),
            BadExpiry
        );
    }
    let until = w.now() + 40 * DAY;
    w.fund.decide_unscreened(officer, &ada, &true, &until, &why);
    let order = w.fund.subscribe(&ada, &(20 * UNIT));
    w.price_period();
    w.pass(41 * DAY);
    refused!(w.fund.try_subscribe(&ada, &(20 * UNIT)), ApprovalExpired);
    // She can still collect, leave, and ask again.
    w.fund.collect(&ada, &order);
    w.fund.redeem(&ada, &UNIT);
    w.fund.ask_screening(&ada, &w.text("Ada Example"));
    assert_eq!(w.fund.wallet(&ada).unwrap().standing, Standing::Approved);
}

#[test]
fn a_frozen_wallet_can_do_nothing_until_unfrozen() {
    let w = World::new();
    let ada = w.holder(100);
    let ben = w.investor(0);
    let order = w.fund.redeem(&ada, &UNIT);
    w.price_period();
    let officer = &w.roles.officer;
    refused!(w.fund.try_freeze(officer, &ada, &w.text("")), ReasonMissing);
    w.fund.freeze(officer, &ada, &w.text("New list entry"));

    let name = w.text("Ada Example");
    refused!(w.fund.try_collect(&ada, &order), WalletFrozen);
    refused!(w.fund.try_subscribe(&ada, &(20 * UNIT)), WalletFrozen);
    refused!(w.fund.try_redeem(&ada, &UNIT), WalletFrozen);
    refused!(w.fund.try_ask_screening(&ada, &name), WalletFrozen);
    assert!(w.share.try_transfer(&ada, &ben, &UNIT).is_err());

    w.fund.unfreeze(officer, &ada);
    w.fund.collect(&ada, &order);
    w.share.transfer(&ada, &ben, &UNIT);
    refused!(w.fund.try_unfreeze(officer, &ada), WalletNotApproved);
}

#[test]
fn the_history_names_who_did_what() {
    let w = World::new();
    let ada = w.investor(100);
    let did = |who| w.fund.trail(who, &1);
    let named = |s: &str| Symbol::new(&w.e, s);
    assert_eq!(did(&ada).get_unchecked(0).what, named("screening_asked"));
    let agent = did(&w.roles.agent);
    assert_eq!(agent.get_unchecked(0).what, named("list_posted"));
    assert_eq!(agent.get_unchecked(2).what, named("screened"));
    let decided = did(&w.roles.officer).get_unchecked(0);
    assert_eq!(decided.what, named("wallet_approved"));
    assert_eq!(decided.wallet, Some(ada));
    assert_eq!(w.fund.trail(&w.roles.agent, &4).len(), 0);
    assert_eq!(w.fund.trail(&w.roles.manager, &1).len(), 0);
}

#[test]
fn the_seal_proves_that_the_history_is_complete() {
    let w = World::new();
    let ada = w.holder(100);
    w.fund.redeem(&ada, &UNIT);

    // Collect everybody's steps, put them in order, and work the seal out again.
    let r = &w.roles;
    let everyone = [
        &w.fund.address,
        &r.administrator,
        &r.reviewer,
        &r.officer,
        &r.agent,
        &ada,
    ];
    let mut steps: std::vec::Vec<_> = everyone
        .iter()
        .flat_map(|who| w.fund.trail(who, &1).iter().collect::<std::vec::Vec<_>>())
        .collect();
    steps.sort_by_key(|step| step.place);
    let seal = |steps: &[Step]| {
        steps.iter().fold([0u8; 32], |seal, step| {
            let mut bytes = Bytes::from_array(&w.e, &seal);
            bytes.append(&step.clone().to_xdr(&w.e));
            w.e.crypto().sha256(&bytes).to_array()
        })
    };
    let book = w.book();
    assert_eq!(steps.len() as u32, book.steps);
    assert_eq!(seal(&steps), book.seal.to_array());

    steps[3].note = Some(w.text("changed"));
    assert_ne!(seal(&steps), book.seal.to_array());
}
