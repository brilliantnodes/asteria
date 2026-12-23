use super::*;
use crate::{refused, Role};

#[test]
fn two_others_replace_a_lost_key_after_the_notice() {
    let w = World::new();
    let r = &w.roles;
    let new = Address::generate(&w.e);
    w.fund.propose_key(&r.manager, &Role::Reviewer, &new);
    refused!(w.fund.try_complete_key(), NoticeNotOver);
    refused!(w.fund.try_approve_key(&r.manager), KeyChangeWaiting);
    w.fund.approve_key(&r.officer);
    refused!(w.fund.try_approve_key(&r.administrator), KeyChangeWaiting);
    w.pass(30 * DAY - 1);
    refused!(w.fund.try_complete_key(), NoticeNotOver);
    w.pass(1);
    w.fund.complete_key();
    assert_eq!(w.e.auths()[0].0, new, "the new key signs for itself");

    assert_eq!(w.fund.factsheet().roles.reviewer, new);
    w.close();
    let prices = vec![&w.e, GOLD, EURO];
    w.fund.propose_nav(&r.administrator, &prices);
    refused!(w.fund.try_approve_nav(&r.reviewer), NotReviewer);
    w.fund.approve_nav(&new);
    refused!(w.fund.try_complete_key(), NoKeyChange);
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
        refused!(w.fund.try_approve_key(who), NotARoleHolder);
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
    w.fund.approve_key(&r.administrator);
    refused!(w.fund.try_object_key(&r.officer), NotARoleHolder);
    w.fund.object_key(&r.reviewer);
    w.pass(31 * DAY);
    refused!(w.fund.try_complete_key(), NoKeyChange);
    assert_eq!(w.fund.factsheet().roles.reviewer, r.reviewer);
}

#[test]
fn a_new_key_must_be_nobody_the_fund_knows() {
    let w = World::new();
    let r = &w.roles;
    let ada = w.investor(100);
    for known in [&r.officer, &r.manager, &w.terms.desk, &w.fund.address, &ada] {
        refused!(
            w.fund.try_propose_key(&r.manager, &Role::Reviewer, known),
            KeyInUse
        );
    }
    // Nor may it become an investor while the notice runs.
    let new = Address::generate(&w.e);
    w.fund.propose_key(&r.manager, &Role::Reviewer, &new);
    w.fund.approve_key(&r.officer);
    w.fund.ask_screening(&new, &w.text("Sly Example"));
    w.pass(30 * DAY);
    refused!(w.fund.try_complete_key(), KeyInUse);
}
