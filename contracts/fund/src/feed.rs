//! Reading the price feeds through SEP-40, the interface Reflector uses.
use soroban_sdk::{contractclient, contracttype, Address, Env, Symbol, Vec};

use crate::math::is_near;
use crate::store::{self, Key};
use crate::types::*;

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum FeedAsset {
    Stellar(Address),
    Other(Symbol),
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PriceData {
    pub price: i128,
    pub timestamp: u64,
}

#[allow(dead_code)]
#[contractclient(name = "FeedClient")]
pub trait Feed {
    fn decimals(e: Env) -> u32;
    fn lastprice(e: Env, asset: FeedAsset) -> Option<PriceData>;
}

/// A price that counts.
pub struct Live {
    pub price: i128,
    pub at: u64,
    /// Whether every feed of the asset stands behind it.
    pub by_all: bool,
}

/// The price of one asset that counts now, or nothing if the feeds are silent. The fund
/// remembers what it heard, so the book has to be saved afterwards.
pub fn live_price(e: &Env, terms: &Terms, book: &mut Book, asset: u32) -> Option<Live> {
    ask_all(e, terms, book, asset).0
}

/// Remembers a price that the fund has good reason to believe, and the moment it speaks of. New
/// prices are compared with the one remembered last.
pub fn trust(book: &mut Book, asset: u32, price: i128, at: u64) {
    let mut seen = book.seen.get_unchecked(asset);
    if at >= seen.trusted_at {
        seen.trusted = price;
        seen.trusted_at = at;
        book.seen.set(asset, seen);
    }
}

/// Remembers the prices of the day the fund opens, to have something to compare with from the
/// first trade on.
pub fn remember_first(e: &Env, terms: &Terms, book: &mut Book) {
    for asset in 0..terms.assets.len() {
        if let Some(live) = live_price(e, terms, book, asset).filter(|live| live.by_all) {
            trust(book, asset, live.price, e.ledger().timestamp());
        }
    }
}

/// Whether a price is near the one remembered last. A feed can be wrong for a moment, so a
/// price that has jumped needs a second look, and so does one with nothing to compare it to.
pub fn is_usual(e: &Env, terms: &Terms, price: i128, last: i128) -> bool {
    last > 0 && is_near(e, price, last, terms.silent_move_bps)
}

/// Asks every feed of an asset. Returns the price that counts, and each feed's own answer.
///
/// A feed counts unless its price is too old or has not moved for too long. The first one
/// that counts gives the price, and all the others that count have to agree with it. If any
/// feed is missing, the others cannot move the price far without it: it has to stay near the
/// one the fund remembers, as when all of them are silent.
///
/// The fund remembers a new price without a signature only if it is likely to be right: all of
/// an asset's feeds agree on it, or the only feed there is has moved a little. A number that is
/// far off, heard at the wrong moment, must not make it refuse honest prices later.
fn ask_all(e: &Env, terms: &Terms, book: &mut Book, asset: u32) -> (Option<Live>, Vec<i128>) {
    let AssetTerms {
        symbol, mut others, ..
    } = terms.assets.get_unchecked(asset);
    let feed = terms.feed.clone();
    others.push_front(Source { feed, symbol });
    let mut seen = book.seen.get_unchecked(asset);
    let now = e.ledger().timestamp();
    let mut found: Option<PriceData> = None;
    let (mut by_all, mut agreed) = (true, true);
    let mut answers = Vec::new(e);
    for (i, source) in others.iter().enumerate() {
        let mut heard = seen.heard.get_unchecked(i as u32);
        let answer = ask(e, terms, &source).filter(|answer| {
            if answer.price != heard.price {
                heard.price = answer.price;
                heard.since = now;
            }
            now - heard.since <= terms.price_max_still
        });
        seen.heard.set(i as u32, heard);
        answers.push_back(answer.as_ref().map_or(0, |answer| answer.price));
        by_all &= answer.is_some();
        match (&found, answer) {
            (Some(first), Some(other)) => {
                agreed &= is_near(e, other.price, first.price, terms.tolerance_bps);
            }
            (None, answer) => found = answer,
            _ => {}
        }
    }
    // If a feed was silent on the day the fund opened, there may be nothing to compare with yet.
    let last = seen.trusted;
    let usual = |price| is_usual(e, terms, price, last);
    let counts = found.filter(|found| agreed && (by_all || last == 0 || usual(found.price)));
    if let Some(found) = &counts {
        if by_all && (others.len() > 1 || usual(found.price)) {
            seen.trusted = found.price;
            seen.trusted_at = now;
        }
    }
    book.seen.set(asset, seen);
    let live = counts.map(|found| Live {
        price: found.price,
        at: found.timestamp,
        by_all,
    });
    (live, answers)
}

/// What the feeds say about every asset at the moment a period closes.
pub fn closing_prices(e: &Env, terms: &Terms, book: &mut Book) -> Vec<ClosingPrice> {
    let mut prices = Vec::new(e);
    for asset in 0..terms.assets.len() {
        let (counts, answers) = ask_all(e, terms, book, asset);
        prices.push_back(ClosingPrice {
            price: counts.as_ref().map_or(0, |found| found.price),
            at: counts.as_ref().map_or(0, |found| found.at),
            answers,
            trusted: book.seen.get_unchecked(asset).trusted,
        });
    }
    prices
}

/// Asks the feeds about every asset and remembers the answers.
///
/// The fund can only tell that a price stands still while it keeps listening, and between
/// two NAVs it hears nothing. So anyone may make it listen.
pub fn listen(e: &Env) -> Vec<LivePrice> {
    let terms = store::terms(e);
    let mut book = store::book(e);
    let mut heard = Vec::new(e);
    for asset in 0..terms.assets.len() {
        let (counts, answers) = ask_all(e, &terms, &mut book, asset);
        let price = counts.map_or(0, |found| found.price);
        heard.push_back(LivePrice { price, answers });
    }
    store::put(e, &Key::Book, &book);
    heard
}

/// One feed's latest price: nothing if it fails, does not know the asset, or gives a price
/// that makes no sense or is not of this moment. A feed that fails does not fail the fund.
fn ask(e: &Env, terms: &Terms, Source { feed, symbol }: &Source) -> Option<PriceData> {
    let answer = FeedClient::new(e, feed).try_lastprice(&FeedAsset::Other(symbol.clone()));
    let Ok(Ok(Some(found))) = answer else {
        return None;
    };
    let apart = found.timestamp.abs_diff(e.ledger().timestamp());
    (found.price > 0 && apart <= terms.price_max_age).then_some(found)
}

/// How many feed price units make one dollar.
pub fn scale(e: &Env) -> i128 {
    10i128.pow(store::feed_decimals(e))
}
