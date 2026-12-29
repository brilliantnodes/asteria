// The figures of a monthly factsheet, from the same replay as the statements: the last NAV of the
// month, the fund's size, how the share price moved after all costs, and what the fund held.
import { FUND, spansOf, statementOf } from "./statements.js";

const YEAR = 365.25 * 86_400;
const ratio = (last, first) => Number(last) / Number(first) - 1;

/** The months that have a NAV, newest first. */
export const factsheetMonths = (ledger, now) => spansOf(ledger, now).months
  .filter(({ from, to }) => ledger.navs.some(({ closed_at: at }) => Number(at) >= from && Number(at) < to));

export function factsheetOf(ledger, accounts, month) {
  const { navs, terms } = ledger;
  const fund = accounts.get(FUND);
  const known = navs.filter(({ closed_at: at }) => Number(at) < month.to);
  const nav = known.at(-1);
  const at = Number(nav.closed_at);
  // The price before a moment: the last NAV, or the first price of the terms.
  const before = (moment) => known.findLast(({ closed_at }) => Number(closed_at) < moment)?.share_price ?? terms.first_price;
  const started = Number(navs[0].closed_at);
  const since = ratio(nav.share_price, terms.first_price);
  const years = (at - started) / YEAR;
  const { shares, value: size } = fund.points.findLast((point) => point.at <= at);
  const assets = nav.lines.map(({ value }) => value);
  const lastYear = statementOf(fund, { from: at - Math.round(YEAR), to: at + 1 });
  const months = spansOf(ledger, month.to - 1).months.reverse()
    .filter(({ from, to }) => known.some(({ closed_at }) => Number(closed_at) >= from && Number(closed_at) < to))
    .slice(-12)
    .map(({ id, name, from, to }) => ({ id, name, change: ratio(known.findLast(({ closed_at }) => Number(closed_at) < to).share_price, before(from)) }));
  return {
    nav, at, started, shares, size,
    month: ratio(nav.share_price, before(month.from)),
    year: ratio(nav.share_price, before(Date.UTC(month.year, 0) / 1000)),
    since, years,
    // A yearly rate from less than one year would promise more than anybody knows.
    aYear: years >= 1 ? (1 + since) ** (1 / years) - 1 : null,
    lastYear: years >= 1 ? ratio(nav.share_price, before(at - YEAR + 1)) : null,
    mix: [size - assets.reduce((total, value) => total + value, 0n), ...assets],
    fees: lastYear.fees, expenses: lastYear.expenses,
    prices: known.map(({ period, closed_at, share_price: price }) => ({ name: `Period ${period}`, at: Number(closed_at), price })),
    months,
  };
}
