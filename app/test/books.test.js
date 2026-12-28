import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { readAuditFile } from "../lib/audit.js";
import { booksOf, shareOfAll, tradesOf } from "../lib/books.js";

// The auditor's file of a real fund on the test network: three investors, eight periods, a full gate.
const real = () => readAuditFile(readFileSync(new URL("files/eight-periods.json", import.meta.url), "utf8"));
const sum = (numbers) => numbers.reduce((total, n) => total + n, 0n);

test("the NAV history has every period, and ends where the contract does", () => {
  const { periods, shares, value } = booksOf(real());
  assert.deepEqual(periods.map(({ period }) => period), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.equal(periods[0].before, null);
  assert.deepEqual([periods.at(-1).shares, periods.at(-1).value], [shares, value]);
});

test("the register agrees with the history: same shares, same money in and out", () => {
  const { periods, investors, shares, value } = booksOf(real());
  assert.equal(investors.length, 3);
  assert.equal(sum(investors.map((line) => line.shares)), shares);
  assert.ok(value - sum(investors.map((line) => line.value)) < 3n); // each is rounded down
  assert.equal(sum(investors.map((line) => line.cameIn)), sum(periods.map((line) => line.cameIn)));
  const [apart, together] = [investors, periods].map((lines) => sum(lines.map((line) => line.wentOut)));
  assert.ok(together - apart >= 0n && together - apart < 20n);
});

test("parts of the whole are shown in tenths of a percent", () => {
  assert.equal(shareOfAll(1n, 3n), "33.3%");
  assert.equal(shareOfAll(5n, 5n), "100.0%");
  assert.equal(shareOfAll(0n, 0n), "–");
});

test("an account lists every order, and its profit is what came out and what is left, less what went in", () => {
  for (const { orders, cameIn, wentOut, value, gain, outside } of booksOf(real()).investors) {
    assert.equal(gain, value + wentOut - cameIn);
    assert.equal(outside, 0n);
    const [bought, sold] = [0, 1].map((kind) => sum(orders.filter(({ note }) => note.order.kind === kind).map(({ money }) => money)));
    assert.deepEqual([bought, sold], [cameIn, wentOut]);
  }
});

test("the trades explain every ounce and every euro that the fund owns", () => {
  const ledger = real();
  const trades = tradesOf(ledger);
  assert.equal(trades.filter(({ tag }) => tag !== "InKind").length, ledger.book.payments);
  const held = ledger.book.units.map((_, i) => sum(trades.filter(({ asset }) => asset === i)
    .map(({ tag, units }) => (tag === "Buy" ? units : -units))));
  assert.deepEqual(held, ledger.book.units);
  assert.ok(trades.every(({ at }, i) => i === 0 || trades[i - 1].at <= at));
});
