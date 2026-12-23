//! Opening a fund: checking the terms, and testing that the share asset really does
//! refuse wallets nobody approved.
use soroban_sdk::{token::StellarAssetClient, BytesN, Env, Vec};

use crate::dealing;
use crate::errors::Error;
use crate::feed::FeedClient;
use crate::people;
use crate::store::{self, Key};
use crate::types::*;

const WHOLE: u32 = 10_000; // 100% in basis points
/// Most assets, payees or lists the terms may name, so that a NAV always fits in one
/// transaction.
const MOST: u32 = 8;
/// Longest any waiting time in the terms may be, so that no date can ever overflow.
const TEN_YEARS: u64 = 10 * 365 * 24 * 60 * 60;
/// Most decimals a price feed may have. Reflector has fourteen.
const MOST_DECIMALS: u32 = 18;

pub fn open(e: &Env, terms: Terms, roles: Roles) -> Result<(), Error> {
    if !are_sound(e, &terms) {
        return Err(Error::BadTerms);
    }
    let outsiders = [&terms.desk, &e.current_contract_address()];
    let clash = outsiders
        .iter()
        .any(|who| people::role_of(&roles, who).is_some());
    let paid = terms
        .payees
        .iter()
        .any(|who| people::role_of(&roles, &who).is_some());
    if clash || paid || !people::are_distinct(&roles) {
        return Err(Error::RolesNotDistinct);
    }
    let decimals = FeedClient::new(e, &terms.feed).decimals();
    if decimals > MOST_DECIMALS {
        return Err(Error::BadTerms);
    }
    take_over_share(e, &terms)?;

    let mut units = Vec::new(e);
    for _ in terms.assets.iter() {
        units.push_back(0);
    }
    let mut book = Book {
        cash: 0,
        waiting: 0,
        owed: 0,
        units,
        shares: 0,
        fees_due: 0,
        fees_until: e.ledger().timestamp(),
        net_assets: 0,
        spent: 0,
        open_period: 1,
        priced: 0,
        queue_from: 1,
        payments: 0,
        lists: 0,
        steps: 0,
        seal: BytesN::from_array(e, &[0; 32]),
    };
    store::put(e, &Key::FeedDecimals, &decimals);
    store::put(e, &Key::Terms, &terms);
    store::put(e, &Key::Roles, &roles);
    store::save(e, &Key::Period(1), &dealing::new_period(e, 1));
    let fund = e.current_contract_address();
    store::record(
        e,
        &mut book,
        &fund,
        "fund_opened",
        1,
        None,
        Some(terms.name),
    );
    Ok(())
}

fn are_sound(e: &Env, terms: &Terms) -> bool {
    let times = [
        terms.period,
        terms.price_max_age,
        terms.max_approval,
        terms.stall,
        terms.key_notice,
    ];
    let mut tokens = Vec::from_array(e, [terms.currency.clone(), terms.share.clone()]);
    let mut assets_differ = terms.currency != terms.share;
    for asset in terms.assets.iter() {
        assets_differ &= !tokens.contains(&asset.token);
        tokens.push_back(asset.token);
    }
    assets_differ
        && people::check_reason(&terms.name).is_ok()
        && times.iter().all(|time| (1..=TEN_YEARS).contains(time))
        && (1..=MOST).contains(&terms.assets.len())
        && (1..=MOST).contains(&terms.required_lists.len())
        && terms.payees.len() <= MOST
        && terms.first_price > 0
        && terms.min_subscription > 0
        && terms.gate_floor >= 0
        && terms.gate_max_wait > 0
        && terms.min_period <= terms.period
        && terms.tolerance_bps < WHOLE
        && (1..=WHOLE).contains(&terms.gate_bps)
        && (1..=WHOLE).contains(&terms.max_holding_bps)
        && terms.cost_cap_bps < WHOLE
        && terms.fee_bps < WHOLE
}

/// Checks that the fund administers its share asset, and tries the lock both ways.
///
/// A new address must start locked, which is how Stellar treats an asset whose issuer
/// requires authorization. And the lock must close again after it was opened, or the
/// officer could never freeze anyone.
fn take_over_share(e: &Env, terms: &Terms) -> Result<(), Error> {
    let fund = e.current_contract_address();
    let share = StellarAssetClient::new(e, &terms.share);
    if share.admin() != fund {
        return Err(Error::ShareNotOurs);
    }
    if share.authorized(&fund) || share.try_set_authorized(&fund, &false).is_err() {
        return Err(Error::ShareNotRestricted);
    }
    share.set_authorized(&fund, &true);
    Ok(())
}
