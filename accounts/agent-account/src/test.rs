//! These tests build the same signed entries a client sends, so the account really checks
//! them. Nothing is mocked once the agent has been appointed.
extern crate std;
use std::cell::Cell;

use recommend_only::RecommendOnly;
use soroban_sdk::{
    testutils::{Address as _, EnvTestConfig, Ledger},
    xdr::{
        Hash as XdrHash, HashIdPreimage, HashIdPreimageSorobanAuthorization, InvokeContractArgs,
        Limits, ScVal, SorobanAddressCredentials, SorobanAuthorizationEntry,
        SorobanAuthorizedFunction, SorobanAuthorizedInvocation, SorobanCredentials, VecM, WriteXdr,
    },
    Bytes, Symbol, TryFromVal,
};
use stellar_accounts::smart_account::AuthDigestPreimage;

use super::*;

/// Has the fund's function names, and accepts anything the account approves.
#[contract]
struct Fund;

#[contractimpl]
impl Fund {
    pub fn recommend(_e: Env, agent: Address) {
        agent.require_auth();
    }
    pub fn post_list(_e: Env, agent: Address) {
        agent.require_auth();
    }
    /// Two others have named an account for a role.
    pub fn approve_key(e: Env, new_key: Address) {
        e.storage().instance().set(&0, &new_key);
    }
    pub fn complete_key(e: Env, _role: u32) {
        let new_key: Address = e.storage().instance().get(&0).unwrap();
        new_key.require_auth();
    }
    pub fn decide(_e: Env, officer: Address) {
        officer.require_auth();
    }
}

/// A key holder. It approves whatever comes with an entry in its name.
#[contract]
struct Person;

#[contractimpl]
impl CustomAccountInterface for Person {
    type Error = Error;
    type Signature = Val;
    fn __check_auth(_e: Env, _p: Hash<32>, _s: Val, _c: Vec<Context>) -> Result<(), Error> {
        Ok(())
    }
}

struct Office {
    e: Env,
    account: AgentAccountClient<'static>,
    fund: Address,
    agent: Address,
    officer: Address,
    /// Every signed entry needs a fresh number, or Stellar takes it for a replay.
    entries: Cell<i64>,
}

const NOW: u32 = 1_000;

fn office() -> Office {
    let e = Env::new_with_config(EnvTestConfig {
        capture_snapshot_at_drop: false,
    });
    e.ledger().set_sequence_number(NOW);
    let limit = e.register(RecommendOnly, ());
    let officer = Address::generate(&e);
    let account = e.register(AgentAccount, (officer.clone(), limit));
    Office {
        account: AgentAccountClient::new(&e, &account),
        fund: e.register(Fund, ()),
        agent: e.register(Person, ()),
        officer,
        entries: Cell::new(0),
        e,
    }
}

fn as_xdr<T: IntoVal<Env, Val>>(e: &Env, value: T) -> ScVal {
    ScVal::try_from_val(e, &value.into_val(e)).unwrap()
}

fn invocation(contract: &Address, function: &str, arg: ScVal) -> SorobanAuthorizedInvocation {
    SorobanAuthorizedInvocation {
        function: SorobanAuthorizedFunction::ContractFn(InvokeContractArgs {
            contract_address: contract.into(),
            function_name: function.try_into().unwrap(),
            args: [arg].try_into().unwrap(),
        }),
        sub_invocations: VecM::default(),
    }
}

impl Office {
    fn appoint(&self) -> u32 {
        self.appoint_until(NOW + DAY)
    }

    fn appoint_until(&self, until: u32) -> u32 {
        self.e.mock_all_auths();
        self.account.appoint(&self.fund, &self.agent, &until)
    }

    /// Calls the fund in the account's name, signed by `signer` under the given rule.
    fn call(&self, fund: &Address, function: &str, signer: &Address, rule: u32) -> bool {
        self.call_with(self.account.address.clone(), fund, function, signer, rule)
    }

    fn call_with<T: IntoVal<Env, Val>>(
        &self,
        arg: T,
        fund: &Address,
        function: &str,
        signer: &Address,
        rule: u32,
    ) -> bool {
        let e = &self.e;
        let arg: Val = arg.into_val(e);
        let account = &self.account.address;
        let until = e.ledger().sequence() + 10;
        let nonce = self.entries.get() + 1;
        self.entries.set(nonce + 1);
        let root = invocation(fund, function, as_xdr(e, arg));

        let preimage = HashIdPreimage::SorobanAuthorization(HashIdPreimageSorobanAuthorization {
            network_id: XdrHash(e.ledger().get().network_id),
            nonce,
            signature_expiration_ledger: until,
            invocation: root.clone(),
        });
        let bytes = Bytes::from_slice(e, &preimage.to_xdr(Limits::none()).unwrap());
        let approves = AuthDigestPreimage {
            account: account.clone(),
            signature_payload: e.crypto().sha256(&bytes).to_bytes(),
            context_rule_ids: vec![e, rule],
        };
        let signature = AuthPayload {
            signers: map![e, (Signer::Delegated(signer.clone()), Bytes::new(e))],
            context_rule_ids: vec![e, rule],
        };
        let entry = |who: &Address, nonce, signature, root_invocation| SorobanAuthorizationEntry {
            credentials: SorobanCredentials::Address(SorobanAddressCredentials {
                address: who.into(),
                nonce,
                signature_expiration_ledger: until,
                signature,
            }),
            root_invocation,
        };
        let inner = invocation(account, "__check_auth", as_xdr(e, approves));
        e.set_auths(&[
            entry(account, nonce, as_xdr(e, signature), root),
            entry(signer, nonce + 1, ScVal::Void, inner),
        ]);
        let args = vec![e, arg];
        e.try_invoke_contract::<Val, soroban_sdk::Error>(fund, &Symbol::new(e, function), args)
            .is_ok()
    }
}

#[test]
fn the_agent_recommends_and_can_do_nothing_else() {
    let o = office();
    let rule = o.appoint();
    assert!(o.call(&o.fund, "recommend", &o.agent, rule));
    assert!(o.call(&o.fund, "post_list", &o.agent, rule));
    assert!(!o.call(&o.fund, "decide", &o.agent, rule));
}

/// Two others may name the account for the wrong role. The agent's key does not take that seat,
/// where it could do nothing and everybody would wait for it.
#[test]
fn a_new_agent_takes_the_agents_seat_and_no_other() {
    let o = office();
    let rule = o.appoint();
    let e = &o.e;
    let account = o.account.address.into_val(e);
    e.invoke_contract::<Val>(&o.fund, &Symbol::new(e, "approve_key"), vec![e, account]);
    let take = |role: u32| o.call_with(role, &o.fund, "complete_key", &o.agent, rule);
    for other in [0, 1, 2, 3, 5] {
        assert!(!take(other));
    }
    assert!(take(recommend_only::AGENT));
    assert!(!o.call(&o.fund, "complete_key", &o.agent, rule), "no role");
}

#[test]
fn the_key_works_for_one_fund_only() {
    let o = office();
    let rule = o.appoint();
    let other = o.e.register(Fund, ());
    assert!(!o.call(&other, "recommend", &o.agent, rule));
}

#[test]
fn nobody_else_can_use_the_account() {
    let o = office();
    let rule = o.appoint();
    let stranger = o.e.register(Person, ());
    assert!(!o.call(&o.fund, "recommend", &stranger, rule));
    assert!(!o.call(&o.fund, "recommend", &o.agent, rule + 1));
}

#[test]
fn the_officer_can_shut_the_agent_out_at_once() {
    let o = office();
    let rule = o.appoint();
    assert!(o.call(&o.fund, "recommend", &o.agent, rule));
    o.e.mock_all_auths();
    o.account.dismiss(&o.fund);
    assert!(!o.call(&o.fund, "recommend", &o.agent, rule));
    assert_eq!(o.account.appointment(&o.fund), None);
    o.e.mock_all_auths();
    assert_eq!(o.account.try_dismiss(&o.fund), Err(Ok(Error::NotAppointed)));
}

#[test]
fn the_key_stops_working_when_its_term_ends() {
    let o = office();
    let rule = o.appoint_until(NOW + 50);
    o.e.ledger().set_sequence_number(NOW + 50);
    assert!(o.call(&o.fund, "recommend", &o.agent, rule));
    o.e.ledger().set_sequence_number(NOW + 51);
    assert!(!o.call(&o.fund, "recommend", &o.agent, rule));
}

#[test]
fn a_new_agent_replaces_the_old_one() {
    let o = office();
    let old_rule = o.appoint();
    let new = o.e.register(Person, ());
    o.e.mock_all_auths();
    let rule = o.account.appoint(&o.fund, &new, &(NOW + DAY));
    assert!(o.call(&o.fund, "recommend", &new, rule));
    assert!(!o.call(&o.fund, "recommend", &o.agent, old_rule));
    assert!(!o.call(&o.fund, "recommend", &o.agent, rule));
}

#[test]
fn only_the_officer_appoints_and_never_for_long() {
    let o = office();
    let until = NOW + DAY;
    assert!(o.account.try_appoint(&o.fund, &o.agent, &until).is_err());
    assert!(o.account.try_dismiss(&o.fund).is_err());
    o.e.mock_all_auths();
    for until in [0, NOW, NOW + MAX_TERM + 1] {
        assert_eq!(
            o.account.try_appoint(&o.fund, &o.agent, &until),
            Err(Ok(Error::BadTerm))
        );
    }
    assert_eq!(
        o.account.try_appoint(&o.fund, &o.officer, &until),
        Err(Ok(Error::AgentIsOfficer))
    );
    let rule = o.account.appoint(&o.fund, &o.agent, &(NOW + MAX_TERM));
    assert_eq!(o.e.auths()[0].0, o.officer);
    assert_eq!(o.account.appointment(&o.fund).unwrap().rule, rule);
}
