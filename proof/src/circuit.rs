//! The statement that is proved, as equations.
use ark_bls12_381::Fr;
use ark_crypto_primitives::crh::poseidon::constraints::{CRHGadget, CRHParametersVar};
use ark_crypto_primitives::crh::CRHSchemeGadget;
use ark_crypto_primitives::sponge::poseidon::PoseidonConfig;
use ark_ff::One;
use ark_r1cs_std::boolean::Boolean;
use ark_r1cs_std::fields::fp::FpVar;
use ark_r1cs_std::prelude::*;
use ark_relations::gr1cs::{ConstraintSynthesizer, ConstraintSystemRef, Namespace, SynthesisError};

use crate::tree::{Gap, DEPTH};
use crate::KEY_BYTES;

/// "I know a name and a secret that give this seal for this wallet, and the name lies in a
/// gap of the list with this root."
///
/// The seal, the root and the wallet are public, in this order. Everything else is secret.
/// The values are missing while the keys are made.
#[derive(Clone)]
pub struct NotListed {
    pub hasher: PoseidonConfig<Fr>,
    pub seal: Option<Fr>,
    pub root: Option<Fr>,
    pub wallet: Option<Fr>,
    pub name: Option<Fr>,
    pub secret: Option<Fr>,
    pub gap: Option<Gap>,
}

type Number = FpVar<Fr>;

impl NotListed {
    /// The equations without the values.
    pub fn blank(hasher: PoseidonConfig<Fr>) -> NotListed {
        NotListed {
            hasher,
            seal: None,
            root: None,
            wallet: None,
            name: None,
            secret: None,
            gap: None,
        }
    }
}

fn known<T>(value: Option<T>) -> Result<T, SynthesisError> {
    value.ok_or(SynthesisError::AssignmentMissing)
}

impl ConstraintSynthesizer<Fr> for NotListed {
    fn generate_constraints(self, cs: ConstraintSystemRef<Fr>) -> Result<(), SynthesisError> {
        let public = |value: Option<Fr>| Number::new_input(cs.clone(), || known(value));
        let secret = |value: Option<Fr>| Number::new_witness(cs.clone(), || known(value));
        let seal = public(self.seal)?;
        let root = public(self.root)?;
        let wallet = public(self.wallet)?;

        let hasher = CRHParametersVar::new_constant(cs.clone(), &self.hasher)?;
        let hash = |parts: &[Number]| CRHGadget::<Fr>::evaluate(&hasher, parts);

        // The seal holds this name, for this wallet.
        let name = secret(self.name)?;
        hash(&[name.clone(), secret(self.secret)?, wallet])?.enforce_equal(&seal)?;

        // The name lies strictly between the two ends of the gap.
        let gap = self.gap;
        let below = secret(gap.as_ref().map(|gap| gap.below))?;
        let above = secret(gap.as_ref().map(|gap| gap.above))?;
        enforce_less(cs.clone(), &below, &name)?;
        enforce_less(cs.clone(), &name, &above)?;

        // The gap belongs to the list.
        let mut node = hash(&[below, above])?;
        for height in 0..DEPTH {
            let step = gap.as_ref().map(|gap| gap.path[height]);
            let neighbour = secret(step.map(|(neighbour, _)| neighbour))?;
            let right = Boolean::new_witness(cs.clone(), || known(step.map(|(_, right)| right)))?;
            let first = right.select(&neighbour, &node)?;
            let second = right.select(&node, &neighbour)?;
            node = hash(&[first, second])?;
        }
        node.enforce_equal(&root)
    }
}

/// `small < large`, shown by writing `large - small - 1` with 248 bits.
///
/// The ends of a gap come from the tree and have at most 248 bits, and the field has 255. So a
/// difference below zero wraps around to a number that is far too long. The name needs no check
/// of its own: it is at most 248 bits away from one end.
fn enforce_less(
    cs: impl Into<Namespace<Fr>>,
    small: &Number,
    large: &Number,
) -> Result<(), SynthesisError> {
    let cs = cs.into().cs();
    let between = large - small - Fr::one();
    let value = between.value().ok();
    let mut sum = Number::zero();
    let mut weight = Fr::one();
    for place in 0..KEY_BYTES * 8 {
        let bit = Boolean::new_witness(cs.clone(), || {
            use ark_ff::{BigInteger, PrimeField};
            known(value.map(|value| value.into_bigint().get_bit(place)))
        })?;
        sum += Number::from(bit) * weight;
        weight += weight;
    }
    sum.enforce_equal(&between)
}
