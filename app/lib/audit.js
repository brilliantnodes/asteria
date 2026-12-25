// The auditor's file: a fund's whole history in one readable file, and the checks that need
// nothing but the file. Whole numbers of the ledger are written as "123n", bytes as "0x…".
import { scValToNative } from "@stellar/stellar-sdk";
import { isComplete } from "./history.js";
import { hex, unhex, xdr } from "./network.js";
import { play } from "./statements.js";

const KIND = "asteria-audit-1";
const PLACES = "Amounts of money, shares and assets have 7 decimals: 12500000n is 1.25. Prices from the feeds have 14. Times are seconds since 1970, UTC.";

const written = (key, value) => {
  if (typeof value === "bigint") return `${value}n`;
  return value instanceof Uint8Array ? `0x${hex(value)}` : value;
};
const readBack = (key, value) => {
  if (typeof value !== "string") return value;
  if (/^-?\d+n$/.test(value)) return BigInt(value.slice(0, -1));
  return /^0x([0-9a-f]{2})*$/.test(value) ? unhex(value.slice(2)) : value;
};
/** The same text for the same content, whatever order its fields came in. */
export const textOf = (value) => JSON.stringify(value, (key, found) => {
  const plain = written(key, found);
  return plain && typeof plain === "object" && !Array.isArray(plain)
    ? Object.fromEntries(Object.entries(plain).sort(([a], [b]) => (a < b ? -1 : 1)))
    : plain;
});

/** `about` says which fund this is: its address, name and code. */
export function auditFile(about, { steps, ...ledger }, readAt) {
  return `${JSON.stringify({
    kind: KIND, ...about, read_at: readAt, how_to_read: PLACES, how_to_check: "npm run check-file -- <this file>",
    ...ledger,
    // The seal is worked out from the steps exactly as the ledger keeps them.
    steps: steps.map(({ raw, ...step }) => ({ ...step, as_kept: raw.toXDR("base64") })),
  }, written, 1)}\n`;
}

export function readAuditFile(text) {
  const { kind, steps, ...rest } = JSON.parse(text, readBack);
  if (kind !== KIND) throw new Error("This is not an auditor's file of this version.");
  return {
    ...rest,
    steps: steps.map(({ as_kept: kept, ...shown }) => {
      const raw = xdr.ScVal.fromXDR(kept, "base64");
      return { raw, shown, ...scValToNative(raw) };
    }),
  };
}

/** What the file alone can prove. Each check is a sentence, and whether it holds. */
export function checksOf(file) {
  const { steps, book, navs, payments } = file;
  const agrees = () => {
    try {
      return Boolean(play(file));
    } catch {
      return false;
    }
  };
  return [
    [steps.every(({ raw, shown }) => textOf(shown) === textOf(scValToNative(raw))), "the steps read as the ledger keeps them"],
    [isComplete(steps, book), `${steps.length} steps give the fund's seal, so none is missing or changed`],
    [navs.length === book.priced && payments.length === book.payments, `${navs.length} prices and ${payments.length} payments, as many as the fund counts`],
    [agrees(), "played again from the first step, they give the fund's shares, net assets and every redemption"],
  ];
}
