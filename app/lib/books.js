// What a fund's administrator keeps: the price of every period, who holds what, and each investor's account,
// and what a manager looks back on: every trade and payment. All of it comes from the same replay of the ledger as the statements, so they agree with the contract.
import { UNIT } from "./network.js";
import { FUND, movedOutside, play } from "./statements.js";

const sum = (lines) => lines.reduce((total, { money }) => total + money, 0n);
const cameIn = (lines) => sum(lines.filter(({ what }) => what === "bought"));
const wentOut = (lines) => sum(lines.filter(({ what }) => what !== "bought"));

/** What an order has brought so far. A redemption behind the gate can be paid in parts, at several prices. */
function dealt(note, lines) {
  const mine = lines.filter(({ number }) => number === note.number);
  const shares = mine.reduce((total, line) => total + line.shares, 0n);
  const money = sum(mine);
  const many = shares < 0n ? -shares : shares;
  return { note, money, shares: many, price: many > 0n ? (money * UNIT) / many : null };
}

export function booksOf(ledger) {
  const accounts = play(ledger);
  const fund = accounts.get(FUND);
  const ends = ledger.navs.map(({ closed_at: at }) => Number(at));

  // Each line stands after the period's orders. An exit in kind counts in the period it happened in.
  const periods = ledger.navs.map((nav, i) => {
    const lines = fund.lines.filter(({ at, period }) => (period
      ? period === nav.period
      : at > (ends[i - 1] ?? 0) && at <= ends[i]));
    const { shares, value } = fund.points.findLast(({ at }) => at <= ends[i]);
    return {
      period: nav.period, at: ends[i], price: nav.share_price, before: ledger.navs[i - 1]?.share_price ?? null,
      cameIn: cameIn(lines), wentOut: wentOut(lines), shares, value,
    };
  });

  const investors = [...accounts].filter(([who]) => who !== FUND).map(([wallet, account]) => {
    const { shares, lines, waits } = account;
    const [value, paidIn, paidOut] = [(shares * ledger.book.net_assets) / (ledger.book.shares || 1n), cameIn(lines), wentOut(lines)];
    return {
      wallet, shares, value, cameIn: paidIn, wentOut: paidOut, waits: sum(waits), gain: value + paidOut - paidIn,
      outside: movedOutside(ledger, wallet, account),
      orders: ledger.notes.filter(({ investor }) => investor === wallet).map((note) => dealt(note, lines)),
    };
  });
  return { periods, investors, shares: ledger.book.shares, value: ledger.book.net_assets };
}

const PROPOSED = 0;

/** How far a price is from the live one, in hundredths of a percent. Minus means below it. */
export const deviation = (price, live) => (live > 0n ? Number(((price - live) * 1_000_000n) / live) / 100 : null);

/**
 * Everything that changed what the fund owns, apart from investors' dollars, oldest first: trades, fees,
 * bills, and assets that left with an investor who took a slice in kind.
 */
export function tradesOf(ledger) {
  const signed = ledger.payments.map((payment, i) => {
    const { purpose: { tag, values = [] }, amount, received, status, proposed_at, finished_at, live_price: live } = payment;
    const isTrade = tag === "Buy" || tag === "Sell";
    const paid = received > 0n;
    const [units, money] = tag === "Buy" ? [paid ? received : null, amount]
      : tag === "Sell" ? [amount, paid ? received : null] : [null, amount];
    return {
      number: i + 1, tag, status, units, money, asset: isTrade ? values[0] : null,
      asked: isTrade ? values[1] : null, live: isTrade ? live : null, off: isTrade ? deviation(values[1], live) : null,
      at: Number(status === PROPOSED ? proposed_at : finished_at),
      price: paid ? (money * UNIT) / units : null,
    };
  });
  const left = ledger.steps.filter(({ what }) => what === "left_in_kind").flatMap(({ at, wallet, number }) =>
    ledger.notes.find((note) => note.investor === wallet && note.number === number).order.in_kind[0].units
      .map((units, asset) => ({ number, wallet, tag: "InKind", asset, units, money: null, price: null, at: Number(at) }))
      .filter(({ units }) => units > 0n));
  return [...signed, ...left].sort((a, b) => a.at - b.at);
}

/** A part of the whole in tenths of a percent, for people to read. */
export const shareOfAll = (some, all) => (all > 0n ? `${(Number((some * 10_000n) / all) / 100).toFixed(1)}%` : "–");

/** Whether a step is an investor's own business: what they did, what was done for them, and every approved NAV. */
export const concerns = (investor, { who, wallet, what }) => who === investor || wallet === investor || what === "nav_approved";
