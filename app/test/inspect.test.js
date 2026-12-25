// What the page says about a share it looked at from outside, and how it finds the transactions
// behind a fund's steps. No network.
import assert from "node:assert/strict";
import { test } from "node:test";
import { flawsOf, offersLeft } from "../lib/inspect.js";
import { linksOf } from "../lib/transactions.js";
import { isProved } from "../page/parts/next.js";

const sound = {
  inBooks: 700n, issued: 700n, locked: true, closed: true, strangers: 0, contracts: 0, offering: 0,
};

test("a sound share has no flaws", () => {
  assert.deepEqual(flawsOf(sound), []);
  assert.equal(offersLeft(sound), null);
});

test("shares that somebody burned are no flaw, but shares made by hand are", () => {
  assert.deepEqual(flawsOf({ ...sound, issued: 600n }), []);
  assert.match(flawsOf({ ...sound, issued: 701n })[0], /more shares than the fund made/);
});

test("every hole in the lock is named", () => {
  assert.match(flawsOf({ ...sound, locked: false })[0], /key that issued the share still works/);
  assert.match(flawsOf({ ...sound, closed: false })[0], /not set to need an approval/);
  assert.match(flawsOf({ ...sound, strangers: 1 })[0], /^One wallet that the officer did not approve/);
  assert.match(flawsOf({ ...sound, strangers: 3 })[0], /^3 wallets/);
  assert.match(flawsOf({ ...sound, contracts: 1 })[0], /^One contract/);
});

test("an open offer of a locked wallet is pointed out", () => {
  assert.match(offersLeft({ ...sound, offering: 1 }), /^One locked wallet still has an open offer/);
  assert.match(offersLeft({ ...sound, offering: 2 }), /^2 locked wallets still have/);
});

test("a step gets a transaction only where there is no doubt", () => {
  const steps = [
    { place: 1, at: 10n, who: "ada" }, // the only call of that second, sent for her by somebody else
    { place: 2, at: 20n, who: "ada" }, // two calls in one second, one of them hers
    { place: 3, at: 30n, who: "ben" }, // two calls, both his
    { place: 4, at: 40n, who: "ben" }, // none found
  ];
  const calls = [
    { at: 10, who: "company", hash: "a" },
    { at: 20, who: "ada", hash: "b" }, { at: 20, who: "ben", hash: "c" },
    { at: 30, who: "ben", hash: "d" }, { at: 30, who: "ben", hash: "e" },
  ];
  assert.deepEqual([...linksOf(steps, calls)], [[1, "a"], [2, "b"]]);
});

test("proofs about older copies of the lists do not count", () => {
  const terms = { required_lists: ["OFAC", "UN"] };
  assert.equal(isProved({ cleared: [1, 2] }, terms, [1, 2]), true);
  assert.equal(isProved({ cleared: [1, 2] }, terms, [3, 4]), false);
  assert.equal(isProved({ cleared: [1, 2] }, terms, [1]), false);
});
