// Who sits where at a shared table, read from transactions. No network.
import assert from "node:assert/strict";
import { test } from "node:test";
import { Account, TransactionBuilder } from "@stellar/stellar-sdk";
import { addressMadeBy, Asset, NETWORK, newSalt, Operation, personWithKey } from "../lib/network.js";
import { claimIn, readOn, seatsIn } from "../lib/table.js";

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

test("nobody can seat somebody else, but whoever made an account that is a contract can", () => {
  const salt = newSalt();
  const account = addressMadeBy(ada, salt);
  assert.equal(claimIn(sent(paid(table), note("seat:reviewer", ben)), table), null);
  assert.equal(claimIn(sent(paid(table), note("seat:reviewer", account)), table), null);
  assert.deepEqual(claimIn(sent(paid(table), note("seat:reviewer", salt)), table), { seat: "reviewer", address: account });
  assert.notEqual(addressMadeBy(ben, salt), account); // the same number from somebody else leads elsewhere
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

test("a long table is read to its end, and later only what is new", async () => {
  const other = { envelope_xdr: sent(paid(ben)) };
  const seat = (name) => ({ envelope_xdr: sent(paid(table), note(`seat:${name}`, ada)) });
  const all = [...Array(450).fill(other), seat("reviewer")].map((record, i) => ({ ...record, paging_token: String(i + 1) }));
  const asked = [];
  const pageAfter = async (cursor) => {
    asked.push(cursor);
    return all.slice(Number(cursor), Number(cursor) + 200);
  };
  const first = await readOn(undefined, table, pageAfter);
  assert.deepEqual(first, { claims: [{ seat: "reviewer", address: ada }], cursor: "451" });
  all.push({ ...seat("manager"), paging_token: "452" });
  assert.equal((await readOn(first, table, pageAfter)).claims.length, 2);
  assert.deepEqual(asked, ["0", "200", "400", "451"]);
});
