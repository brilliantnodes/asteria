import assert from "node:assert/strict";
import { test } from "node:test";
import { toUnits } from "../page/format.js";

test("an amount is read as it was meant, or not at all", () => {
  assert.equal(toUnits("250"), 2_500_000_000n);
  assert.equal(toUnits(" 250.5 "), 2_505_000_000n);
  assert.equal(toUnits("1,250"), 12_500_000_000n);
  assert.equal(toUnits("1,234,567.0000001"), 12_345_670_000_001n);
  // A comma as the decimal point must never become a hundred times more.
  for (const text of ["12,50", "1,25,000", "0,5", "1.250,00", "", "-5", "1e3", "5.00000001", "abc"]) {
    assert.equal(toUnits(text), null, text);
  }
});
