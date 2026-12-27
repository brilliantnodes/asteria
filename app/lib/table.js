// A table where people in different places take the seats of one fund, each on their own device.
//
// Nobody runs a server for this. The table is a new account on the test network. Whoever takes a
// seat sends it one tiny payment, with the seat and their address in the same transaction. When
// the fund is open, the table's own account says where it is. Everybody just reads the ledger.
import { TransactionBuilder } from "@stellar/stellar-sdk";
import { act, Asset, ask, horizon, isAddress, isContract, NETWORK, Operation, personWithKey, fundWithTestXlm, unbase64 } from "./network.js";

/** The seats that a person can take. The agent is a program, and stays with whoever set the table. */
export const TABLE_SEATS = ["manager", "administrator", "reviewer", "officer", "investor"];
const NOTE = "seat:";
const [FUND, AGENT] = ["fund", "agent"];

export async function setTable() {
  const table = personWithKey("table");
  await fundWithTestXlm(table.address);
  return table;
}

/**
 * Takes a seat for an address. `sender` pays and signs: the person's own account, or for an
 * account that is a contract, the helper that sends its transactions.
 */
export const takeSeat = (sender, table, seat, address) => act(sender, [
  Operation.payment({ destination: table, asset: Asset.native(), amount: "0.0000001" }),
  Operation.manageData({ name: NOTE + seat, value: address }),
  Operation.manageData({ name: NOTE + seat, value: null }), // the ledger has read it: nothing needs to stay
]);

/** Tells everybody at the table where the fund is, and which key its agent signs with. */
export const announce = (table, { fund, agent }) => act(table, [
  Operation.manageData({ name: FUND, value: fund }),
  Operation.manageData({ name: AGENT, value: agent }),
]);

/** Who sits where, and the fund once it is open. */
export async function readTable(table) {
  if (!isAddress(table) || isContract(table)) throw new Error("This link names no table. It may have been cut off, so please copy all of it.");
  const [{ records }, account] = await Promise.all([
    ask(() => horizon.transactions().forAccount(table).order("asc").limit(200).call()),
    ask(() => horizon.loadAccount(table)),
  ]).catch((error) => {
    throw error.response?.status === 404 ? new Error("There is no such table on the test network.") : error;
  });
  const said = (name) => {
    const value = account.data_attr[name];
    return value && new TextDecoder().decode(unbase64(value));
  };
  return {
    seats: seatsIn(records.map(({ envelope_xdr: envelope }) => claimIn(envelope, table))),
    fund: said(FUND),
    agent: said(AGENT),
  };
}

/** The first to take a seat has it, and nobody sits on two: the fund wants five different people. */
export function seatsIn(claims) {
  const seats = {};
  for (const claim of claims) {
    if (claim && !seats[claim.seat] && !Object.values(seats).includes(claim.address)) seats[claim.seat] = claim.address;
  }
  return seats;
}

/** The seat that a transaction takes at this table, or null if it is about something else. */
export function claimIn(envelope, table) {
  const { source, operations: [payment, note] = [] } = TransactionBuilder.fromXDR(envelope, NETWORK);
  if (payment?.type !== "payment" || payment.destination !== table) return null;
  if (note?.type !== "manageData" || !note.name.startsWith(NOTE) || !note.value) return null;
  const seat = note.name.slice(NOTE.length);
  const address = new TextDecoder().decode(note.value);
  if (!TABLE_SEATS.includes(seat) || !isAddress(address)) return null;
  // Nobody can seat somebody else. An account that is a contract cannot send, so its helper does.
  return isContract(address) || address === (note.source ?? source) ? { seat, address } : null;
}
