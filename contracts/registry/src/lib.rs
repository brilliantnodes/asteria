//! Opens funds and keeps the list of them.
//!
//! Every fund is its own contract with its own money, terms and people, made from one
//! uploaded copy of the code. The registry holds no money and has no power over a fund
//! after opening it. Nobody owns the registry, and the code it opens funds from is fixed.
//!
//! Stellar fixes what a transaction may touch, and how many bytes it may write, before it
//! runs. So neither depends here on how many funds came before: people who open funds at the
//! same moment must not make each other fail.
#![no_std]
use soroban_sdk::{
    contract, contractevent, contractimpl, contracttype, token::StellarAssetClient, xdr::ToXdr,
    Address, BytesN, ContractExecutable, Env, String, Vec,
};

use fund_terms::{Roles, Terms};

const DAY: u32 = 17_280; // ledgers, at five seconds each
const KEEP_FOR: u32 = 120 * DAY;
const RENEW_BELOW: u32 = 100 * DAY;
/// How many of the newest funds are kept at hand. Every fund stays findable by its address.
const NEWEST: u32 = 20;

#[contracttype]
enum Key {
    FundCode,
    Count,
    Newest,
    Fund(Address),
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
    pub fund: Address,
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
        // Full from the start, so that the list never changes size. The registry is no fund,
        // so its own address stands for an empty place.
        let empty = e.current_contract_address();
        own.set(
            &Key::Newest,
            &Vec::from_iter(&e, (0..NEWEST).map(|_| empty.clone())),
        );
    }

    /// Opens a fund. The issuer of the share asset signs once: this hands the asset to the
    /// new fund, which tests it and refuses to open if unapproved wallets could hold it.
    ///
    /// The issuer should lock its account for good straight afterwards. Until it does, it
    /// can still create shares outside the fund's rules, and no contract can see that.
    ///
    /// The fund's address follows from its share asset, so it is known before opening.
    pub fn open_fund(e: Env, issuer: Address, terms: Terms, roles: Roles) -> Address {
        issuer.require_auth();
        let own = e.storage().instance();
        let code: BytesN<32> = own.get(&Key::FundCode).unwrap();
        let salt = e.crypto().sha256(&terms.share.clone().to_xdr(&e));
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

        let fund = listing.fund.clone();
        let mut newest: Vec<Address> = own.get(&Key::Newest).unwrap();
        newest.push_front(fund.clone());
        newest.pop_back();
        own.set(&Key::Newest, &newest);
        own.set(&Key::Count, &(Self::count(e.clone()) + 1));
        own.extend_ttl(RENEW_BELOW, KEEP_FOR);

        let key = Key::Fund(fund.clone());
        let kept = e.storage().persistent();
        kept.set(&key, &listing);
        kept.extend_ttl(&key, RENEW_BELOW, KEEP_FOR);
        FundOpened {
            fund: fund.clone(),
            listing,
        }
        .publish(&e);
        fund
    }

    pub fn count(e: Env) -> u32 {
        e.storage().instance().get(&Key::Count).unwrap()
    }

    /// The hash of the code every fund here runs.
    pub fn fund_code(e: Env) -> BytesN<32> {
        e.storage().instance().get(&Key::FundCode).unwrap()
    }

    /// What is known about a fund, or nothing if this registry did not open it.
    pub fn listing(e: Env, fund: Address) -> Option<Listing> {
        e.storage().persistent().get(&Key::Fund(fund))
    }

    /// The twenty newest funds, the newest first.
    pub fn newest(e: Env) -> Vec<Listing> {
        let funds: Vec<Address> = e.storage().instance().get(&Key::Newest).unwrap();
        Vec::from_iter(
            &e,
            funds
                .iter()
                .filter_map(|fund| Self::listing(e.clone(), fund)),
        )
    }
}

#[cfg(test)]
mod test;
