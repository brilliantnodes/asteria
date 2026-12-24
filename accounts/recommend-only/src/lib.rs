//! The limit on the agent's key: it may recommend, and nothing else.
//!
//! This is a policy for OpenZeppelin's smart accounts. The account asks it about every call
//! the agent's key wants to sign. It lets three of the fund's functions through and refuses
//! the rest. The rule it is attached to already names the one fund.
#![no_std]
use soroban_sdk::{
    auth::Context, contract, contracterror, contractimpl, panic_with_error, Address, Env, Symbol,
    Vec,
};
use stellar_accounts::{
    policies::Policy,
    smart_account::{ContextRule, ContextRuleType, Signer},
};

/// The only functions the agent may call. With the last one a new agent takes its seat, after
/// two role holders have named it and the notice is over.
pub const ALLOWED: [&str; 3] = ["recommend", "post_list", "complete_key"];

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    /// The agent may only recommend.
    OnlyRecommend = 1,
    /// The agent did not sign.
    NotSigned = 2,
    /// The limit must be attached to a rule for one named contract.
    NeedsOneFund = 3,
}

#[contract]
pub struct RecommendOnly;

#[contractimpl]
impl Policy for RecommendOnly {
    type AccountParams = ();

    /// Called by the account for each call the agent wants to make.
    fn enforce(
        e: &Env,
        context: Context,
        signed: Vec<Signer>,
        rule: ContextRule,
        account: Address,
    ) {
        account.require_auth();
        // With a policy attached, the library leaves counting the signatures to the policy.
        if signed.is_empty() || signed.len() != rule.signers.len() {
            panic_with_error!(e, Error::NotSigned);
        }
        let allowed = match context {
            Context::Contract(call) => ALLOWED
                .iter()
                .any(|name| call.fn_name == Symbol::new(e, name)),
            _ => false,
        };
        if !allowed {
            panic_with_error!(e, Error::OnlyRecommend);
        }
    }

    fn install(e: &Env, _params: (), rule: ContextRule, account: Address) {
        account.require_auth();
        if !matches!(rule.context_type, ContextRuleType::CallContract(_)) {
            panic_with_error!(e, Error::NeedsOneFund);
        }
    }

    /// The policy keeps no records, so there is nothing to clean up.
    fn uninstall(_e: &Env, _rule: ContextRule, account: Address) {
        account.require_auth();
    }
}
