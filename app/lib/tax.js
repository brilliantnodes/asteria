// What an investor needs for a tax return: every sale with what those shares had cost, by the
// rule "first in, first out", and what was left at the end of the year.
//
// The fund knows prices and dates, and nothing about the investor's tax. So this is information
// for whoever fills in the forms, and no advice.
import { statementOf } from "./statements.js";

const DAY = 86_400;
const midnight = (seconds) => Math.floor(seconds / DAY) * DAY;
const sum = (rows, field) => rows.reduce((total, row) => total + row[field], 0n);

/**
 * Whether shares were held for more than one year. The IRS counts from the day after they were
 * bought, up to and including the day they were sold.
 */
export function isLongTerm(bought, sold) {
  const date = new Date(midnight(bought) * 1000);
  const anniversary = Date.UTC(date.getUTCFullYear() + 1, date.getUTCMonth(), date.getUTCDate()) / 1000;
  return midnight(sold) > anniversary;
}

/**
 * Goes through a holding's purchases and sales, oldest first. Each sale uses up the oldest shares,
 * so one redemption can end several purchases, and then it has several rows.
 */
export function lotsOf({ lines }) {
  const open = [];
  const sales = [];
  for (const { at, what, shares, money, number } of lines) {
    if (what === "bought") {
      open.push({ bought: at, order: number, shares, cost: money });
      continue;
    }
    let [left, proceeds] = [-shares, money];
    while (left > 0n) {
      const lot = open[0];
      if (!lot) throw new Error("More shares were sold than bought through the fund.");
      const taken = lot.shares < left ? lot.shares : left;
      // The last piece takes what rounding left, so the rows add up to the order.
      const cost = taken === lot.shares ? lot.cost : (lot.cost * taken) / lot.shares;
      const part = taken === left ? proceeds : (proceeds * taken) / left;
      sales.push({
        bought: lot.bought, sold: at, shares: taken, proceeds: part, cost, gain: part - cost,
        long: isLongTerm(lot.bought, at), inKind: what === "in_kind", order: number,
      });
      lot.shares -= taken;
      lot.cost -= cost;
      if (lot.shares === 0n) open.shift();
      left -= taken;
      proceeds -= part;
    }
  }
  return { sales, open };
}

const totalOf = (sales) => ({
  proceeds: sum(sales, "proceeds"), cost: sum(sales, "cost"), gain: sum(sales, "gain"), count: sales.length,
});

/** One calendar year of a holding. `span` is that year, up to now if it is still running. */
export function taxYearOf(account, span) {
  const { from, to } = span;
  const { sales } = lotsOf(account);
  const { open } = lotsOf({ lines: account.lines.filter(({ at }) => at < to) });
  const own = sales.filter(({ sold }) => sold >= from && sold < to);
  const [short, long] = [own.filter((sale) => !sale.long), own.filter((sale) => sale.long)];
  const it = statementOf(account, span);
  const inside = account.points.filter(({ at }) => at >= from && at < to);
  const highest = [it.opening, ...inside].reduce((most, point) => (point.value > most.value ? point : most));
  return {
    sales: own, short, long, totals: { short: totalOf(short), long: totalOf(long), all: totalOf(own) },
    open, cost: sum(open, "cost"),
    closing: it.closing, highest, paidIn: it.paidIn, paidOut: it.paidOut, fees: it.fees, expenses: it.expenses,
  };
}
