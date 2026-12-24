//! Checks a proof that a sealed name is not on a sanctions list.
//!
//! The proof is a Groth16 proof over the curve BLS12-381, made by the program in `proof/`.
//! This contract holds the checking key and nothing else. It has no owner, and any fund, or
//! anyone else, can use it.
#![no_std]
use soroban_sdk::{
    contract, contractimpl, contracttype,
    crypto::bls12_381::{Bls12381Fr as Number, Bls12381G1Affine as G1, Bls12381G2Affine as G2},
    vec,
    xdr::ToXdr,
    Address, Bytes, BytesN, Env,
};

#[cfg(test)]
mod test;

const G1_BYTES: u32 = 96;
const G2_BYTES: u32 = 192;

/// The checking key: four fixed points, and one for each public number plus one.
#[contracttype]
pub struct CheckingKey {
    alpha: G1,
    beta: G2,
    gamma: G2,
    delta: G2,
    start: G1,
    seal: G1,
    root: G1,
    wallet: G1,
}

#[contracttype]
enum Key {
    CheckingKey,
}

#[contract]
pub struct NameCheck;

#[contractimpl]
impl NameCheck {
    /// Takes the checking key as `proof/` writes it: the points one after the other.
    pub fn __constructor(e: Env, key: BytesN<1056>) {
        let mut rest = Points(key.into());
        let key = CheckingKey {
            alpha: rest.g1(),
            beta: rest.g2(),
            gamma: rest.g2(),
            delta: rest.g2(),
            start: rest.g1(),
            seal: rest.g1(),
            root: rest.g1(),
            wallet: rest.g1(),
        };
        e.storage().instance().set(&Key::CheckingKey, &key);
    }

    /// Whether the proof shows that the name in this seal, given for this wallet, is not on
    /// the list with this root. Fails if the proof is not made of points of the curve.
    pub fn check(
        e: Env,
        seal: BytesN<32>,
        root: BytesN<32>,
        wallet: Address,
        proof: BytesN<384>,
    ) -> bool {
        let own = e.storage().instance();
        let key: CheckingKey = own.get(&Key::CheckingKey).unwrap();
        let mut rest = Points(proof.into());
        let (a, b, c) = (rest.g1(), rest.g2(), rest.g1());

        let curve = e.crypto().bls12_381();
        let numbers = vec![
            &e,
            Number::from_bytes(seal),
            Number::from_bytes(root),
            number_of(&e, &wallet),
        ];
        let public = curve.g1_msm(vec![&e, key.seal, key.root, key.wallet], numbers);
        let public = curve.g1_add(&key.start, &public);
        curve.pairing_check(
            vec![&e, -a, key.alpha, public, c],
            vec![&e, b, key.beta, key.gamma, key.delta],
        )
    }
}

/// A wallet as a number of the field: the first 31 bytes of the hash of its address.
fn number_of(e: &Env, wallet: &Address) -> Number {
    let hash = e.crypto().sha256(&wallet.to_xdr(e)).to_array();
    let mut bytes = [0; 32];
    bytes[1..].copy_from_slice(&hash[..31]);
    Number::from_bytes(BytesN::from_array(e, &bytes))
}

/// Points of the curve in a row, taken off one at a time.
struct Points(Bytes);

impl Points {
    fn g1(&mut self) -> G1 {
        G1::from_bytes(self.take(G1_BYTES).try_into().unwrap())
    }

    fn g2(&mut self) -> G2 {
        G2::from_bytes(self.take(G2_BYTES).try_into().unwrap())
    }

    fn take(&mut self, length: u32) -> Bytes {
        let first = self.0.slice(..length);
        self.0 = self.0.slice(length..);
        first
    }
}
