use soroban_sdk::{
    contract, contractimpl, symbol_short, token::StellarAssetClient, vec, xdr::ToXdr, Bytes, Symbol,
};

use super::*;
use crate::{refused, Standing, Step};

#[test]
fn ask_screen_decide() {
    let w = World::new();
    let ada = w.stranger(100);
    w.fund.ask_screening(&ada, &w.seal("Ada Example"));
    let lists = w.post_lists();
    w.fund
        .recommend(&w.roles.agent, &ada, &1, &w.print(9), &lists);

    let file = w.fund.wallet(&ada).unwrap();
    assert_eq!(
        file.standing,
        Standing::Unknown,
        "the agent decides nothing"
    );
    assert_eq!(file.lists, lists);

    let until = w.now() + 30 * DAY;
    w.fund
        .decide(&w.roles.officer, &ada, &1, &w.print(9), &true, &until);
    let file = w.fund.wallet(&ada).unwrap();
    assert_eq!(file.standing, Standing::Approved);
    assert_eq!(file.valid_until, until);
    assert!(StellarAssetClient::new(&w.e, &w.terms.share).authorized(&ada));
}

#[test]
fn only_the_officer_decides() {
    let w = World::new();
    let ada = w.stranger(100);
    w.fund.ask_screening(&ada, &w.seal("Ada Example"));
    let lists = w.post_lists();
    w.fund
        .recommend(&w.roles.agent, &ada, &1, &w.print(9), &lists);
    let until = w.now() + DAY;
    let r = &w.roles;
    for who in [&r.agent, &r.manager, &r.administrator, &r.reviewer, &ada] {
        refused!(
            w.fund.try_decide(who, &ada, &1, &w.print(9), &true, &until),
            NotOfficer
        );
        let why = w.text("because");
        refused!(
            w.fund
                .try_decide_unscreened(who, &ada, &1, &true, &until, &why),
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
    w.fund.ask_screening(&ada, &w.seal("Ada Example"));
    w.e.set_auths(&[]);
    // Naming the officer without the officer's signature gets nowhere.
    let attempt = w.fund.try_decide(
        &w.roles.officer,
        &ada,
        &1,
        &w.print(9),
        &true,
        &(w.now() + 1),
    );
    assert!(attempt.is_err());
    assert!(w.fund.try_close_period(&w.roles.administrator).is_err());
    assert!(w
        .fund
        .try_approve_nav(&w.roles.reviewer, &w.waiting_nav())
        .is_err());
    assert!(w.fund.try_subscribe(&ada, &UNIT).is_err());
}

#[test]
fn one_signature_covers_each_investor_step() {
    let w = World::new();
    let ada = w.stranger(100);
    w.fund.ask_screening(&ada, &w.seal("Ada Example"));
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
        w.fund
            .try_decide(officer, &ada, &1, &w.print(9), &true, &until),
        NothingAsked
    );
    w.fund.ask_screening(&ada, &w.seal("Ada Example"));
    refused!(
        w.fund
            .try_decide(officer, &ada, &1, &w.print(9), &true, &until),
        NotScreened
    );
    refused!(
        w.fund
            .try_decide_unscreened(officer, &ada, &1, &true, &until, &w.text("")),
        BadText
    );
    let why = w.text("Agent offline, checked by hand");
    w.fund
        .decide_unscreened(officer, &ada, &1, &true, &until, &why);
    let last = w.fund.trail(officer, &1).get_unchecked(0);
    assert_eq!(last.note, Some(why));
    assert_eq!(last.wallet, Some(ada));
}

#[test]
fn screening_needs_the_current_lists() {
    let w = World::new();
    let ada = w.stranger(100);
    let agent = &w.roles.agent;
    w.fund.ask_screening(&ada, &w.seal("Ada Example"));
    let file = w.print(9);
    let none = vec![&w.e];
    refused!(
        w.fund.try_recommend(agent, &ada, &1, &file, &none),
        ListsNotCurrent
    );
    let old = w.post_lists();
    let newer = w.fund.post_list(
        agent,
        &symbol_short!("UN"),
        &1_001,
        &w.print(3),
        &w.print(3),
    );
    refused!(
        w.fund.try_recommend(agent, &ada, &1, &file, &old),
        ListsNotCurrent
    );
    let current = vec![&w.e, old.get_unchecked(0), newer];
    w.fund.recommend(agent, &ada, &1, &file, &current);
}

#[test]
fn only_the_agent_records_screenings() {
    let w = World::new();
    let ada = w.stranger(100);
    w.fund.ask_screening(&ada, &w.seal("Ada Example"));
    let lists = w.post_lists();
    let (file, name) = (w.print(9), symbol_short!("UN"));
    for who in [&w.roles.officer, &w.roles.manager, &ada] {
        refused!(w.fund.try_recommend(who, &ada, &1, &file, &lists), NotAgent);
        refused!(w.fund.try_post_list(who, &name, &1, &file, &file), NotAgent);
    }
    let nobody = w.stranger(0);
    refused!(
        w.fund
            .try_recommend(&w.roles.agent, &nobody, &1, &file, &lists),
        NothingAsked
    );
}

#[test]
fn an_unapproved_wallet_cannot_invest() {
    let w = World::new();
    let ada = w.stranger(100);
    let sum = 20 * UNIT;
    refused!(w.fund.try_subscribe(&ada, &sum), WalletNotApproved);
    w.fund.ask_screening(&ada, &w.seal("Ada Example"));
    refused!(w.fund.try_subscribe(&ada, &sum), WalletNotApproved);
    let (officer, why) = (&w.roles.officer, w.text("No"));
    w.fund
        .decide_unscreened(officer, &ada, &1, &false, &0, &why);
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
    let name = w.seal("Insider");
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
    w.fund.ask_screening(&ada, &w.seal("Ada Example"));
    let (officer, why) = (&w.roles.officer, w.text("By hand"));
    for until in [w.now(), w.now() + 366 * DAY] {
        refused!(
            w.fund
                .try_decide_unscreened(officer, &ada, &1, &true, &until, &why),
            BadExpiry
        );
    }
    let until = w.now() + 40 * DAY;
    w.fund
        .decide_unscreened(officer, &ada, &1, &true, &until, &why);
    let order = w.fund.subscribe(&ada, &(20 * UNIT));
    w.pass(MONTH);
    w.price_period();
    w.pass(11 * DAY);
    refused!(w.fund.try_subscribe(&ada, &(20 * UNIT)), ApprovalExpired);
    // She can still collect, leave, and ask again.
    w.fund.collect(&ada, &order);
    w.fund.redeem(&ada, &UNIT);
    w.fund.ask_screening(&ada, &w.seal("Ada Example"));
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
    refused!(w.fund.try_freeze(officer, &ada, &w.text("")), BadText);
    w.fund.freeze(officer, &ada, &w.text("New list entry"));

    let name = w.seal("Ada Example");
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

#[test]
fn nobody_can_change_their_name_after_being_screened() {
    let w = World::new();
    let ada = w.stranger(100);
    let (agent, officer) = (&w.roles.agent, &w.roles.officer);
    let until = w.now() + DAY;
    let first = w.fund.ask_screening(&ada, &w.seal("Ada Example"));
    let lists = w.post_lists();
    w.fund.recommend(agent, &ada, &first, &w.print(9), &lists);

    // She asks again under another name just before the officer signs.
    let second = w.fund.ask_screening(&ada, &w.seal("Listed Example"));
    assert_eq!((first, second), (1, 2));
    refused!(
        w.fund
            .try_decide(officer, &ada, &first, &w.print(9), &true, &until),
        RequestChanged
    );
    refused!(
        w.fund
            .try_recommend(agent, &ada, &first, &w.print(9), &lists),
        RequestChanged
    );
    refused!(
        w.fund
            .try_decide(officer, &ada, &second, &w.print(9), &true, &until),
        NotScreened
    );
}

#[test]
fn an_approved_name_stays_until_the_officer_decides_on_a_new_one() {
    let w = World::new();
    let ada = w.investor(100);
    let request = w.fund.ask_screening(&ada, &w.seal("Ada Married"));
    let file = w.fund.wallet(&ada).unwrap();
    assert_eq!(file.name, Some(w.seal("Ada Example")));
    assert_eq!(file.asked_name, w.seal("Ada Married"));
    let (officer, why) = (&w.roles.officer, w.text("Saw the certificate"));
    let until = w.now() + DAY;
    w.fund
        .decide_unscreened(officer, &ada, &request, &true, &until, &why);
    assert_eq!(
        w.fund.wallet(&ada).unwrap().name,
        Some(w.seal("Ada Married"))
    );
}

#[test]
fn a_newer_list_means_a_new_screening() {
    let w = World::new();
    let ada = w.stranger(100);
    let (agent, officer) = (&w.roles.agent, &w.roles.officer);
    let until = w.now() + DAY;
    let request = w.fund.ask_screening(&ada, &w.seal("Ada Example"));
    let old = w.post_lists();
    w.fund.recommend(agent, &ada, &request, &w.print(9), &old);
    let new = w.post_lists();
    refused!(
        w.fund
            .try_decide(officer, &ada, &request, &w.print(9), &true, &until),
        ListsNotCurrent
    );
    w.fund.recommend(agent, &ada, &request, &w.print(9), &new);
    w.fund
        .decide(officer, &ada, &request, &w.print(9), &true, &until);
}

#[test]
fn a_screening_names_only_lists_that_were_posted() {
    let w = World::new();
    let ada = w.stranger(100);
    let request = w.fund.ask_screening(&ada, &w.seal("Ada Example"));
    for made_up in [0, 3] {
        let mut lists = w.post_lists();
        lists.push_back(w.book().lists * made_up);
        refused!(
            w.fund
                .try_recommend(&w.roles.agent, &ada, &request, &w.print(9), &lists),
            ListsNotCurrent
        );
    }
}

#[test]
fn texts_have_a_limit() {
    let w = World::new();
    let long = std::string::String::from("x").repeat(201);
    let manager = &w.roles.manager;
    let fee = crate::Purpose::Fee;
    refused!(
        w.fund
            .try_propose_payment(manager, &fee, &UNIT, &w.text(&long)),
        BadText
    );
}

#[test]
fn the_officer_signs_one_report_only() {
    let w = World::new();
    let (ada, r) = (w.stranger(100), &w.roles);
    let request = w.fund.ask_screening(&ada, &w.seal("Ada Example"));
    let lists = w.post_lists();
    w.fund
        .recommend(&r.agent, &ada, &request, &w.print(9), &lists);
    // The agent files another report just before the officer signs the first.
    w.fund
        .recommend(&r.agent, &ada, &request, &w.print(8), &lists);
    let until = w.now() + DAY;
    let decide = |print| {
        w.fund
            .try_decide(&r.officer, &ada, &request, &w.print(print), &true, &until)
    };
    refused!(decide(9), RequestChanged);
    assert!(decide(8).is_ok());
}

#[test]
fn a_new_request_starts_without_the_old_report() {
    let w = World::new();
    let ada = w.investor(100);
    assert!(w.fund.wallet(&ada).unwrap().evidence.is_some());
    w.fund.ask_screening(&ada, &w.seal("Ada Byron"));
    let file = w.fund.wallet(&ada).unwrap();
    assert_eq!(file.evidence, None);
    assert_eq!(file.lists.len(), 0);
}

#[test]
fn an_ended_approval_leaves_only_the_way_out() {
    let w = World::new();
    let ada = w.holder(100);
    let ben = w.holder(100);
    let (officer, half) = (&w.roles.officer, w.share.balance(&ada) / 2);
    for who in [&ada, &ben, &w.roles.manager, &w.roles.agent] {
        refused!(w.fund.try_end_approval(who, &ada), NotOfficer);
    }
    w.fund.end_approval(officer, &ada);
    refused!(w.fund.try_end_approval(officer, &ada), ApprovalExpired);
    refused!(w.fund.try_subscribe(&ada, &(20 * UNIT)), ApprovalExpired);
    // Stellar itself refuses to move shares to her or from her.
    assert!(w.share.try_transfer(&ben, &ada, &UNIT).is_err());
    assert!(w.share.try_transfer(&ada, &ben, &UNIT).is_err());

    // She can still hand her shares in, take them back, and be paid.
    let first = w.fund.redeem(&ada, &half);
    w.fund.cancel(&ada, &first);
    assert_eq!(w.share.balance(&ada), 2 * half);
    let order = w.fund.redeem(&ada, &half);
    w.price_period();
    assert!(w.fund.collect(&ada, &order) > 0);
    assert!(w.share.try_transfer(&ben, &ada, &UNIT).is_err());

    // A new screening opens the wallet again.
    let request = w.fund.ask_screening(&ada, &w.seal("Ada Example"));
    let (until, why) = (w.now() + DAY, w.text("Seen in person"));
    w.fund
        .decide_unscreened(officer, &ada, &request, &true, &until, &why);
    w.share.transfer(&ben, &ada, &UNIT);
}

#[test]
fn anyone_may_lock_a_wallet_whose_time_is_up() {
    let w = World::new();
    let ada = w.holder(100);
    let ben = w.investor(100);
    w.pass(365 * DAY - 1);
    refused!(w.fund.try_end_approval(&ben, &ada), NotOfficer);
    w.pass(1);
    w.fund.end_approval(&ben, &ada);
    refused!(w.fund.try_end_approval(&ben, &ada), ApprovalExpired);
    let last = w.fund.trail(&w.fund.address, &1).last().unwrap();
    assert_eq!(last.what, Symbol::new(&w.e, "approval_ended"));
}

#[test]
fn shares_bought_in_time_arrive_after_the_end() {
    let w = World::new();
    let ada = w.investor(100);
    let order = w.fund.subscribe(&ada, &(100 * UNIT));
    w.fund.end_approval(&w.roles.officer, &ada);
    w.price_period();
    let shares = w.fund.collect(&ada, &order);
    assert_eq!(w.share.balance(&ada), shares);
    assert!(w.share.try_transfer(&ada, &w.fund.address, &1).is_err());
}

/// Stands in for the contract that checks proofs: a proof holds if it begins with the first
/// byte of the root.
#[contract]
struct TestCheck;

#[contractimpl]
impl TestCheck {
    pub fn check(
        _e: Env,
        _seal: BytesN<32>,
        root: BytesN<32>,
        _wallet: Address,
        proof: BytesN<384>,
    ) -> bool {
        let first = proof.get_unchecked(0);
        assert!(first != 0, "not a point of the curve");
        first == root.get_unchecked(0)
    }
}

/// A fund that asks for proofs, and an investor the agent has screened.
fn with_proofs() -> (World, Address, u32, Vec<u32>) {
    let mut plan = plan();
    plan.terms.name_check = Some(plan.e.register(TestCheck, ()));
    let w = plan.open();
    let ada = w.stranger(100);
    let request = w.fund.ask_screening(&ada, &w.seal("Ada Example"));
    let lists = w.post_lists();
    w.fund
        .recommend(&w.roles.agent, &ada, &request, &w.print(9), &lists);
    (w, ada, request, lists)
}

/// Proofs for some lists, by their number and the first byte of the proof.
fn proofs<const N: usize>(w: &World, each: [(u32, u8); N]) -> Map<u32, BytesN<384>> {
    let mut proofs = Map::new(&w.e);
    for (list, first) in each {
        proofs.set(list, BytesN::from_array(&w.e, &[first; 384]));
    }
    proofs
}

#[test]
fn an_approval_needs_a_proof_for_every_list() {
    let (w, ada, request, lists) = with_proofs();
    let officer = &w.roles.officer;
    let until = w.now() + DAY;
    let decide = |approve| {
        w.fund
            .try_decide(officer, &ada, &request, &w.print(9), &approve, &until)
    };
    refused!(decide(true), NameNotProved);
    let (ofac, un) = (lists.get_unchecked(0), lists.get_unchecked(1));
    w.fund.prove_name(&ada, &proofs(&w, [(ofac, 1)]));
    refused!(decide(true), NameNotProved);
    // Nobody signs for a proof.
    w.e.set_auths(&[]);
    w.fund.prove_name(&ada, &proofs(&w, [(un, 2)]));
    assert_eq!(w.fund.wallet(&ada).unwrap().cleared, lists);
    w.e.mock_all_auths();
    assert!(decide(true).is_ok());
    assert_eq!(w.fund.wallet(&ada).unwrap().standing, Standing::Approved);
}

#[test]
fn a_wrong_proof_is_refused() {
    let (w, ada, _, lists) = with_proofs();
    let (ofac, un) = (lists.get_unchecked(0), lists.get_unchecked(1));
    let prove = |proofs| w.fund.try_prove_name(&ada, &proofs);
    refused!(prove(proofs(&w, [(ofac, 7)])), ProofDoesNotHold);
    refused!(prove(proofs(&w, [(ofac, 0)])), ProofDoesNotHold);
    refused!(prove(proofs(&w, [])), ProofDoesNotHold);
    refused!(prove(proofs(&w, [(ofac, 1), (un, 1)])), ProofDoesNotHold);
    refused!(prove(proofs(&w, [(99, 1)])), ListsNotCurrent);
    assert_eq!(w.fund.wallet(&ada).unwrap().cleared.len(), 0);
    let nobody = w.stranger(1);
    refused!(
        w.fund.try_prove_name(&nobody, &proofs(&w, [(ofac, 1)])),
        NothingAsked
    );
}

#[test]
fn proofs_are_about_one_name_and_one_version_of_a_list() {
    let (w, ada, _, lists) = with_proofs();
    let (ofac, un) = (lists.get_unchecked(0), lists.get_unchecked(1));
    w.fund.prove_name(&ada, &proofs(&w, [(ofac, 1), (un, 2)]));
    // A newer list needs a new screening and a new proof, but no new request.
    let new = w.post_lists();
    let (officer, agent) = (&w.roles.officer, &w.roles.agent);
    w.fund.recommend(agent, &ada, &1, &w.print(9), &new);
    let until = w.now() + DAY;
    let approve = |request| {
        w.fund
            .try_decide(officer, &ada, &request, &w.print(9), &true, &until)
    };
    refused!(approve(1), NameNotProved);
    let renewed = [(new.get_unchecked(0), 1), (new.get_unchecked(1), 2)];
    w.fund.prove_name(&ada, &proofs(&w, renewed));
    assert_eq!(w.fund.wallet(&ada).unwrap().cleared, new, "old ones go");
    // Old proofs of old lists are refused, and the same proof twice changes nothing.
    refused!(
        w.fund.try_prove_name(&ada, &proofs(&w, [(ofac, 1)])),
        ListsNotCurrent
    );
    let steps = w.book().steps;
    w.fund.prove_name(&ada, &proofs(&w, renewed));
    assert_eq!(w.book().steps, steps);
    // Another name starts again without proofs.
    let second = w.fund.ask_screening(&ada, &w.seal("Ada Byron"));
    assert_eq!(w.fund.wallet(&ada).unwrap().cleared.len(), 0);
    w.fund.recommend(agent, &ada, &second, &w.print(9), &new);
    refused!(approve(second), NameNotProved);
}

#[test]
fn refusing_needs_no_proof_and_neither_does_a_public_reason() {
    let (w, ada, request, _) = with_proofs();
    let (officer, until) = (&w.roles.officer, w.now() + DAY);
    w.fund
        .decide(officer, &ada, &request, &w.print(9), &false, &0);
    assert_eq!(w.fund.wallet(&ada).unwrap().standing, Standing::Refused);
    // An honest investor with the same name as somebody on a list.
    let request = w.fund.ask_screening(&ada, &w.seal("Ada Example"));
    let why = w.text("Same name, another person: passport seen");
    w.fund
        .decide_unscreened(officer, &ada, &request, &true, &until, &why);
    assert_eq!(w.fund.wallet(&ada).unwrap().standing, Standing::Approved);
}
