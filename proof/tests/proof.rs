//! What can be proved, and what cannot.
use ark_bls12_381::{Bls12_381, Fr};
use ark_groth16::{Groth16, PreparedVerifyingKey, Proof, ProvingKey};
use ark_relations::gr1cs::{ConstraintSynthesizer, ConstraintSystem};
use ark_serialize::CanonicalDeserialize;
use ark_snark::SNARK;
use name_proof::{hasher, number, prove, seal, Key, NotListed, Tree};
use rand_core::OsRng;
use std::sync::OnceLock;

type Curve = Groth16<Bls12_381>;

fn key(n: u32) -> Key {
    let mut key = [0; 31];
    key[..4].copy_from_slice(&n.to_be_bytes());
    key[30] = 7;
    key
}

/// Names 10, 20, 30 and so on.
fn list() -> Tree {
    Tree::new(hasher(), (1..=100).map(|n| key(n * 10)).collect()).unwrap()
}

fn setup() -> &'static (ProvingKey<Bls12_381>, PreparedVerifyingKey<Bls12_381>) {
    static KEYS: OnceLock<(ProvingKey<Bls12_381>, PreparedVerifyingKey<Bls12_381>)> =
        OnceLock::new();
    KEYS.get_or_init(|| {
        let blank = NotListed::blank(hasher());
        let (long, short) = Curve::circuit_specific_setup(blank, &mut OsRng).unwrap();
        (long, Curve::process_vk(&short).unwrap())
    })
}

/// The equations with these values, whether they fit or not.
fn attempt(tree: &Tree, name: u32, gap_of: u32) -> NotListed {
    let (secret, wallet) = (key(1), key(2));
    NotListed {
        hasher: hasher(),
        seal: Some(seal(&tree.hasher, &key(name), &secret, &wallet)),
        root: Some(tree.root()),
        wallet: Some(number(&wallet)),
        name: Some(number(&key(name))),
        secret: Some(number(&secret)),
        gap: tree.gap(&key(gap_of)),
    }
}

fn holds(circuit: NotListed) -> bool {
    let cs = ConstraintSystem::<Fr>::new_ref();
    circuit.generate_constraints(cs.clone()).unwrap();
    cs.is_satisfied().unwrap()
}

#[test]
fn a_name_that_is_missing_can_be_proved_missing() {
    let (tree, (long, short)) = (list(), setup());
    let (secret, wallet) = (key(1), key(2));
    // Between two names, before the first and after the last.
    for name in [55, 3, 5_000] {
        let proof = prove(long, &tree, &key(name), &secret, &wallet, &mut OsRng).unwrap();
        let proof = Proof::deserialize_uncompressed(&proof[..]).unwrap();
        let public = |name: u32, wallet: &Key, root: Fr| {
            [
                seal(&tree.hasher, &key(name), &secret, wallet),
                root,
                number(wallet),
            ]
        };
        let check = |public: [Fr; 3]| Curve::verify_with_processed_vk(short, &public, &proof);
        assert!(check(public(name, &wallet, tree.root())).unwrap());
        // It says nothing about another name, another wallet or another list.
        assert!(!check(public(name + 1, &wallet, tree.root())).unwrap());
        assert!(!check(public(name, &key(3), tree.root())).unwrap());
        let mut wallet_only = public(name, &wallet, tree.root());
        wallet_only[2] = number(&key(3));
        assert!(!check(wallet_only).unwrap());
        assert!(!check(public(name, &wallet, tree.root() + Fr::from(1))).unwrap());
    }
}

#[test]
fn a_listed_name_has_no_proof() {
    let tree = list();
    for name in [10, 500, 1_000] {
        assert!(tree.gap(&key(name)).is_none());
        // Neither side of the name will do.
        assert!(!holds(attempt(&tree, name, name - 1)));
        assert!(!holds(attempt(&tree, name, name + 1)));
    }
}

#[test]
fn a_gap_must_be_the_right_one_and_real() {
    let tree = list();
    assert!(holds(attempt(&tree, 55, 55)));
    assert!(!holds(attempt(&tree, 55, 65)));
    // A gap that was made up is not in the tree.
    let mut made_up = attempt(&tree, 50, 55);
    let gap = made_up.gap.as_mut().unwrap();
    gap.below = number(&key(45));
    assert!(!holds(made_up));
}

#[test]
fn an_empty_place_in_the_tree_is_not_a_gap() {
    let tree = list();
    let mut empty = attempt(&tree, 55, 55);
    let gap = empty.gap.as_mut().unwrap();
    gap.below = Fr::from(0);
    gap.path = tree.gap(&key(5_000)).unwrap().path;
    assert!(!holds(empty));
}

#[test]
fn one_more_name_changes_the_root() {
    let names = |last: u32| (1..=last).map(key).collect();
    let root = |last| Tree::new(hasher(), names(last)).unwrap().root();
    assert_ne!(root(8), root(9));
    // The order in which the names come does not matter.
    let turned = names(9).into_iter().rev().collect();
    assert_eq!(Tree::new(hasher(), turned).unwrap().root(), root(9));
}

#[test]
fn the_size_of_the_statement() {
    let cs = ConstraintSystem::<Fr>::new_ref();
    attempt(&list(), 55, 55)
        .generate_constraints(cs.clone())
        .unwrap();
    println!("{} equations", cs.num_constraints());
    assert!(cs.num_constraints() < 8_000);
}

#[test]
fn one_branch_is_enough_to_find_the_way() {
    let names: Vec<Key> = (1..=1_500).map(|n| key(n * 10)).collect();
    let whole = Tree::new(hasher(), names.clone()).unwrap();
    assert_eq!(whole.tops().len(), 3);
    let part = Tree::with_tops(hasher(), names, whole.tops().to_vec()).unwrap();
    assert_eq!(part.root(), whole.root());
    for name in [5, 5_115, 5_125, 14_995, 20_000] {
        assert!(holds(attempt(&part, name, name)), "{name}");
    }
}
