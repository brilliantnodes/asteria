// Everything the page shows about a fund, read from the ledger in one go.
import { readEverything } from "./askers.js";
import { isComplete } from "./history.js";

const range = (from, to) => Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i);

/**
 * `investor` is the wallet whose own papers are wanted, if any. With `lastAsked`, and no such
 * wallet, it is the one that asked last to be screened. The fund names an investor to its other
 * people only once somebody has answered them, so one who has just asked must be known here.
 */
export async function readFund(fund, investor, lastAsked = false) {
  const [sheet, terms, reserves, waitingNav, closing] = await Promise.all(
    ["factsheet", "terms", "reserves", "nav_waiting", "closing"].map((name) => fund.read(name)),
  );
  const { book, roles } = sheet;
  const closed = sheet.to_price; // zero if every closed period has its price
  const [navs, payments, steps, orders] = await Promise.all([
    Promise.all(range(Math.max(1, book.priced - 11), book.priced)
      .map((period) => fund.read("nav_record", { period }))),
    Promise.all(range(Math.max(1, book.payments - 9), book.payments)
      .map(async (number) => ({ number, ...await fund.read("payment", { number }) }))),
    readEverything(fund, { book, terms, people: [...Object.values(roles), ...(investor ? [investor] : [])] }),
    closed > 0 ? fund.read("period", { number: closed }) : null,
  ]);
  const asked = lastAsked ? steps.findLast(({ what }) => what === "screening_asked") : undefined;
  const applicant = investor ?? asked?.wallet;
  const [file, statement] = await Promise.all(
    ["wallet", "statement"].map((name) => applicant && fund.read(name, { wallet: applicant })),
  );
  return {
    sheet, terms, reserves, waitingNav, closing, orders, navs, payments, steps, applicant, file, statement,
    book, roles, sealMatches: isComplete(steps, book),
  };
}
