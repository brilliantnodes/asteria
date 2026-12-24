//! Checks a real proof, made by the program in `proof/` as the web page uses it: Ada Example
//! is not on a list with two people.
extern crate std;

use soroban_sdk::{
    testutils::{Address as _, EnvTestConfig},
    Address, BytesN, Env,
};
use std::borrow::ToOwned;

use super::*;

const KEY: &[u8; 1056] = include_bytes!("../../../proof/keys/check.key");
/// The seal, the root of the list, and the proof.
const EXAMPLE: &[u8; 448] = include_bytes!("../../../proof/keys/example.proof");
const WALLET: &str = "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM";

struct Example {
    e: Env,
    contract: NameCheckClient<'static>,
    seal: BytesN<32>,
    root: BytesN<32>,
    wallet: Address,
    proof: [u8; 384],
}

fn example() -> Example {
    let e = Env::new_with_config(EnvTestConfig {
        capture_snapshot_at_drop: false,
    });
    e.cost_estimate().budget().reset_unlimited();
    let contract = e.register(NameCheck, (BytesN::from_array(&e, KEY),));
    let part = |from: usize| -> [u8; 32] { EXAMPLE[from..from + 32].try_into().unwrap() };
    Example {
        contract: NameCheckClient::new(&e, &contract),
        seal: BytesN::from_array(&e, &part(0)),
        root: BytesN::from_array(&e, &part(32)),
        wallet: Address::from_str(&e, WALLET),
        proof: EXAMPLE[64..].try_into().unwrap(),
        e,
    }
}

impl Example {
    fn proof(&self) -> BytesN<384> {
        BytesN::from_array(&self.e, &self.proof)
    }
}

#[test]
fn a_real_proof_holds() {
    let x = example();
    assert!(x.contract.check(&x.seal, &x.root, &x.wallet, &x.proof()));
    let used = x.e.cost_estimate().resources().instructions;
    std::println!("{used} instructions");
    assert!(
        used < 100_000_000,
        "three lists have to fit in one transaction"
    );
}

#[test]
fn it_holds_for_nothing_else() {
    let x = example();
    let other = BytesN::from_array(&x.e, &[1; 32]);
    let stranger = Address::generate(&x.e);
    assert!(!x.contract.check(&other, &x.root, &x.wallet, &x.proof()));
    assert!(!x.contract.check(&x.seal, &other, &x.wallet, &x.proof()));
    assert!(!x.contract.check(&x.seal, &x.root, &stranger, &x.proof()));
}

#[test]
fn a_changed_proof_fails() {
    let mut x = example();
    // The first and the last point change places: both are points, but in the wrong order.
    let (first, last) = (x.proof[..96].to_owned(), x.proof[288..].to_owned());
    x.proof[..96].copy_from_slice(&last);
    x.proof[288..].copy_from_slice(&first);
    assert!(!x.contract.check(&x.seal, &x.root, &x.wallet, &x.proof()));
    x.proof[5] ^= 1; // no longer a point of the curve
    assert!(x
        .contract
        .try_check(&x.seal, &x.root, &x.wallet, &x.proof())
        .is_err());
    x.proof = [0; 384];
    assert!(x
        .contract
        .try_check(&x.seal, &x.root, &x.wallet, &x.proof())
        .is_err());
}
