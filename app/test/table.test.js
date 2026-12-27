// Who sits where at a shared table, read from transactions. No network.
import assert from "node:assert/strict";
import { test } from "node:test";
import { Account, TransactionBuilder } from "@stellar/stellar-sdk";
import { Asset, NETWORK, Operation, personWithKey } from "../lib/network.js";
import { claimIn, seatsIn } from "../lib/table.js";

const [table, ada, ben] = ["table", "ada", "ben"].map((name) => personWithKey(name).address);
const sent = (...operations) => {
  const builder = new TransactionBuilder(new Account(ada, "0"), { fee: "100", networkPassphrase: NETWORK }).setTimeout(60);
  operations.forEach((operation) => builder.addOperation(operation));
  return builder.build().toXDR();
};
const paid = (to) => Operation.payment({ destination: to, asset: Asset.native(), amount: "0.0000001" });
const note = (name, value) => Operation.manageData({ name, value });

test("a claim is a payment to the table with the seat and an address", () => {
  assert.deepEqual(claimIn(sent(paid(table), note("seat:reviewer", ada)), table), { seat: "reviewer", address: ada });
});

test("anything else is no claim", () => {
  assert.equal(claimIn(sent(paid(ben), note("seat:reviewer", ada)), table), null); // another table
  assert.equal(claimIn(sent(paid(table)), table), null);
  assert.equal(claimIn(sent(paid(table), note("seat:agent", ada)), table), null); // the agent is a program
  assert.equal(claimIn(sent(paid(table), note("seat:reviewer", "somebody")), table), null);
});

test("nobody can seat somebody else, but a helper sends for an account that is a contract", () => {
  const account = "CDO475AQOYYV2FBZYFUCTZ6ATWSAX5PKFX6YNNWSQG4CWBAK7TKZS7L3";
  assert.equal(claimIn(sent(paid(table), note("seat:reviewer", ben)), table), null);
  assert.deepEqual(claimIn(sent(paid(table), note("seat:reviewer", account)), table), { seat: "reviewer", address: account });
  const misspelt = `${ada.slice(0, -1)}${ada.endsWith("A") ? "B" : "A"}`;
  assert.equal(claimIn(sent(paid(table), note("seat:reviewer", misspelt)), table), null);
});

test("the first one has the seat, and nobody sits on two", () => {
  assert.deepEqual(seatsIn([
    null,
    { seat: "reviewer", address: ada },
    { seat: "reviewer", address: ben },
    { seat: "manager", address: ada },
    { seat: "officer", address: ben },
  ]), { reviewer: ada, officer: ben });
});
