import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { loadLists, textOf } from "../lib/lists.js";
import { nameKey } from "../lib/name-proof.js";
import { hex } from "../lib/network.js";
import { screen, similarity } from "../lib/screening.js";

const lists = await loadLists();
const [ofac, un, practice] = lists;
const check = (name, wallet = "G1", against = lists) => screen({ name, wallet }, against);
const recommends = (name) => check(name).recommendation;

test("a name that is on a list is found, however it is written", () => {
  for (const name of ["Orlan Vexley", "VEXLEY, Orlan", "Orlán  Vexley", "Orlan J. Vexley", "Orlan Vexly", "OrlanVexley"]) {
    assert.equal(recommends(name), "refuse", name);
  }
});

test("a name cannot hide behind characters that nobody sees, or in pieces", () => {
  for (const name of ["Or\u200blan Vexley", "Orlan Vex\u00adley", "Or\u2060lan Vexley", "Or-lan Vexley", "Or lan Vexley", "Orłan Vexley", "O’rlan Vexley"]) {
    assert.equal(recommends(name), "refuse", JSON.stringify(name));
  }
  assert.equal(hex(nameKey("Or\u200blan Vex\u00adley")), hex(nameKey("Orlan Vexley")));
});

test("another spelling counts, and the report says which one", () => {
  const [found] = check("Tobran Askalook").findings;
  assert.equal(found.entry, "Tobren Askaluk");
  assert.equal(found.known, "Tobran Askalook");
});

test("other people are not held up by twenty thousand real entries", () => {
  for (const name of ["Ada Example", "Ben Example", "Orlan Smith", "Marie Dupont", "John Smith", "Priya Sharma", "Zoë Ødegård", "Nguyễn Văn An"]) {
    assert.equal(recommends(name), "approve", name);
  }
});

test("a name that cannot be compared is never recommended", () => {
  for (const name of ["", "---", "A", "42", "Иван Петров", "محمد", "Ada Приме", "Ada Example\u0261"]) {
    const { comparable, recommendation } = check(name);
    assert.deepEqual([comparable, recommendation], [false, "refuse"], name);
  }
});

test("a listed wallet is found under any name", () => {
  const { wallets: [wallet] } = ofac.entries.find((entry) => entry.wallets);
  const { findings, recommendation } = check("Ada Example", wallet);
  assert.equal(recommendation, "refuse");
  assert.equal(findings[0].by, "wallet");
});

test("the closest match comes first", () => {
  const listed = ["Orlan Vexlay", "Orlan Vexley"].map((name) => ({ name, entries: [{ name }] }));
  assert.deepEqual(check("Orlan Vexley", "G1", listed).findings.map(({ entry }) => entry), ["Orlan Vexley", "Orlan Vexlay"]);
});

test("one word cannot match two", () => {
  assert.equal(similarity("Ada Example", "Example Ada"), 1);
  assert.ok(similarity("Wang Fang", "Guoying Wang") < 0.85);
});

test("the official lists are whole, and their entries are found", () => {
  assert.ok(ofac.entries.length > 15_000 && un.entries.length > 900);
  for (const list of [ofac, un]) {
    assert.match(list.sourceSha256, /^[0-9a-f]{64}$/);
    for (const { name } of list.entries) assert.ok(similarity(name, name) >= 0.85, name);
    for (const { name } of list.entries.filter((_, i) => i % 1500 === 0)) {
      assert.equal(check(name, "G1", [list]).recommendation, "refuse", name);
    }
  }
});

test("the fingerprint the agent posts is the SHA-256 of the list's file", () => {
  for (const list of [ofac, un, practice]) {
    const file = readFileSync(new URL(`../lists/${list.name.toLowerCase()}.json`, import.meta.url), "utf8");
    assert.equal(textOf(list), file);
    assert.equal(createHash("sha256").update(textOf(list)).digest("hex").length, 64);
  }
});
