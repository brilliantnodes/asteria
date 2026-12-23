//! The registry opens funds from compiled code, so these tests need the contracts built
//! first: run `stellar contract build` in the project's main folder.
extern crate std;

use soroban_sdk::{
    symbol_short,
    testutils::{
        Address as _, EnvTestConfig, IssuerFlags, MockAuth, MockAuthInvoke, StellarAssetContract,
    },
    vec, IntoVal, Symbol, Val,
};

use super::*;

const FUND: &str = concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../target/wasm32v1-none/release/fund.wasm"
);

struct Office {
    e: Env,
    registry: RegistryClient<'static>,
}

fn office() -> Office {
    let e = Env::new_with_config(EnvTestConfig {
        capture_snapshot_at_drop: false,
    });
    e.mock_all_auths();
    let code = std::fs::read(FUND).expect("run `stellar contract build` first");
    let code = e
        .deployer()
        .upload_contract_wasm(Bytes::from_slice(&e, &code));
    let registry = e.register(Registry, (code,));
    Office {
        registry: RegistryClient::new(&e, &registry),
        e,
    }
}

impl Office {
    /// A share asset and whoever is in charge of it, which on the network is its issuer.
    fn share(&self) -> (StellarAssetContract, Address) {
        let issuer = Address::generate(&self.e);
        let asset = self.e.register_stellar_asset_contract_v2(issuer.clone());
        asset.issuer().set_flag(IssuerFlags::RequiredFlag);
        asset.issuer().set_flag(IssuerFlags::RevocableFlag);
        (asset, issuer)
    }

    fn terms(&self, name: &str, share: &Address) -> Terms {
        let e = &self.e;
        let someone = || Address::generate(e);
        let token = || e.register_stellar_asset_contract_v2(someone()).address();
        Terms {
            name: String::from_str(e, name),
            currency: token(),
            share: share.clone(),
            feed: e.register(test_feed::TestFeed, ()),
            desk: someone(),
            assets: vec![
                e,
                fund_terms::AssetTerms {
                    token: token(),
                    symbol: symbol_short!("XAU"),
                },
            ],
            payees: vec![e],
            fee_payee: someone(),
            required_lists: vec![e, symbol_short!("UN")],
            first_price: 100_000_000,
            min_subscription: 100_000_000,
            period: 600,
            min_period: 0,
            tolerance_bps: 100,
            price_max_age: 900,
            gate_bps: 1_000,
            gate_floor: 100_000_000,
            gate_max_wait: 12,
            max_holding_bps: 5_000,
            cost_cap_bps: 100,
            fee_bps: 100,
            max_approval: 86_400,
            stall: 86_400,
            key_notice: 600,
        }
    }

    fn roles(&self) -> Roles {
        let someone = || Address::generate(&self.e);
        Roles {
            manager: someone(),
            administrator: someone(),
            reviewer: someone(),
            officer: someone(),
            agent: someone(),
        }
    }
}

#[test]
fn opens_many_funds_from_one_copy_of_the_code() {
    let o = office();
    let mut opened = std::vec![];
    for name in ["First Fund", "Second Fund", "Third Fund"] {
        let (share, issuer) = o.share();
        let terms = o.terms(name, &share.address());
        let fund = o.registry.open_fund(&issuer, &terms, &o.roles());
        assert_eq!(o.e.auths()[0].0, issuer, "one signature, the issuer's");
        opened.push((fund, issuer, terms));
    }
    assert_eq!(o.registry.count(), 3);
    let funds = o.registry.funds(&1);
    for (listing, (fund, issuer, terms)) in funds.iter().zip(&opened) {
        assert_eq!(listing.fund, *fund);
        assert_eq!(listing.opened_by, *issuer);
        assert_eq!(listing.name, terms.name);
        // Each fund runs with its own terms and is in charge of its own shares.
        let read = |name: &str| Symbol::new(&o.e, name);
        let kept: Terms = o.e.invoke_contract(fund, &read("terms"), vec![&o.e]);
        assert_eq!(kept, *terms);
        let admin = StellarAssetClient::new(&o.e, &terms.share).admin();
        assert_eq!(admin, *fund);
    }
    assert_eq!(o.registry.funds(&3).len(), 1);
    assert_eq!(o.registry.funds(&4).len(), 0);
}

#[test]
fn a_fund_that_cannot_open_is_not_listed() {
    let o = office();
    let (share, issuer) = o.share();
    share.issuer().clear_flag(IssuerFlags::RequiredFlag);
    let terms = o.terms("Leaky Fund", &share.address());
    assert!(o
        .registry
        .try_open_fund(&issuer, &terms, &o.roles())
        .is_err());
    assert_eq!(o.registry.count(), 0);
    let admin = StellarAssetClient::new(&o.e, &terms.share).admin();
    assert_eq!(admin, issuer, "the issuer keeps the asset");
}

#[test]
fn only_the_issuer_can_hand_over_the_share_asset() {
    let o = office();
    let (share, issuer) = o.share();
    let terms = o.terms("Hijacked Fund", &share.address());
    let thief = Address::generate(&o.e);
    o.e.set_auths(&[]);
    assert!(o
        .registry
        .try_open_fund(&issuer, &terms, &o.roles())
        .is_err());
    // The thief's own signature is worth nothing to the share asset.
    let roles = o.roles();
    let args: Vec<Val> = (thief.clone(), terms.clone(), roles.clone()).into_val(&o.e);
    let signed = MockAuthInvoke {
        contract: &o.registry.address,
        fn_name: "open_fund",
        args,
        sub_invokes: &[],
    };
    let attempt = o
        .registry
        .mock_auths(&[MockAuth {
            address: &thief,
            invoke: &signed,
        }])
        .try_open_fund(&thief, &terms, &roles);
    assert!(attempt.is_err());
    assert_eq!(o.registry.count(), 0);
}
