// Everything the page shows about a fund, read from the ledger in one go.
import { isComplete, readHistory } from "./history.js";

const range = (from, to) => Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i);

/** `investor` is the wallet whose own papers are wanted, if any. */
export async function readFund(fund, investor) {
  const [sheet, terms, reserves, waitingNav] = await Promise.all(
    ["factsheet", "terms", "reserves", "nav_waiting"].map((name) => fund.read(name)),
  );
  const { book, roles } = sheet;
  const [navs, payments, steps, file, statement] = await Promise.all([
    Promise.all(range(Math.max(1, book.priced - 11), book.priced)
      .map((period) => fund.read("nav_record", { period }))),
    Promise.all(range(Math.max(1, book.payments - 9), book.payments)
      .map(async (number) => ({ number, ...await fund.read("payment", { number }) }))),
    readHistory(fund.address, Object.values(roles)),
    investor && fund.read("wallet", { wallet: investor }),
    investor && fund.read("statement", { wallet: investor }),
  ]);
  return {
    sheet, terms, reserves, waitingNav, navs, payments, steps, file, statement,
    book, roles, sealMatches: isComplete(steps, book),
  };
}
