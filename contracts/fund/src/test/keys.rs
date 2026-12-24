use super::*;
use crate::{refused, Purpose, Role};

#[test]
fn two_others_replace_a_lost_key_after_the_notice() {
    let w = World::new();
    let r = &w.roles;
    let new = Address::generate(&w.e);
    w.fund.propose_key(&r.manager, &Role::Reviewer, &new);
    refused!(w.fund.try_complete_key(&Role::Reviewer), NoticeNotOver);
    refused!(
        w.fund.try_approve_key(&r.manager, &Role::Reviewer, &new),
        KeyChangeWaiting
    );
    w.fund.approve_key(&r.officer, &Role::Reviewer, &new);
    refused!(
        w.fund
            .try_approve_key(&r.administrator, &Role::Reviewer, &new),
        KeyChangeWaiting
    );
    w.pass(30 * DAY - 1);
    refused!(w.fund.try_complete_key(&Role::Reviewer), NoticeNotOver);
    w.pass(1);
    w.fund.complete_key(&Role::Reviewer);
    assert_eq!(w.e.auths()[0].0, new, "the new key signs for itself");
    let step = w.fund.trail(&new, &1).get_unchecked(0);
    let before = Some(r.reviewer.clone());
    assert_eq!(step.wallet, before, "the history names the earlier key");

    assert_eq!(w.fund.factsheet().roles.reviewer, new);
    w.close();
    let prices = vec![&w.e, GOLD, EURO];
    w.fund.propose_nav(&r.administrator, &prices);
    refused!(
        w.fund.try_approve_nav(&r.reviewer, &w.waiting_nav()),
        NotReviewer
    );
    w.fund.approve_nav(&new, &w.waiting_nav());
    refused!(w.fund.try_complete_key(&Role::Reviewer), NoKeyChange);
}

#[test]
fn nobody_replaces_their_own_key_and_the_agent_replaces_none() {
    let w = World::new();
    let r = &w.roles;
    let new = Address::generate(&w.e);
    let outsider = Address::generate(&w.e);
    let role = Role::Reviewer;
    for who in [&r.reviewer, &r.agent, &outsider] {
        refused!(w.fund.try_propose_key(who, &role, &new), NotARoleHolder);
    }
    w.fund.propose_key(&r.manager, &role, &new);
    for who in [&r.reviewer, &r.agent, &outsider] {
        refused!(
            w.fund.try_approve_key(who, &Role::Reviewer, &new),
            NotARoleHolder
        );
    }
    let other = Address::generate(&w.e);
    refused!(
        w.fund.try_propose_key(&r.officer, &Role::Agent, &other),
        KeyChangeWaiting
    );
}

#[test]
fn whoever_still_has_the_key_can_object() {
    let w = World::new();
    let r = &w.roles;
    let new = Address::generate(&w.e);
    refused!(w.fund.try_object_key(&r.reviewer), NoKeyChange);
    w.fund.propose_key(&r.manager, &Role::Reviewer, &new);
    w.fund.approve_key(&r.administrator, &Role::Reviewer, &new);
    refused!(w.fund.try_object_key(&r.officer), NotARoleHolder);
    w.fund.object_key(&r.reviewer);
    w.pass(31 * DAY);
    refused!(w.fund.try_complete_key(&Role::Reviewer), NoKeyChange);
    assert_eq!(w.fund.factsheet().roles.reviewer, r.reviewer);
}

#[test]
fn a_new_key_must_be_nobody_the_fund_knows() {
    let w = World::new();
    let r = &w.roles;
    let ada = w.investor(100);
    for known in [
        &r.officer,
        &r.manager,
        &w.terms.desk,
        &w.payee,
        &w.terms.fee_payee,
        &w.fund.address,
        &ada,
    ] {
        refused!(
            w.fund.try_propose_key(&r.manager, &Role::Reviewer, known),
            KeyInUse
        );
    }
    // Nor may it become an investor while the notice runs.
    let new = Address::generate(&w.e);
    w.fund.propose_key(&r.manager, &Role::Reviewer, &new);
    w.fund.approve_key(&r.officer, &Role::Reviewer, &new);
    w.fund.ask_screening(&new, &w.seal("Sly Example"));
    w.pass(30 * DAY);
    refused!(w.fund.try_complete_key(&Role::Reviewer), KeyInUse);
}

#[test]
fn the_second_signature_covers_one_key_only() {
    let w = World::new();
    let r = &w.roles;
    let (good, bad) = (Address::generate(&w.e), Address::generate(&w.e));
    w.fund.propose_key(&r.manager, &Role::Reviewer, &bad);
    refused!(
        w.fund.try_approve_key(&r.officer, &Role::Reviewer, &good),
        KeyChangeDiffers
    );
    refused!(
        w.fund
            .try_approve_key(&r.officer, &Role::Administrator, &bad),
        KeyChangeDiffers
    );
}

#[test]
fn a_change_cannot_block_the_next_one_for_ever() {
    let w = World::new();
    let r = &w.roles;
    let (first, second) = (Address::generate(&w.e), Address::generate(&w.e));
    // Nobody agreed yet, so any other role holder can clear it away, but not the agent.
    w.fund.propose_key(&r.manager, &Role::Reviewer, &first);
    refused!(w.fund.try_object_key(&r.agent), NotARoleHolder);
    w.fund.object_key(&r.officer);

    // This one was agreed, but the new key never signs.
    w.fund.propose_key(&r.manager, &Role::Reviewer, &first);
    w.fund.approve_key(&r.officer, &Role::Reviewer, &first);
    w.pass(60 * DAY);
    refused!(
        w.fund.try_propose_key(&r.officer, &Role::Reviewer, &second),
        KeyChangeWaiting
    );
    w.pass(1);
    refused!(w.fund.try_complete_key(&Role::Reviewer), NoKeyChange);
    w.fund.propose_key(&r.officer, &Role::Reviewer, &second);
}

/// Whoever proposed something as manager must not sign for it later as reviewer.
#[test]
fn a_former_role_holder_never_gets_a_second_role() {
    let w = World::new();
    w.holder(1_000);
    w.price_period();
    let r = &w.roles;
    let payment = w.propose(Purpose::Expense(w.payee.clone()), 9 * UNIT);
    let new = Address::generate(&w.e);
    w.fund.propose_key(&r.administrator, &Role::Manager, &new);
    w.fund.approve_key(&r.officer, &Role::Manager, &new);
    w.pass(30 * DAY);
    w.fund.complete_key(&Role::Manager);
    refused!(
        w.fund
            .try_propose_key(&r.administrator, &Role::Reviewer, &r.manager),
        KeyInUse
    );
    refused!(
        w.fund.try_approve_payment(&r.manager, &payment),
        NotReviewer
    );
}

#[test]
fn not_even_one_who_never_took_a_step() {
    let w = World::new();
    let r = &w.roles;
    let new = Address::generate(&w.e);
    assert!(w.fund.trail(&r.manager, &1).is_empty());
    w.fund.propose_key(&r.administrator, &Role::Manager, &new);
    w.fund.approve_key(&r.officer, &Role::Manager, &new);
    w.pass(30 * DAY);
    w.fund.complete_key(&Role::Manager);
    refused!(
        w.fund
            .try_propose_key(&r.administrator, &Role::Reviewer, &r.manager),
        KeyInUse
    );
    assert!(
        w.fund.trail(&r.manager, &1).is_empty(),
        "no step is made up"
    );
}

/// An agent's key is limited to the agent's seat. That only holds if the fund checks the name.
#[test]
fn a_new_key_names_the_role_it_takes() {
    let w = World::new();
    let r = &w.roles;
    let new = Address::generate(&w.e);
    w.fund.propose_key(&r.manager, &Role::Reviewer, &new);
    w.fund.approve_key(&r.officer, &Role::Reviewer, &new);
    w.pass(30 * DAY);
    for wrong in [Role::Manager, Role::Agent] {
        refused!(w.fund.try_complete_key(&wrong), KeyChangeDiffers);
    }
    w.fund.complete_key(&Role::Reviewer);
    assert_eq!(
        Role::Agent as u32,
        4,
        "accounts/recommend-only knows this number"
    );
}
