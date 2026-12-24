import assert from "node:assert/strict";
import { test } from "node:test";
import { whatCounts } from "../lib/feeds.js";

const terms = { tolerance_bps: 100, price_max_still: 1_000n };
const seen = { price: 500n, since: 0n };
const says = (...prices) => prices.map((price) => price && { price, timestamp: 0n });
const price = (answers, now = 100) => whatCounts(answers, seen, terms, now).price;

test("two feeds have to agree, and the first one gives the price", () => {
  assert.equal(price(says(10_000n, 10_100n)), 10_000n);
  assert.equal(price(says(10_000n, 10_101n)), null);
});

test("the second feed stands in when the first is silent or stands still", () => {
  assert.equal(price(says(null, 9_000n)), 9_000n);
  assert.equal(price(says(500n, 9_000n), 1_000), null); // not still for long enough yet
  assert.equal(price(says(500n, 9_000n), 1_001), 9_000n);
});

test("nobody left to ask means no price", () => {
  assert.equal(price(says(null)), null);
  assert.equal(price(says(500n), 1_001), null);
});
