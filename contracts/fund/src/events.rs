use soroban_sdk::{contractevent, Address, Symbol};

use crate::types::Step;

/// Published for every step the fund records.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Recorded {
    #[topic]
    pub what: Symbol,
    #[topic]
    pub who: Address,
    pub step: Step,
}
