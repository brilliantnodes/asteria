import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { readAuditFile } from "../lib/audit.js";
import { beginnings, lastPriceBefore, resultOf } from "../lib/results.js";
import { FUND, play, statementOf } from "../lib/statements.js";

// The auditor's file of a real fund on the test network, looked at in the moment of its last price.
const real = readAuditFile(readFileSync(new URL("files/eight-periods.json", import.meta.url), "utf8"));
const last = real.navs.at(-1);
const now = Number(last.proposed_at);
const prices = last.lines.map(({ price }) => price);
const CENTS = 200_000n; // two of them: an exit in kind is counted at the prices before it
const apart = (a, b) => (a > b ? a - b : b - a);

test("the result agrees with the fund's own statement, from any period on", () => {
  const starts = [null, ...real.navs.slice(0, -1).map(({ approved_at: at }) => lastPriceBefore(real, Number(at) + 1))];
  for (const start of starts) {
    const result = resultOf(real, { prices, now, start });
    const { gain } = statementOf(play(real).get(FUND), { from: start ? start.at + 1 : 0, to: Infinity });
    assert.ok(apart(result.total, gain) < CENTS, `${result.total} and ${gain}`);
    assert.equal(result.value, real.book.net_assets);
    assert.equal(result.sharePrice, last.share_price);
  }
});

test("each asset has its part of the result, and the costs are apart", () => {
  const { assets, costs, total } = resultOf(real, { prices, now, start: null });
  assert.equal(assets.reduce((all, one) => all + one, -costs), total);
  assert.ok(costs > 30_000_000n); // the auditor's bill of three dollars, and the fee
});

test("a result that starts from the feed's prices finds the same change of a share", () => {
  const known = lastPriceBefore(real, Number(real.navs[4].approved_at) + 1);
  const [exact, worked] = [known, { ...known, sharePrice: undefined }].map((start) => resultOf(real, { prices, now, start }).change);
  assert.ok(Math.abs(exact - worked) < 0.00002, `${exact} and ${worked}`);
});

test("days, months and years begin at midnight UTC", () => {
  const found = beginnings(Date.UTC(2026, 11, 28, 18, 30) / 1000);
  assert.deepEqual(found, { day: Date.UTC(2026, 11, 28) / 1000, month: Date.UTC(2026, 11) / 1000, year: Date.UTC(2026, 0) / 1000 });
  assert.equal(lastPriceBefore(real, Number(real.navs[0].approved_at)), null);
});
