// The page asks the network for each fact about a fund on its own. The ledger can move on between
// two answers, and the page must never show facts that do not fit together.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFacts } from "../lib/snapshot.js";

const open = { to_price: 0, nav_waiting: false };
const closed = { to_price: 3, nav_waiting: false };
const proposed = { to_price: 3, nav_waiting: true };
const closing = (period) => ({ period, prices: [] });

/** A fund that gives these answers, one after the other, and then repeats the last. */
function fundThatSays(...rounds) {
  const asked = {};
  const read = async (name) => {
    asked[name] = (asked[name] ?? 0) + 1;
    return rounds[Math.min(asked[name], rounds.length) - 1][name] ?? null;
  };
  return { read, rounds: () => asked.factsheet };
}
const quickly = { wait: 1 };

test("facts that fit together are taken at once", async () => {
  for (const round of [
    { factsheet: open },
    { factsheet: open, closing: closing(2) }, // the fund keeps the last close after its NAV is signed
    { factsheet: closed, closing: closing(3) },
    { factsheet: proposed, closing: closing(3), nav_waiting: { period: 3 } },
  ]) {
    const fund = fundThatSays(round);
    assert.deepEqual((await readFacts(fund, quickly)).sheet, round.factsheet);
    assert.equal(fund.rounds(), 1);
  }
});

test("facts from both sides of a step are read again", async () => {
  const after = { factsheet: closed, closing: closing(3) };
  const signed = { factsheet: open, closing: closing(3) };
  for (const [torn, whole] of [
    [{ factsheet: closed }, after], // no close yet: this once broke the page
    [{ factsheet: closed, closing: closing(2) }, after], // the close before
    [{ factsheet: proposed, closing: closing(3) }, { ...after, factsheet: proposed, nav_waiting: { period: 3 } }],
    [{ factsheet: open, closing: closing(3), nav_waiting: { period: 3 } }, signed], // signed in the meantime
  ]) {
    const fund = fundThatSays(torn, whole);
    const facts = await readFacts(fund, quickly);
    assert.equal(fund.rounds(), 2);
    assert.deepEqual([facts.sheet, facts.closing, facts.waitingNav], [whole.factsheet, whole.closing, whole.nav_waiting ?? null]);
  }
});

test("facts that never fit are an error, not a page", async () => {
  const fund = fundThatSays({ factsheet: closed });
  await assert.rejects(readFacts(fund, { ...quickly, tries: 3 }), /do not fit together/);
  assert.equal(fund.rounds(), 3);
});
