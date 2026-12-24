import assert from "node:assert/strict";
import { test } from "node:test";
import { LiveContract } from "../lib/contract.js";

const text = (words) => ({ bytes: new TextEncoder().encode(words) });
const refusal = (value, name, doc) => ({ value, name: text(name), doc: text(doc) });
const fund = new LiveContract("C", {
  errorCases: () => [
    refusal(3, "NotReviewer", "Only the reviewer\ncan approve this."),
    refusal(100, "BadTerms", "The terms do not make a sound fund."),
  ],
});
const reason = (error) => {
  const { code, reason: name, message } = fund.explain(error);
  return [code, name, message];
};

test("the fund's own refusals come with the sentence from its code", () => {
  assert.deepEqual(reason("HostError: Error(Contract, #3)\n\nEvent log"),
    [3, "NotReviewer", "Only the reviewer can approve this."]);
  assert.deepEqual(reason("HostError: Error(Contract, #100)"), [100, "BadTerms", "The terms do not make a sound fund."]);
  assert.deepEqual(reason("HostError: Error(Contract, #99)"), [99, "Refused", "The contract refused."]);
});

test("a wallet without enough money hears that, not that the terms are bad", () => {
  assert.deepEqual(reason("HostError: Error(Contract, #10)"), [10, "Stellar", "The wallet does not have that much."]);
  assert.deepEqual(reason("HostError: Error(Contract, #13)"), [13, "Stellar", "The wallet does not accept this asset yet."]);
  assert.deepEqual(reason("HostError: Error(Contract, #14)"), [14, "Stellar", "The wallet has too little XLM to accept a new asset."]);
});

test("an error that is no refusal keeps its first line", () => {
  assert.deepEqual(reason("HostError: Error(Auth, InvalidAction)\nlog"), [undefined, undefined, "HostError: Error(Auth, InvalidAction)"]);
});
