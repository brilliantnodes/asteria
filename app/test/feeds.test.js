import assert from "node:assert/strict";
import { test } from "node:test";
import { whatCounts } from "../lib/feeds.js";

const terms = { tolerance_bps: 100, silent_move_bps: 1_000, price_max_still: 1_000n };
const heard = [{ price: 500n, since: 0n }, { price: 700n, since: 0n }];
const says = (...prices) => prices.map((price) => price && { price, timestamp: 0n });
const price = (answers, now = 100, trusted = 0n) => whatCounts(answers, { heard, trusted }, terms, now).price;

test("two feeds have to agree, and the first one gives the price", () => {
  assert.equal(price(says(10_000n, 10_100n)), 10_000n);
  assert.equal(price(says(10_000n, 10_101n)), null);
});

test("the second feed stands in when the first is silent or stands still", () => {
  assert.equal(price(says(null, 9_000n)), 9_000n);
  assert.equal(price(says(500n, 9_000n), 1_000), null); // not still for long enough yet
  assert.equal(price(says(500n, 9_000n), 1_001), 9_000n);
});

test("every feed is watched by itself, so a frozen second one does not stand in", () => {
  assert.equal(price(says(500n, 700n), 1_001), null);
  assert.equal(price(says(500n, 701n), 1_001), 701n);
  assert.equal(price(says(9_000n, 700n), 1_001), 9_000n); // the frozen one has no say
});

test("while one feed is missing, the other cannot move the price far", () => {
  assert.equal(price(says(null, 11_000n), 100, 10_000n), 11_000n);
  assert.equal(price(says(null, 11_001n), 100, 10_000n), null);
  assert.equal(price(says(11_001n, 11_001n), 100, 10_000n), 11_001n);
  assert.equal(whatCounts(says(null, 11_001n), { heard, trusted: 10_000n }, terms, 100).tooFar, true);
  assert.equal(whatCounts(says(null, null), { heard, trusted: 10_000n }, terms, 100).tooFar, false);
});

test("a new fund has heard nothing yet", () => {
  assert.equal(whatCounts(says(500n), undefined, terms, 9_999).price, 500n);
});

test("nobody left to ask means no price", () => {
  assert.equal(price(says(null)), null);
  assert.equal(price(says(500n), 1_001), null);
});
