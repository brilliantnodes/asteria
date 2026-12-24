//! The account the screening agent works through. The compliance officer owns it.
//!
//! To a fund, this account is the agent. The agent's own key is only a guest in it: the
//! officer lets it in for one fund, for at most thirty days, with a limit that allows it to
//! recommend and nothing more, and can shut it out at any moment.
//!
//! The checking is done by OpenZeppelin's smart-account library. Its functions for changing
//! rules are left out on purpose, so the only way in is [`AgentAccount::appoint`].
#![no_std]
use soroban_sdk::{
    auth::{Context, CustomAccountInterface},
    contract, contracterror, contractevent, contractimpl, contracttype,
    crypto::Hash,
    map, panic_with_error, vec, Address, Env, IntoVal, String, Val, Vec,
};
use stellar_accounts::smart_account::{
    add_context_rule, do_check_auth, remove_context_rule, AuthPayload, ContextRuleType, Signer,
    SmartAccountError,
};

const DAY: u32 = 17_280; // ledgers, at five seconds each
/// Longest an appointment can last.
pub const MAX_TERM: u32 = 30 * DAY;
const KEEP_FOR: u32 = 120 * DAY;
const RENEW_BELOW: u32 = 100 * DAY;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    BadTerm = 1,
    /// The officer decides, so the officer's own key cannot recommend as well.
    AgentIsOfficer = 2,
    NotAppointed = 3,
}

#[contracttype]
enum Key {
    Officer,
    Limit,
    Appointment(Address),
}

/// The agent's key for one fund.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Appointment {
    pub agent: Address,
    /// The last ledger in which the key works.
    pub until: u32,
    /// The rule the agent names when it signs.
    pub rule: u32,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Appointed {
    #[topic]
    pub fund: Address,
    pub agent: Address,
    pub until: u32,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Dismissed {
    #[topic]
    pub fund: Address,
    pub agent: Address,
}

#[contract]
pub struct AgentAccount;

#[contractimpl]
impl AgentAccount {
    /// `limit` is the recommend-only policy that every appointment gets.
    pub fn __constructor(e: Env, officer: Address, limit: Address) {
        let own = e.storage().instance();
        own.set(&Key::Officer, &officer);
        own.set(&Key::Limit, &limit);
    }

    /// Lets a key act as the agent of one fund until the given ledger. This replaces any
    /// key appointed for that fund before.
    pub fn appoint(e: Env, fund: Address, agent: Address, until: u32) -> Result<u32, Error> {
        let officer = Self::officer(e.clone());
        officer.require_auth();
        if agent == officer {
            return Err(Error::AgentIsOfficer);
        }
        let now = e.ledger().sequence();
        if until <= now || until - now > MAX_TERM {
            return Err(Error::BadTerm);
        }
        remove(&e, &fund);

        let limit: Address = e.storage().instance().get(&Key::Limit).unwrap();
        let no_settings: Val = ().into_val(&e);
        let rule = add_context_rule(
            &e,
            &ContextRuleType::CallContract(fund.clone()),
            &String::from_str(&e, "agent"),
            Some(until),
            &vec![&e, Signer::Delegated(agent.clone())],
            &map![&e, (limit, no_settings)],
        );
        let key = Key::Appointment(fund.clone());
        let appointment = Appointment {
            agent: agent.clone(),
            until,
            rule: rule.id,
        };
        let entries = e.storage().persistent();
        entries.set(&key, &appointment);
        entries.extend_ttl(&key, RENEW_BELOW, KEEP_FOR);
        e.storage().instance().extend_ttl(RENEW_BELOW, KEEP_FOR);
        Appointed { fund, agent, until }.publish(&e);
        Ok(rule.id)
    }

    /// Shuts the agent's key out at once.
    pub fn dismiss(e: Env, fund: Address) -> Result<(), Error> {
        Self::officer(e.clone()).require_auth();
        let gone = remove(&e, &fund).ok_or(Error::NotAppointed)?;
        let agent = gone.agent;
        Dismissed { fund, agent }.publish(&e);
        Ok(())
    }

    pub fn officer(e: Env) -> Address {
        e.storage().instance().get(&Key::Officer).unwrap()
    }

    pub fn appointment(e: Env, fund: Address) -> Option<Appointment> {
        e.storage().persistent().get(&Key::Appointment(fund))
    }
}

/// Removes the rule for a fund, and its record.
fn remove(e: &Env, fund: &Address) -> Option<Appointment> {
    let key = Key::Appointment(fund.clone());
    let entries = e.storage().persistent();
    let found: Appointment = entries.get(&key)?;
    remove_context_rule(e, found.rule);
    entries.remove(&key);
    Some(found)
}

#[contractimpl]
impl CustomAccountInterface for AgentAccount {
    type Error = SmartAccountError;
    type Signature = AuthPayload;

    /// Stellar calls this whenever the account's approval is needed.
    fn __check_auth(
        e: Env,
        payload: Hash<32>,
        signature: AuthPayload,
        calls: Vec<Context>,
    ) -> Result<(), SmartAccountError> {
        // No calls, no rule to check: refuse instead of approving nothing in particular.
        if calls.is_empty() {
            panic_with_error!(&e, SmartAccountError::UnvalidatedContext);
        }
        do_check_auth(&e, &payload, &signature, &calls)
    }
}

#[cfg(test)]
mod test;
