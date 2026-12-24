//! The few functions the web page and the demo call. Everything passes through memory: the
//! caller asks for room, writes its bytes, and reads the answer from the same place.
//!
//! `cargo build --release --lib --target wasm32-unknown-unknown` makes the program that is
//! kept as `app/proof/name_proof.wasm`.
use ark_bls12_381::{Bls12_381, Fr};
use ark_ff::PrimeField;
use ark_groth16::ProvingKey;
use ark_serialize::CanonicalDeserialize;
use ark_std::rand::{rngs::StdRng, SeedableRng};

use crate::*;

#[no_mangle]
pub extern "C" fn room(length: usize) -> *mut u8 {
    Box::leak(vec![0u8; length].into_boxed_slice()).as_mut_ptr()
}

/// # Safety
/// The place must come from `room`, with the same length, and be given back once.
#[no_mangle]
pub unsafe extern "C" fn give_back(place: *mut u8, length: usize) {
    drop(Box::from_raw(core::ptr::slice_from_raw_parts_mut(
        place, length,
    )));
}

unsafe fn keys(place: *const u8, count: usize) -> Vec<Key> {
    let bytes = core::slice::from_raw_parts(place, count * KEY_BYTES);
    let keys = bytes.chunks_exact(KEY_BYTES);
    keys.map(|key| key.try_into().unwrap()).collect()
}

/// Works out the tree of a list. Writes the root and then the tops of its branches to
/// `answer`, 32 bytes each, and returns how many numbers that were.
///
/// # Safety
/// `names` must point to `count` names, and `answer` to room for `most` numbers.
#[no_mangle]
pub unsafe extern "C" fn plant(
    names: *const u8,
    count: usize,
    answer: *mut u8,
    most: usize,
) -> usize {
    let Some(tree) = Tree::new(hasher(), keys(names, count)) else {
        return 0;
    };
    let numbers = core::iter::once(tree.root()).chain(tree.tops().iter().copied());
    let numbers: Vec<_> = numbers.collect();
    if numbers.len() > most {
        return 0;
    }
    for (place, number) in numbers.iter().enumerate() {
        answer
            .add(place * 32)
            .copy_from(bytes(*number).as_ptr(), 32);
    }
    numbers.len()
}

/// Writes the seal of a name to `answer`.
///
/// # Safety
/// `person` must point to a name, a secret and a wallet, and `answer` to 32 bytes.
#[no_mangle]
pub unsafe extern "C" fn seal_name(person: *const u8, answer: *mut u8) {
    let person = keys(person, 3);
    let seal = seal(&hasher(), &person[0], &person[1], &person[2]);
    answer.copy_from(bytes(seal).as_ptr(), 32);
}

/// Writes a proof to `answer`. Returns false if the name is on the list.
///
/// `seed` is 32 bytes of real randomness for this proof alone.
///
/// # Safety
/// Each place must hold what its name says, and `answer` needs room for 384 bytes.
#[no_mangle]
pub unsafe extern "C" fn prove_not_listed(
    proving_key: *const u8,
    key_length: usize,
    names: *const u8,
    count: usize,
    tops: *const u8,
    branches: usize,
    person: *const u8,
    seed: *const u8,
    answer: *mut u8,
) -> bool {
    let key = core::slice::from_raw_parts(proving_key, key_length);
    // The key comes with the page, so its points are not checked again.
    let Ok(key) = ProvingKey::<Bls12_381>::deserialize_uncompressed_unchecked(key) else {
        return false;
    };
    let tops = core::slice::from_raw_parts(tops, branches * 32);
    let tops = tops.chunks_exact(32).map(Fr::from_be_bytes_mod_order);
    let Some(tree) = Tree::with_tops(hasher(), keys(names, count), tops.collect()) else {
        return false;
    };
    let person = keys(person, 3);
    let seed: [u8; 32] = core::slice::from_raw_parts(seed, 32).try_into().unwrap();
    let mut random = StdRng::from_seed(seed);
    match prove(&key, &tree, &person[0], &person[1], &person[2], &mut random) {
        Some(proof) => {
            answer.copy_from(proof.as_ptr(), PROOF_BYTES);
            true
        }
        None => false,
    }
}
