// What the fund made or lost today, this month and this year, asset by asset, at live prices.
//
// A result starts from a moment with known prices. For a month or a year that is the last approved
// price before it began, and for today it is what the feed said at midnight. From there: what the
// fund owns now, less what it owned then, less what it bought, plus what it sold.
import { tradesOf } from "./books.js";
import { FUND, play } from "./statements.js";
import { UNIT } from "./network.js";

const FEED_UNIT = 10n ** 14n;
const PAID = 1;
const YEAR = 365 * 24 * 60 * 60;
const sum = (numbers) => numbers.reduce((total, n) => total + n, 0n);

/** When today, this month and this year began. Days begin at midnight UTC, as on the statements. */
export function beginnings(now) {
  const date = new Date(now * 1000);
  const [year, month] = [date.getUTCFullYear(), date.getUTCMonth()];
  return {
    day: Date.UTC(year, month, date.getUTCDate()) / 1000,
    month: Date.UTC(year, month) / 1000,
    year: Date.UTC(year, 0) / 1000,
  };
}

/** The last approved price before a moment, as a start. Null if the fund had none, so it began with nothing. */
export function lastPriceBefore({ navs }, moment) {
  const nav = navs.findLast(({ approved_at: at }) => Number(at) < moment);
  return nav ? { at: Number(nav.approved_at), prices: nav.lines.map(priceIn), sharePrice: nav.share_price } : null;
}
const priceIn = ({ price, feed_price: live }) => price || live;

/** The management fee earned up to any moment. It grows evenly between two prices. */
function feesUntil({ navs, book, terms }, gross, now) {
  const running = (gross > book.fees_due ? gross - book.fees_due : 0n) * BigInt(terms.fee_bps)
    * BigInt(Math.max(0, now - Number(book.fees_until))) / BigInt(10_000 * YEAR);
  const marks = [...navs.map(({ proposed_at: at, fee }) => ({ at: Number(at), fee })), { at: now, fee: running }];
  const earned = (moment) => sum(marks.map(({ at, fee }, i) => {
    const from = marks[i - 1]?.at ?? at;
    if (moment >= at) return fee;
    return moment <= from ? 0n : (fee * BigInt(moment - from)) / BigInt(at - from);
  }));
  return { running, earned };
}

/** The result from a start to now. `prices` are the live ones, in the feed's fourteen decimals. */
export function resultOf(ledger, { prices, now, start }) {
  const { book, terms, navs, payments } = ledger;
  const since = start?.at ?? 0;
  const worth = (units, price) => (units * price) / FEED_UNIT;
  const trades = tradesOf(ledger).filter(({ asset }) => asset !== null);
  const bought = ({ tag, units }) => (tag === "Buy" ? units ?? 0n : -(units ?? 0n));
  const done = trades.filter(({ tag, status }) => tag === "InKind" || status === PAID);

  const assets = book.units.map((held, i) => {
    const its = done.filter(({ asset }) => asset === i);
    const before = sum(its.filter(({ at }) => at <= since).map(bought));
    const paid = sum(its.filter(({ at }) => at > since).map(({ tag, money, units, at }) => {
      if (tag === "Buy") return money;
      // What an investor took in kind left at the prices of the last approved value.
      return tag === "Sell" ? -money : -worth(units, lastPriceBefore({ navs }, at)?.prices[i] ?? 0n);
    }));
    return worth(held, prices[i]) - (before > 0n ? worth(before, start.prices[i]) : 0n) - paid;
  });

  const gross = book.cash + sum(book.units.map((held, i) => worth(held, prices[i])));
  const { running, earned } = feesUntil(ledger, gross, now);
  const bills = sum(payments.filter(({ purpose, status, finished_at: at }) =>
    purpose.tag === "Expense" && status === PAID && Number(at) > since).map(({ amount }) => amount));
  const costs = earned(now) - earned(since) + bills;
  const total = sum(assets) - costs;

  // From the value now, back to the value of a share at the start.
  const value = gross - book.fees_due - running;
  const { lines, points } = play(ledger).get(FUND);
  const net = sum(lines.filter(({ at }) => at > since).map(({ what, money }) => (what === "bought" ? money : -money)));
  const shares = points.findLast(({ at }) => at <= since)?.shares ?? 0n;
  const first = start?.sharePrice ?? (shares > 0n ? ((value - total - net) * UNIT) / shares : terms.first_price);
  const sharePrice = book.shares > 0n ? (value * UNIT) / book.shares : null;
  return { assets, costs, total, value, sharePrice, change: sharePrice === null ? null : Number(sharePrice) / Number(first) - 1 };
}
