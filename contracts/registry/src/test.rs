//! The registry opens funds from compiled code, so these tests need the contracts built
//! first: run `stellar contract build` in the project's main folder.
extern crate std;

use soroban_sdk::{
    symbol_short,
    testutils::{
        Address as _, EnvTestConfig, IssuerFlags, MockAuth, MockAuthInvoke, StellarAssetContract,
    },
    vec, Bytes, IntoVal, Symbol, Val,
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
                    others: vec![&e],
                },
            ],
            payees: vec![e],
            fee_payee: someone(),
            name_check: None,
            required_lists: vec![e, symbol_short!("UN")],
            first_price: 100_000_000,
            min_subscription: 100_000_000,
            period: 2_592_000,
            min_period: 0,
            tolerance_bps: 100,
            price_max_age: 900,
            price_max_still: 86_400,
            silent_move_bps: 1_000,
            gate_bps: 1_000,
            gate_floor: 100_000_000,
            gate_max_wait: 12,
            exit_after: 600,
            max_holding_bps: 5_000,
            cost_cap_bps: 100,
            fee_bps: 100,
            max_approval: 86_400,
            sign_within: 86_400,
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
    let newest = o.registry.newest();
    assert_eq!(newest.len(), 3);
    for (listing, (fund, issuer, terms)) in newest.iter().zip(opened.iter().rev()) {
        assert_eq!(o.registry.listing(fund), Some(listing.clone()));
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
    let stranger = Address::generate(&o.e);
    assert_eq!(o.registry.listing(&stranger), None);
}

/// The bytes a transaction may write are fixed beforehand too, so an opening must not make the
/// next one write more.
#[test]
fn opening_writes_the_same_number_of_bytes_every_time() {
    let o = office();
    let mut written = std::vec![];
    for _ in 0..3 {
        let (share, issuer) = o.share();
        let terms = o.terms("Same Size", &share.address());
        o.registry.open_fund(&issuer, &terms, &o.roles());
        written.push(o.e.cost_estimate().resources().write_bytes);
    }
    assert!(written[0] > 0);
    assert_eq!(written, [written[0]; 3]);
}

/// A transaction may only touch what it named beforehand. If a fund's address depended on the
/// funds before it, two people opening at the same moment would make one of them fail.
#[test]
fn a_fund_gets_the_same_address_whoever_opens_first() {
    let address_after = |others: u32| {
        let o = office();
        let (share, issuer) = o.share();
        for _ in 0..others {
            let (share, issuer) = o.share();
            let terms = o.terms("Quicker Fund", &share.address());
            o.registry.open_fund(&issuer, &terms, &o.roles());
        }
        let terms = o.terms("Our Fund", &share.address());
        let fund = o.registry.open_fund(&issuer, &terms, &o.roles());
        std::format!("{:?} {:?} {fund:?}", o.registry.address, share.address())
    };
    assert_eq!(address_after(0), address_after(1));
}

#[test]
fn keeps_the_twenty_newest_at_hand_and_every_fund_findable() {
    let o = office();
    let mut opened = std::vec![];
    for _ in 0..22 {
        let (share, issuer) = o.share();
        let terms = o.terms("One Of Many", &share.address());
        opened.push(o.registry.open_fund(&issuer, &terms, &o.roles()));
    }
    assert_eq!(o.registry.count(), 22);
    let newest = o.registry.newest();
    assert_eq!(newest.len(), 20);
    assert_eq!(newest.first_unchecked().fund, opened[21]);
    assert!(o.registry.listing(&opened[0]).is_some());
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
