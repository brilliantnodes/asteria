import assert from "node:assert/strict";
import { test } from "node:test";
import { ask, isFresh } from "../lib/network.js";

test("a busy node is asked again", async () => {
  let asked = 0;
  const answer = await ask(async () => {
    asked += 1;
    // This is how Stellar's test node says it: a record, not an error.
    if (asked < 3) throw { code: -32004, message: "preflight queue full; retry later" };
    return "ready";
  });
  assert.equal(answer, "ready");
  assert.equal(asked, 3);
});

test("a price counts only while it is recent, by the same rule as in the fund", () => {
  const found = { price: 1n, timestamp: 1_000n };
  assert.equal(isFresh(found, 900n, 1_900), true);
  assert.equal(isFresh(found, 900n, 1_901), false);
  assert.equal(isFresh(found, 900n, 100), true);
  assert.equal(isFresh(found, 900n, 99), false); // too far in the future
  assert.equal(isFresh({ ...found, price: 0n }, 900n, 1_000), false);
  assert.equal(isFresh(null, 900n, 1_000), false);
});
