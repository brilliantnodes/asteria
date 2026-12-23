import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { screen, similarity } from "../lib/screening.js";

const lists = JSON.parse(readFileSync(new URL("../lib/lists/sample.json", import.meta.url)));
const recommends = (name, wallet = "G1") => screen({ name, wallet }, lists).recommendation;

test("a name that is on a list is found, however it is written", () => {
  for (const name of ["Orlan Vexley", "VEXLEY, Orlan", "Orlán  Vexley", "Orlan J. Vexley", "Orlan Vexly"]) {
    assert.equal(recommends(name), "refuse", name);
  }
});

test("an alias counts", () => assert.equal(recommends("Tobran Askalook"), "refuse"));

test("other people are not held up", () => {
  for (const name of ["Ada Example", "Orlan Smith", "Orlan", "Marie Dupont", ""]) {
    assert.equal(recommends(name), "approve", name);
  }
});

test("a listed wallet is found under any name", () => {
  const listed = [{ name: "OFAC", entries: [{ name: "Someone", wallets: ["GBAD"] }] }];
  const { findings, recommendation } = screen({ name: "Ada Example", wallet: "GBAD" }, listed);
  assert.equal(recommendation, "refuse");
  assert.equal(findings[0].by, "wallet");
});

test("the closest match comes first", () => {
  assert.deepEqual(
    screen({ name: "Orlan Vexley", wallet: "G1" }, lists).findings.map(({ list }) => list),
    ["OFAC", "UN"],
  );
  assert.equal(similarity("Ada Example", "Ada Example"), 1);
});
