import assert from "node:assert/strict";
import { test } from "node:test";
import { ask } from "../lib/network.js";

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
