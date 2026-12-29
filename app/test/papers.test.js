// The factsheet and the portfolio, worked out for a real fund and set against its own books.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { readAuditFile } from "../lib/audit.js";
import { factsheetMonths, factsheetOf } from "../lib/factsheet.js";
import { navOf } from "../lib/nav.js";
import { portfolioOf } from "../lib/portfolio.js";
import { FUND, play } from "../lib/statements.js";

const real = readAuditFile(readFileSync(new URL("files/eight-periods.json", import.meta.url), "utf8"));
const now = Number(real.steps.at(-1).at) + 1;
const last = real.navs.at(-1);
const CLOSE = 1_000n; // a hundredth of a cent

test("the page works out the same NAV as the contract, from the same close", () => {
  for (const nav of real.navs) {
    const before = real.navs.find(({ period }) => period === nav.period - 1);
    const closing = {
      period: nav.period, at: nav.closed_at, cash: nav.cash, shares: nav.shares, units: nav.lines.map(({ units }) => units),
      // What was owed before is what the contract says, less this period's own fee.
      fees_due: nav.fees_due - nav.fee, prices: nav.lines.map(({ feed_price: price }) => ({ price })),
    };
    const view = { terms: real.terms, book: { fees_until: before ? before.closed_at : real.steps[0].at } };
    const worked = navOf(closing, view, nav.lines.map(({ price }) => price));
    for (const field of ["fee", "fees_due", "nav", "share_price"]) assert.equal(worked[field], nav[field], `period ${nav.period}: ${field}`);
  }
});

test("a factsheet has the last NAV of its month and what the fund held", () => {
  const [month] = factsheetMonths(real, now);
  const it = factsheetOf(real, play(real), month);
  assert.equal(it.nav.period, last.period);
  assert.equal(it.mix.reduce((all, one) => all + one, 0n), it.size);
  assert.equal(it.prices.length, real.navs.length);
  const change = Number(last.share_price) / Number(real.terms.first_price) - 1;
  assert.ok(Math.abs(it.since - change) < 1e-12);
  assert.equal(it.month, it.since); // the fund is younger than a month
  assert.equal(it.aYear, null); // and nobody works out a yearly rate from less than a year
  assert.equal(it.lastYear, null);
});

test("a month without a NAV has no factsheet", () => {
  assert.equal(factsheetMonths(real, now + 70 * 86_400).length, 1);
});

test("every investor's portfolio adds up to the fund", () => {
  const wallets = [...play(real).keys()].filter((who) => who !== FUND);
  const all = wallets.map((wallet) => portfolioOf(real, wallet, now));
  assert.equal(all.reduce((total, { shares }) => total + shares, 0n), real.book.shares);
  for (const it of all) {
    assert.equal(it.nav.price, last.share_price);
    // Every sale and every NAV is rounded to a ten-millionth of a dollar.
    const same = (gain) => assert.ok(gain - it.gain >= -CLOSE && gain - it.gain <= CLOSE, `${it.wallet}: ${gain} and ${it.gain}`);
    same(it.realised + it.unrealised);
    same(it.year.gain);
  }
  assert.equal(portfolioOf(real, "somebody else", now), null);
});
