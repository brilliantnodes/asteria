//! Makes the two keys of the proof: a long one to prove with and a short one to check with.
//!
//! The random numbers used here must be forgotten: whoever knew them could prove anything.
//! They exist only while this program runs. A fund with real money should repeat this step
//! with several people, so that one honest person among them is enough.
use ark_bls12_381::Bls12_381;
use ark_groth16::Groth16;
use ark_serialize::CanonicalSerialize;
use ark_snark::SNARK;
use name_proof::{hasher, NotListed};
use rand_core::OsRng;

fn main() {
    let mut names = std::env::args().skip(1);
    let (Some(proving), Some(checking)) = (names.next(), names.next()) else {
        panic!("say where to write the proving key and the checking key");
    };
    let circuit = NotListed::blank(hasher());
    let (long, short) = Groth16::<Bls12_381>::circuit_specific_setup(circuit, &mut OsRng)
        .expect("the equations are fixed");

    let mut bytes = Vec::new();
    long.serialize_uncompressed(&mut bytes).unwrap();
    std::fs::write(&proving, &bytes).unwrap();
    println!("{proving}: {} bytes", bytes.len());

    // Without the lengths, so the contract can cut it into points.
    let mut bytes = Vec::new();
    short.alpha_g1.serialize_uncompressed(&mut bytes).unwrap();
    short.beta_g2.serialize_uncompressed(&mut bytes).unwrap();
    short.gamma_g2.serialize_uncompressed(&mut bytes).unwrap();
    short.delta_g2.serialize_uncompressed(&mut bytes).unwrap();
    for point in &short.gamma_abc_g1 {
        point.serialize_uncompressed(&mut bytes).unwrap();
    }
    std::fs::write(&checking, &bytes).unwrap();
    println!("{checking}: {} bytes", bytes.len());
}
