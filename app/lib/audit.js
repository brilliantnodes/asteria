// The auditor's file: a fund's whole history in one readable file, and the checks that need
// nothing but the file. Whole numbers of the ledger are written as "123n", bytes as "0x…".
import { scValToNative } from "@stellar/stellar-sdk";
import { isComplete, sealOf } from "./history.js";
import { hex, unhex, xdr } from "./network.js";
import { play } from "./statements.js";

const KIND = "asteria-audit-2";
const PLACES = "Amounts of money, shares and assets have 7 decimals: 12500000n is 1.25. Prices from the feeds have 14. Times are seconds since 1970, UTC.";

const LOOKS_LIKE_ANOTHER = /^(-?\d+n|0x([0-9a-f]{2})*)$|^'/;
const written = (key, value) => {
  if (typeof value === "bigint") return `${value}n`;
  // Words that look like a number or like bytes get a mark, so that they stay words.
  if (typeof value === "string" && LOOKS_LIKE_ANOTHER.test(value)) return `'${value}`;
  return value instanceof Uint8Array ? `0x${hex(value)}` : value;
};
const readBack = (key, value) => {
  if (typeof value !== "string") return value;
  if (value.startsWith("'")) return value.slice(1);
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
  const whole = [steps, rest.navs, rest.payments, rest.notes].every(Array.isArray) && rest.book && rest.terms && rest.balances;
  if (kind !== KIND || !whole) throw new Error("This is not an auditor's file of this version.");
  return {
    ...rest,
    steps: steps.map(({ as_kept: kept, ...shown }) => {
      const raw = xdr.ScVal.fromXDR(kept, "base64");
      return { raw, shown, ...scValToNative(raw) };
    }),
  };
}

/**
 * What the file alone can show. Each check is a sentence, and whether it holds. Somebody who writes
 * a whole new file can make all of them hold, so only the ledger can say that a file is genuine.
 */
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
    [isComplete(steps, book), `its ${steps.length} steps give the seal that is in the file`],
    [navs.length === book.priced && payments.length === book.payments, `${navs.length} NAVs and ${payments.length} transactions, as many as the fund counts`],
    [agrees(), "played again from the first step, they give the fund's shares, net assets and every redemption"],
  ];
}

const [LIVE, IN_KIND] = [0, 4]; // how an order stands
const PROPOSED = 0; // a transaction that nobody has answered yet
const proposalOf = ({ purpose, amount, memo, proposed_at: at }) => ({ purpose, amount, memo, at });

/** What cannot change any more in an order that stood at `status`: how it was placed, and then how it ended. */
const fixedIn = ({ investor, number, due, order }, status) => {
  const { kind, amount, period, placed_at: placedAt, in_kind: inKind } = order;
  const placed = { investor, number, kind, amount, period, placedAt };
  if (status === LIVE) return placed;
  // What was left behind in kind can still be collected later.
  return status === IN_KIND ? { ...placed, status: order.status, inKind } : { ...placed, due, order };
};

/**
 * The file next to the ledger as it is `now`. The ledger keeps every step, price and finished
 * payment for good, but only today's totals. So if the fund has gone on since, those cannot be
 * compared, and the last line says so without judging: it has no "whether it holds".
 */
export function comparedWith(file, now) {
  const { steps, navs, payments, notes } = file;
  const gone = now.steps.length - steps.length;
  const same = (...fields) => fields.every((field) => textOf(now[field]) === textOf(file[field]));
  const each = (list, there, part) => list.every((one, i) => there[i] && textOf(part(one, one)) === textOf(part(there[i], one)));
  const checks = [
    [sealOf(now.steps.slice(0, steps.length)) === sealOf(steps), `the first ${steps.length} steps there are the ${steps.length} steps in the file`],
    [file.name === now.terms.name && same("terms"), "the fund's name and terms are the ones in the file"],
    [each(navs, now.navs, (nav) => nav), "every NAV is the one in the file"],
  ];
  if (gone <= 0) {
    return [
      ...checks,
      [gone === 0 && same("book", "payments", "notes"), "every order, transaction and total is the one in the file"],
      [same("balances"), same("balances") ? "every wallet holds the shares that the file says"
        : "a wallet holds other shares than the file says. Either it sent or received some directly since then, or the file was changed"],
    ];
  }
  return [
    ...checks,
    [each(payments, now.payments, (one, inFile) => (inFile.status === PROPOSED ? proposalOf(one) : one)), "every transaction is the one in the file"],
    [each(notes, now.notes, (one, inFile) => fixedIn(one, inFile.order.status)), "every order is the one in the file"],
    [undefined, `The fund has gone on for ${gone} ${gone === 1 ? "step" : "steps"} since. The ledger keeps only today's totals, so the file's own totals and balances, and what its open orders had earned, are not compared.`],
  ];
}
