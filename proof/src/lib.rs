//! Proof that a name is not on a sanctions list, without saying the name.
//!
//! The ledger holds a *seal*: a hash of the name, a secret number and the wallet. It also
//! holds the *root* of each list: one number that stands for every name on it. An investor
//! proves, in zero knowledge, that the name inside the seal is missing from the list behind
//! the root. The fund checks the proof and learns nothing else.
//!
//! How a missing name is shown: put all names of the list in order, and every name that is
//! *not* on it falls into a gap between two neighbours. The list is stored as a tree of gaps,
//! so it is enough to point at one gap in the tree and show that the name lies inside.
//!
//! This finds exact matches only, after the spelling was tidied up. Names that are merely
//! close are the agent's work and the officer's decision.
#[cfg(target_arch = "wasm32")]
mod browser;
mod circuit;
mod tree;

use ark_bls12_381::{Bls12_381, Fr};
use ark_crypto_primitives::crh::{poseidon::CRH, CRHScheme};
use ark_crypto_primitives::sponge::poseidon::{find_poseidon_ark_and_mds, PoseidonConfig};
use ark_ff::{BigInteger, PrimeField};
use ark_groth16::{Groth16, ProvingKey};
use ark_serialize::CanonicalSerialize;
use ark_snark::SNARK;
use ark_std::rand::{CryptoRng, RngCore};

pub use circuit::NotListed;
pub use tree::{Gap, Tree, DEPTH};

/// Names, wallets and secrets are numbers of 31 bytes, which always fit in the field.
pub const KEY_BYTES: usize = 31;
pub type Key = [u8; KEY_BYTES];
/// Three points of the curve, uncompressed, as Stellar reads them.
pub const PROOF_BYTES: usize = 96 + 192 + 96;

pub fn number(key: &Key) -> Fr {
    Fr::from_be_bytes_mod_order(key)
}

pub fn bytes(number: Fr) -> [u8; 32] {
    let bytes = number.into_bigint().to_bytes_be();
    bytes.try_into().expect("the field has 32 bytes")
}

/// Poseidon for this field: 128 bits of security, three numbers wide, 8 full and 57 partial
/// rounds, fifth power. The constants come from the generator its authors published.
pub fn hasher() -> PoseidonConfig<Fr> {
    let (full, partial, power, rate) = (8, 57, 5, 2);
    let bits = Fr::MODULUS_BIT_SIZE as u64;
    let (ark, mds) = find_poseidon_ark_and_mds::<Fr>(bits, rate, full, partial, 0);
    PoseidonConfig::new(full as usize, partial as usize, power, mds, ark, rate, 1)
}

pub fn hash(with: &PoseidonConfig<Fr>, parts: &[Fr]) -> Fr {
    CRH::<Fr>::evaluate(with, parts).expect("the settings are fixed")
}

/// What the ledger holds instead of a name.
pub fn seal(with: &PoseidonConfig<Fr>, name: &Key, secret: &Key, wallet: &Key) -> Fr {
    hash(with, &[number(name), number(secret), number(wallet)])
}

/// Proves that the sealed name is not on the list, or returns nothing if it is.
pub fn prove<R: RngCore + CryptoRng>(
    key: &ProvingKey<Bls12_381>,
    list: &Tree,
    name: &Key,
    secret: &Key,
    wallet: &Key,
    random: &mut R,
) -> Option<[u8; PROOF_BYTES]> {
    let circuit = NotListed {
        hasher: list.hasher.clone(),
        seal: Some(seal(&list.hasher, name, secret, wallet)),
        root: Some(list.root()),
        wallet: Some(number(wallet)),
        name: Some(number(name)),
        secret: Some(number(secret)),
        gap: Some(list.gap(name)?),
    };
    let proof = Groth16::<Bls12_381>::prove(key, circuit, random).ok()?;
    let mut bytes = Vec::with_capacity(PROOF_BYTES);
    proof.a.serialize_uncompressed(&mut bytes).ok()?;
    proof.b.serialize_uncompressed(&mut bytes).ok()?;
    proof.c.serialize_uncompressed(&mut bytes).ok()?;
    bytes.try_into().ok()
}
