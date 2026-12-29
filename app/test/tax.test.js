import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { readAuditFile } from "../lib/audit.js";
import { FUND, play, spansOf, statementOf } from "../lib/statements.js";
import { isLongTerm, lotsOf, taxYearOf } from "../lib/tax.js";

const real = readAuditFile(readFileSync(new URL("files/eight-periods.json", import.meta.url), "utf8"));
const at = (...date) => Date.UTC(date[0], date[1] - 1, date[2], 12) / 1000;
const sum = (rows, field) => rows.reduce((total, row) => total + row[field], 0n);

test("long term begins on the day after the first anniversary, as the IRS counts", () => {
  assert.equal(isLongTerm(at(2025, 3, 10), at(2026, 3, 10)), false);
  assert.equal(isLongTerm(at(2025, 3, 10), at(2026, 3, 11)), true);
  // Bought on a leap day: that year has no such day, so it ends with the last day of February.
  assert.equal(isLongTerm(at(2024, 2, 29), at(2025, 3, 1)), false);
  assert.equal(isLongTerm(at(2024, 2, 29), at(2025, 3, 2)), true);
});

test("the oldest shares go first, and one redemption can end two purchases", () => {
  const { sales, open } = lotsOf({ lines: [
    { at: at(2024, 1, 5), what: "bought", shares: 100n, money: 1000n, number: 1 },
    { at: at(2025, 1, 5), what: "bought", shares: 50n, money: 600n, number: 2 },
    { at: at(2025, 6, 5), what: "paid", shares: -120n, money: 1560n, number: 3 },
  ] });
  assert.deepEqual(sales.map(({ shares, proceeds, cost, gain, long }) => ({ shares, proceeds, cost, gain, long })), [
    { shares: 100n, proceeds: 1300n, cost: 1000n, gain: 300n, long: true },
    { shares: 20n, proceeds: 260n, cost: 240n, gain: 20n, long: false },
  ]);
  assert.deepEqual(open, [{ bought: at(2025, 1, 5), order: 2, shares: 30n, cost: 360n }]);
});

test("what rounding leaves is not lost", () => {
  const { sales, open } = lotsOf({ lines: [
    { at: at(2026, 1, 5), what: "bought", shares: 3n, money: 10n, number: 1 },
    ...[1, 2, 3].map((n) => ({ at: at(2026, 1 + n, 5), what: "paid", shares: -1n, money: 5n, number: 1 + n })),
  ] });
  assert.equal(sum(sales, "cost"), 10n);
  assert.equal(sum(sales, "proceeds"), 15n);
  assert.equal(open.length, 0);
});

test("shares that came past the fund have no known cost, so there are no figures", () => {
  assert.throws(() => lotsOf({ lines: [{ at: 1, what: "paid", shares: -1n, money: 5n, number: 1 }] }), /More shares were sold/);
});

test("in a real fund, gains on sold and on kept shares add up to the statement's gain", () => {
  const accounts = play(real);
  const [year] = spansOf(real, Number(real.steps.at(-1).at) + 1).years;
  for (const [wallet, account] of accounts) {
    if (wallet === FUND) continue;
    const it = taxYearOf(account, year);
    const { gain, closing } = statementOf(account, year);
    assert.equal(it.totals.all.gain + closing.value - it.cost, gain, wallet);
    assert.equal(sum(it.open, "shares"), closing.shares);
    assert.equal(it.totals.short.count + it.totals.long.count, it.sales.length);
    assert.ok(it.highest.value >= closing.value);
  }
});
