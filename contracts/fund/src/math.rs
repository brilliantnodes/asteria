//! Whole-number arithmetic. Every division rounds down, in favour of those who stay.
use soroban_sdk::{Env, I256};

/// Decimals of a Stellar asset.
pub const DECIMALS: u32 = 7;
/// One whole token, share or dollar.
pub const UNIT: i128 = 10i128.pow(DECIMALS);
const BPS: i128 = 10_000;
const YEAR: i128 = 365 * 24 * 60 * 60;

/// `a * b / c`, rounded down. Uses 256 bits when 128 are not enough for the product.
pub fn mul_div(e: &Env, a: i128, b: i128, c: i128) -> i128 {
    if let Some(product) = a.checked_mul(b) {
        return product / c;
    }
    let wide = |n: i128| I256::from_i128(e, n);
    wide(a)
        .mul(&wide(b))
        .div(&wide(c))
        .to_i128()
        .expect("result does not fit in 128 bits")
}

/// The same, rounded up: for what the fund is owed. None of the three may be negative.
pub fn mul_div_up(e: &Env, a: i128, b: i128, c: i128) -> i128 {
    let down = mul_div(e, a, b, c);
    let exact = match a.checked_mul(b) {
        Some(product) => product % c == 0,
        None => false,
    };
    down + !exact as i128
}

pub fn part(e: &Env, amount: i128, bps: u32) -> i128 {
    mul_div(e, amount, bps as i128, BPS)
}

/// A yearly fee earned on `amount` over `seconds`.
pub fn yearly(e: &Env, amount: i128, bps: u32, seconds: u64) -> i128 {
    mul_div(e, amount, bps as i128 * seconds as i128, BPS * YEAR)
}

/// True when `price` is within `bps` of `reference`.
pub fn is_near(e: &Env, price: i128, reference: i128, bps: u32) -> bool {
    (price - reference).abs() <= part(e, reference, bps)
}
