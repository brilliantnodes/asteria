import assert from "node:assert/strict";
import { test } from "node:test";
import { loadLists } from "../lib/lists.js";
import { nameKey, newSecret } from "../lib/name-proof.js";
import { hex, personWithKey } from "../lib/network.js";
import { localProver } from "../prover.js";

const prover = await localProver();
const [ofac, un, practice] = await loadLists();
const { address: wallet } = personWithKey("Ada");
const ada = { name: "Ada Example", secret: newSecret(), wallet };

test("a name is the same however it is written", () => {
  assert.deepEqual(nameKey("EXAMPLE, Ada"), nameKey("ada example"));
  assert.notDeepEqual(nameKey("Ada Example"), nameKey("Ada Examples"));
  assert.throws(() => nameKey("?!"), /at least one letter/);
});

test("a seal changes with the name, the secret and the wallet", () => {
  const seals = [
    ada, { ...ada, name: "Ben Example" }, { ...ada, secret: newSecret() },
    { ...ada, wallet: personWithKey("Ben").address },
  ].map((person) => hex(prover.seal(person)));
  assert.equal(new Set(seals).size, seals.length);
  assert.equal(hex(prover.seal(ada)), seals[0]);
});

test("nobody can prove that a listed name is missing", () => {
  const { name, aliases } = practice.entries.find((entry) => entry.aliases?.length > 0);
  assert.equal(prover.prove({ ...ada, name }, practice), null);
  assert.equal(prover.prove({ ...ada, name: aliases[0] }, practice), null);
  assert.equal(prover.prove(ada, practice).length, 384);
});

test("every list carries the tree of exactly its own names", () => {
  for (const list of [ofac, un, practice]) {
    assert.deepEqual(prover.plant(list), list.tree, list.name);
  }
});
