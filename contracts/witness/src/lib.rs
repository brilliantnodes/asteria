//! Helps the demo put a refused call on the record.
//!
//! A transaction must list the ledger entries it touches, and Stellar's nodes only work out
//! that list for calls that succeed. The demo simulates the refused call through this
//! contract, which catches the refusal, so the node returns the list. The demo then sends
//! the call itself, directly. This contract is only ever simulated, never sent.
#![no_std]
use soroban_sdk::{contract, contractimpl, Address, Env, Error, Symbol, Val, Vec};

#[contract]
pub struct Witness;

#[contractimpl]
impl Witness {
    /// Makes the call and returns true if it was refused.
    pub fn is_refused(e: Env, target: Address, function: Symbol, args: Vec<Val>) -> bool {
        e.try_invoke_contract::<Val, Error>(&target, &function, args)
            .is_err()
    }
}
