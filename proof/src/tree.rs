//! A sanctions list as a tree of the gaps between its names.
use ark_bls12_381::Fr;
use ark_crypto_primitives::sponge::poseidon::PoseidonConfig;
use ark_ff::Zero;

use crate::{hash, number, Key, KEY_BYTES};

/// Levels of the tree: room for 131,072 gaps. The two official lists need about 48,000.
pub const DEPTH: usize = 17;

/// The tree is cut at this level into branches of 512 gaps. Whoever has the tops of all
/// branches needs to work out only one branch to find the way from a gap to the root.
const CUT: usize = 9;

pub struct Tree {
    pub hasher: PoseidonConfig<Fr>,
    /// The names in order, with the smallest and the largest number added at the ends.
    names: Vec<Key>,
    /// The top of each branch.
    tops: Vec<Fr>,
    /// The root of an empty tree of each height.
    empty: Vec<Fr>,
}

/// One gap, and the way from it to the root.
#[derive(Clone)]
pub struct Gap {
    pub below: Fr,
    pub above: Fr,
    /// For each level, the neighbour, and whether our side is the right one.
    pub path: Vec<(Fr, bool)>,
}

impl Tree {
    /// Works out the whole tree. Returns nothing if the list has more names than it can hold.
    pub fn new(hasher: PoseidonConfig<Fr>, names: Vec<Key>) -> Option<Tree> {
        let mut tree = Tree::with_tops(hasher, names, Vec::new())?;
        let branches = (tree.names.len() - 1).div_ceil(1 << CUT);
        tree.tops = (0..branches)
            .map(|branch| tree.climb(tree.leaves(branch), 0, CUT)[CUT][0])
            .collect();
        Some(tree)
    }

    /// Takes the tops of the branches as given. If they are wrong, no proof made from this
    /// tree will hold.
    pub fn with_tops(
        hasher: PoseidonConfig<Fr>,
        mut names: Vec<Key>,
        tops: Vec<Fr>,
    ) -> Option<Tree> {
        names.push([0; KEY_BYTES]);
        names.push([u8::MAX; KEY_BYTES]);
        names.sort_unstable();
        names.dedup();
        if names.len() - 1 > 1 << DEPTH {
            return None;
        }
        let mut empty = vec![Fr::zero()];
        for height in 0..DEPTH {
            empty.push(hash(&hasher, &[empty[height], empty[height]]));
        }
        Some(Tree {
            hasher,
            names,
            tops,
            empty,
        })
    }

    pub fn tops(&self) -> &[Fr] {
        &self.tops
    }

    pub fn root(&self) -> Fr {
        self.climb(self.tops.clone(), CUT, DEPTH)[DEPTH - CUT][0]
    }

    /// The gap a name falls into, or nothing if the name is on the list.
    pub fn gap(&self, name: &Key) -> Option<Gap> {
        let after = self.names.binary_search(name).err()?;
        let place = after - 1;
        let branch = self.climb(self.leaves(place >> CUT), 0, CUT);
        let above = self.climb(self.tops.clone(), CUT, DEPTH);
        let inside = place % (1 << CUT);
        let mut path = Vec::with_capacity(DEPTH);
        for (height, empty) in self.empty.iter().enumerate().take(DEPTH) {
            let (level, place) = match height.checked_sub(CUT) {
                None => (&branch[height], inside >> height),
                Some(higher) => (&above[higher], place >> height),
            };
            let neighbour = level.get(place ^ 1).unwrap_or(empty);
            path.push((*neighbour, place % 2 == 1));
        }
        Some(Gap {
            below: number(&self.names[after - 1]),
            above: number(&self.names[after]),
            path,
        })
    }

    /// The gaps of one branch, hashed.
    fn leaves(&self, branch: usize) -> Vec<Fr> {
        let gaps = self.names.windows(2).skip(branch << CUT).take(1 << CUT);
        gaps.map(|pair| hash(&self.hasher, &[number(&pair[0]), number(&pair[1])]))
            .collect()
    }

    /// All levels from one height to another. Every pair becomes one node of the next level.
    fn climb(&self, bottom: Vec<Fr>, from: usize, to: usize) -> Vec<Vec<Fr>> {
        let mut levels = vec![bottom];
        for height in from..to {
            let pairs = levels[height - from].chunks(2);
            let node = |pair: &[Fr]| {
                let right = pair.get(1).unwrap_or(&self.empty[height]);
                hash(&self.hasher, &[pair[0], *right])
            };
            let next = pairs.map(node).collect();
            levels.push(next);
        }
        levels
    }
}
