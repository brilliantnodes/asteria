// The net asset value of a closed period, worked out as the contract does it, so that the page can
// show it before anybody proposes it (contracts/fund/src/nav.rs).
import { UNIT } from "./network.js";

const FEED_UNIT = 10n ** 14n;
const YEAR = 365n * 86_400n;

/** `closing` is what the fund stored when the period closed, and `prices` has one for each asset. */
export function navOf(closing, { terms, book }, prices) {
  const lines = closing.units.map((units, i) => ({
    symbol: terms.assets[i].symbol, units, price: prices[i], feed_price: closing.prices[i].price,
    value: (units * prices[i]) / FEED_UNIT,
  }));
  const gross = lines.reduce((sum, { value }) => sum + value, closing.cash);
  const earning = gross > closing.fees_due ? gross - closing.fees_due : 0n;
  const fee = (earning * BigInt(terms.fee_bps) * (closing.at - book.fees_until)) / (10_000n * YEAR);
  const owed = closing.fees_due + fee;
  const nav = gross - owed;
  return {
    period: closing.period, closed_at: closing.at, lines, cash: closing.cash, fee, fees_due: owed, nav, shares: closing.shares,
    share_price: closing.shares > 0n ? (nav * UNIT) / closing.shares : terms.first_price,
  };
}

/**
 * What a period's orders will do to the fund at this NAV: new money and the shares for it, and the
 * shares handed in with what they are worth. The gate can pay those out over several periods.
 */
export function ordersAt({ nav, shares }, { subscribed, redeeming }, { first_price: first }) {
  return {
    money: subscribed, issued: shares > 0n ? (subscribed * shares) / nav : (subscribed * UNIT) / first,
    leaving: redeeming, worth: shares > 0n ? (redeeming * nav) / shares : 0n,
  };
}

/** Whether the prices of a close are too old to sign, so that the administrator has to close again. */
export const isTooOld = (closing, terms, now) => BigInt(now) >= closing.at + terms.sign_within;
