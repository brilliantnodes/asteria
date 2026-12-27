// A table where people in different places take the seats of one fund, each on their own device.
//
// Nobody runs a server for this. The table is a new account on the test network. Whoever takes a
// seat sends it one tiny payment, with the seat and their address in the same transaction. When
// the fund is open, the table's own account says where it is. Everybody just reads the ledger.
import { TransactionBuilder } from "@stellar/stellar-sdk";
import {
  act, addressMadeBy, Asset, ask, horizon, isAddress, isContract, NETWORK, Operation, personWithKey, fundWithTestXlm, unbase64,
} from "./network.js";

/** The seats that a person can take. The agent is a program, and stays with whoever set the table. */
export const TABLE_SEATS = ["manager", "administrator", "reviewer", "officer", "investor"];
const NOTE = "seat:";
const SALT = 32; // bytes
const PAGE = 200; // as many transactions as a node gives at a time
const [FUND, AGENT] = ["fund", "agent"];

export async function setTable() {
  const table = personWithKey("table");
  await fundWithTestXlm(table.address);
  return table;
}

/**
 * Takes a seat. `sender` pays and signs. The seat goes to their own address, or with a `salt` to the
 * account that they put on the ledger with it: such an account is a contract, and cannot send.
 */
export const takeSeat = (sender, table, seat, salt) => act(sender, [
  Operation.payment({ destination: table, asset: Asset.native(), amount: "0.0000001" }),
  Operation.manageData({ name: NOTE + seat, value: salt ?? sender.address }),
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
  const [claims, account] = await Promise.all([
    claimsAt(table),
    ask(() => horizon.loadAccount(table)),
  ]).catch((error) => {
    throw error.response?.status === 404 ? new Error("There is no such table on the test network.") : error;
  });
  const said = (name) => {
    const value = account.data_attr[name];
    return value && new TextDecoder().decode(unbase64(value));
  };
  return {
    seats: seatsIn(claims),
    fund: said(FUND),
    agent: said(AGENT),
  };
}

const known = new Map(); // by table: the claims read so far, and where to read on

async function claimsAt(table) {
  const read = await readOn(known.get(table), table, (cursor) => ask(() => horizon.transactions().forAccount(table)
    .order("asc").limit(PAGE).cursor(cursor).call()).then(({ records }) => records));
  known.set(table, read);
  return read.claims;
}

/** Reads the transactions that came since the last time, however many they are. */
export async function readOn({ claims, cursor } = { claims: [], cursor: "0" }, table, pageAfter) {
  for (;;) {
    const records = await pageAfter(cursor);
    claims = [...claims, ...records.map(({ envelope_xdr: envelope }) => claimIn(envelope, table)).filter(Boolean)];
    cursor = records.at(-1)?.paging_token ?? cursor;
    if (records.length < PAGE) return { claims, cursor };
  }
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
  if (!TABLE_SEATS.includes(seat)) return null;
  // Nobody can seat somebody else: an address has to be the sender's own, and a salt leads only to
  // an account that the sender made.
  const sender = note.source ?? source;
  if (note.value.length === SALT) return { seat, address: addressMadeBy(sender, note.value) };
  return new TextDecoder().decode(note.value) === sender ? { seat, address: sender } : null;
}
