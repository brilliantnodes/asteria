//! The limit on the agent's key: it may recommend, and nothing else.
//!
//! This is a policy for OpenZeppelin's smart accounts. The account asks it about every call
//! the agent's key wants to sign. It lets two of the fund's functions through, and one more
//! that gives a new agent the agent's seat. It refuses the rest. The rule it is attached to
//! already names the one fund.
#![no_std]
use soroban_sdk::{
    auth::Context, contract, contracterror, contractimpl, panic_with_error, Address, Env, Symbol,
    TryFromVal, Vec,
};
use stellar_accounts::{
    policies::Policy,
    smart_account::{ContextRule, ContextRuleType, Signer},
};

/// The only functions the agent may call at any time.
pub const ALLOWED: [&str; 2] = ["recommend", "post_list"];
/// With this one a new agent takes its seat, after two role holders have named it and the
/// notice is over. It names the role, and only the agent's will do.
pub const TAKE_SEAT: &str = "complete_key";
/// The fund's number for the agent's role.
pub const AGENT: u32 = 4;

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
            Context::Contract(call) => {
                let is = |name: &str| call.fn_name == Symbol::new(e, name);
                let role = || {
                    call.args
                        .get(0)
                        .and_then(|role| u32::try_from_val(e, &role).ok())
                };
                ALLOWED.into_iter().any(is) || (is(TAKE_SEAT) && role() == Some(AGENT))
            }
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
