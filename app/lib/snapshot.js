// Everything the page shows about a fund, read from the ledger in one go.
import { readEverything } from "./askers.js";
import { isComplete } from "./history.js";

/**
 * What the fund says about itself. Each fact is a question of its own, and the ledger can move on
 * between two answers: then the fund is waiting for a NAV, and the prices of its close are not
 * there yet. So this asks again until the answers fit together.
 */
export async function readFacts(fund, { tries = 6, wait = 1000 } = {}) {
  const [sheet, terms, reserves, waitingNav, closing] = await Promise.all(
    ["factsheet", "terms", "reserves", "nav_waiting", "closing"].map((name) => fund.read(name)),
  );
  const navFits = sheet.nav_waiting ? waitingNav?.period === sheet.to_price : !waitingNav;
  const closeFits = sheet.to_price === 0 || closing?.period === sheet.to_price;
  if (navFits && closeFits) return { sheet, terms, reserves, waitingNav, closing };
  if (tries <= 1) throw new Error("The test network gives answers about this fund that do not fit together. Please try again in a minute.");
  await new Promise((done) => { setTimeout(done, wait); });
  return readFacts(fund, { tries: tries - 1, wait });
}

const range = (from, to) => Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i);

/**
 * `investor` is the wallet whose own papers are wanted, if any. With `lastAsked`, and no such
 * wallet, it is the one that asked last to be screened. The fund names an investor to its other
 * people only once somebody has answered them, so one who has just asked must be known here.
 */
export async function readFund(fund, investor, lastAsked = false) {
  const { sheet, terms, reserves, waitingNav, closing } = await readFacts(fund);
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
