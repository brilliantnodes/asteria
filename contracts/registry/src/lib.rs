//! Opens funds and keeps the list of them.
//!
//! Every fund is its own contract with its own money, terms and people, made from one
//! uploaded copy of the code. The registry holds no money and has no power over a fund
//! after opening it. Nobody owns the registry, and the code it opens funds from is fixed.
#![no_std]
use soroban_sdk::{
    contract, contractevent, contractimpl, contracttype, token::StellarAssetClient, Address, Bytes,
    BytesN, ContractExecutable, Env, String, Vec,
};

use fund_terms::{Roles, Terms};

const DAY: u32 = 17_280; // ledgers, at five seconds each
const KEEP_FOR: u32 = 120 * DAY;
const RENEW_BELOW: u32 = 100 * DAY;
/// Most funds one read returns.
const PAGE: u32 = 20;

#[contracttype]
enum Key {
    FundCode,
    Count,
    Fund(u32),
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Listing {
    pub fund: Address,
    pub name: String,
    pub share: Address,
    pub opened_by: Address,
    pub opened_at: u64,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct FundOpened {
    #[topic]
    pub number: u32,
    pub listing: Listing,
}

#[contract]
pub struct Registry;

#[contractimpl]
impl Registry {
    /// `fund_code` is the hash of the uploaded fund contract.
    pub fn __constructor(e: Env, fund_code: BytesN<32>) {
        let own = e.storage().instance();
        own.set(&Key::FundCode, &fund_code);
        own.set(&Key::Count, &0u32);
    }

    /// Opens a fund. The issuer of the share asset signs once: this hands the asset to the
    /// new fund, which tests it and refuses to open if unapproved wallets could hold it.
    ///
    /// The issuer should lock its account for good straight afterwards. Until it does, it
    /// can still create shares outside the fund's rules, and no contract can see that.
    pub fn open_fund(e: Env, issuer: Address, terms: Terms, roles: Roles) -> Address {
        issuer.require_auth();
        let own = e.storage().instance();
        let number = own.get::<_, u32>(&Key::Count).unwrap() + 1;
        let code: BytesN<32> = own.get(&Key::FundCode).unwrap();
        let salt = e
            .crypto()
            .sha256(&Bytes::from_array(&e, &number.to_be_bytes()));
        let deployer = e.deployer().with_current_contract(salt);

        let listing = Listing {
            fund: deployer.deployed_address(),
            name: terms.name.clone(),
            share: terms.share.clone(),
            opened_by: issuer,
            opened_at: e.ledger().timestamp(),
        };
        // The fund has to be in charge of its shares before its constructor tests them.
        StellarAssetClient::new(&e, &terms.share).set_admin(&listing.fund);
        deployer.deploy_contract(ContractExecutable::Wasm(code), (terms, roles));

        own.set(&Key::Count, &number);
        own.extend_ttl(RENEW_BELOW, KEEP_FOR);
        let key = Key::Fund(number);
        e.storage().persistent().set(&key, &listing);
        e.storage()
            .persistent()
            .extend_ttl(&key, RENEW_BELOW, KEEP_FOR);
        let fund = listing.fund.clone();
        FundOpened { number, listing }.publish(&e);
        fund
    }

    pub fn count(e: Env) -> u32 {
        e.storage().instance().get(&Key::Count).unwrap()
    }

    /// The hash of the code every fund here runs.
    pub fn fund_code(e: Env) -> BytesN<32> {
        e.storage().instance().get(&Key::FundCode).unwrap()
    }

    /// The funds from number `first` on, up to twenty.
    pub fn funds(e: Env, first: u32) -> Vec<Listing> {
        let first = first.max(1);
        let last = Self::count(e.clone()).min(first.saturating_add(PAGE - 1));
        Vec::from_iter(
            &e,
            (first..=last).filter_map(|n| e.storage().persistent().get(&Key::Fund(n))),
        )
    }
}

#[cfg(test)]
mod test;
