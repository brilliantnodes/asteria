// What the price feeds say, by the same rules as in the fund (contracts/fund/src/feed.rs).
// The page needs them to show in advance whether a price counts.
import { ask, feedPrice, isFresh, node } from "./network.js";

const near = (price, reference, bps) => {
  const gap = price > reference ? price - reference : reference - price;
  return gap <= (reference * BigInt(bps)) / 10_000n;
};

/**
 * One asset's price, out of every feed's answer. The first feed counts unless its price has
 * stood still for too long. The others have to agree with it, or stand in for it.
 */
export function whatCounts([first, ...others], seen, terms, now) {
  const frozen = Boolean(first) && first.price === seen.price
    && BigInt(now) - seen.since > terms.price_max_still;
  const counts = frozen ? null : first;
  const agreed = !counts || others.every((other) => !other
    || near(other.price, counts.price, terms.tolerance_bps));
  const found = counts ?? others.find(Boolean) ?? null;
  return { price: agreed && found ? found.price : null, first, others, frozen, agreed };
}

/** What counts for each asset in a fund's terms at this moment. */
export async function pricesThatCount(terms, book) {
  const now = Number((await ask(() => node.getLatestLedger())).closeTime);
  const answer = async ({ feed, symbol }) => {
    const found = await feedPrice(feed, symbol).catch(() => null);
    return isFresh(found, terms.price_max_age, now) ? found : null;
  };
  return Promise.all(terms.assets.map(async ({ symbol, others }, i) => {
    const answers = await Promise.all([{ feed: terms.feed, symbol }, ...others].map(answer));
    return whatCounts(answers, book.seen[i], terms, now);
  }));
}
