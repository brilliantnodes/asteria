// What the price feeds say, by the same rules as in the fund (contracts/fund/src/feed.rs).
// The page needs them to show in advance whether a price counts.
import { ask, feedPrice, isFresh, node } from "./network.js";

const near = (price, reference, bps) => {
  const gap = price > reference ? price - reference : reference - price;
  return gap <= (reference * BigInt(bps)) / 10_000n;
};

/**
 * One asset's price, out of every feed's answer. A feed counts unless its price has stood still
 * for too long. The first one that counts gives the price, and the others have to agree with it.
 * If one does not count, the others have to stay near the last price the fund remembers.
 * `answers` holds each feed's price, or null where it does not count. `seen` is what the fund
 * remembers of the asset.
 */
export function whatCounts(found, seen, terms, now) {
  const isFrozen = (answer, i) => Boolean(answer) && answer.price === seen?.heard[i].price
    && BigInt(now) - seen.heard[i].since > terms.price_max_still;
  const answers = found.map((answer, i) => (answer && !isFrozen(answer, i) ? answer.price : null));
  const first = answers.find((price) => price !== null) ?? null;
  const agreed = answers.every((price) => price === null || near(price, first, terms.tolerance_bps));
  const last = seen?.trusted ?? 0n;
  const tooFar = first !== null && answers.includes(null) && last > 0n
    && !near(first, last, terms.silent_move_bps);
  return { price: agreed && !tooFar ? first : null, answers, agreed, tooFar, frozen: found.some(isFrozen) };
}

/** What counts for each asset in a fund's terms at this moment. A new fund has no book yet. */
export async function pricesThatCount(terms, book) {
  const now = Number((await ask(() => node.getLatestLedger())).closeTime);
  const answer = async ({ feed, symbol }) => {
    const found = await feedPrice(feed, symbol).catch(() => null);
    return isFresh(found, terms.price_max_age, now) ? found : null;
  };
  return Promise.all(terms.assets.map(async ({ symbol, others }, i) => {
    const answers = await Promise.all([{ feed: terms.feed, symbol }, ...others].map(answer));
    return whatCounts(answers, book?.seen[i], terms, now);
  }));
}

const ONE_DOLLAR = 10n ** 14n; // in the feed's fourteen decimals

/**
 * The prices of the moment a period closed, which its NAV has to use. Where no feed counted then,
 * it is the last price that the fund remembers.
 */
export const closingPrices = ({ prices }) => prices.map(({ price, trusted }) => price || trusted || ONE_DOLLAR);

/**
 * Whether the fund makes a trade at once, without the reviewer. The manager's price has to be near
 * the live one, and the live one near the last that the fund remembers.
 */
export const isOrdinary = (terms, seen, price, live) => near(price, live, terms.tolerance_bps)
  && seen.trusted > 0n && near(live, seen.trusted, terms.silent_move_bps);

/** The price that counts for every asset. Says so if one is missing. */
export async function livePrices(terms, book) {
  const found = await pricesThatCount(terms, book);
  const silent = terms.assets.find((_, i) => found[i].price === null);
  if (silent) {
    throw new Error(`There is no live price for ${silent.symbol} at the moment, and the fund does not invest without one. Try again later.`);
  }
  return found.map(({ price }) => price);
}
