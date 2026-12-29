import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { readAuditFile } from "../lib/audit.js";
import { assetsOf, currencyOf } from "../lib/inspect.js";
import { sheetsOf } from "../page/workbook.js";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const deployment = JSON.parse(read("../deployment.json"));
const HASH = "ab".repeat(32);

/** The workbook of a real fund with eight periods, by the names of its sheets. */
function workbook(change = () => {}, refused, span = { name: "the whole life", from: 0, to: Infinity }) {
  const ledger = readAuditFile(read("files/eight-periods.json"));
  change(ledger);
  const by = (what) => ledger.steps.find((step) => step.what === what).who;
  const sheets = sheetsOf({
    ledger, span, fund: { address: ledger.fund, name: ledger.name, code: ledger.code },
    roles: { manager: by("payment_proposed"), administrator: by("nav_proposed"), reviewer: by("nav_approved") },
    assets: assetsOf(ledger.terms, deployment), currency: currencyOf(ledger.terms, deployment), readAt: ledger.read_at,
    transactions: { links: new Map([[ledger.steps[0].place, HASH]]), refusals: refused === undefined ? [{ at: 1_798_145_000, who: by("payment_proposed"), why: "Only the reviewer can do this.", hash: HASH }] : refused },
  });
  return { ledger, sheets: Object.fromEntries(sheets.map((sheet) => [sheet.sheet, sheet])) };
}
const column = ({ data }, name) => data[0].findIndex((cell) => cell.value === name);

test("nothing of the fund's history is left out", () => {
  const { ledger, sheets } = workbook();
  const rows = (name) => sheets[name].data.length - 1;
  assert.equal(rows("NAV"), ledger.navs.length);
  assert.equal(rows("Orders"), ledger.notes.length);
  assert.equal(rows("Transactions"), ledger.payments.length);
  assert.equal(rows("Record"), ledger.steps.length);
  assert.equal(rows("Refused calls"), 1);
  for (const { sheet, data, columns } of Object.values(sheets)) {
    for (const row of data) assert.ok(row.length <= columns.length, `${sheet} has a cell without a column`);
  }
});

test("every NAV names the two people who signed it", () => {
  const { ledger, sheets: { NAV } } = workbook();
  const [proposed, approved] = ["Administrator who proposed", "Reviewer who approved"].map((name) => column(NAV, name));
  for (const [i, nav] of ledger.navs.entries()) {
    const step = (what) => ledger.steps.findLast((one) => one.what === what && one.number === nav.period);
    assert.equal(NAV.data[i + 1][proposed].value, step("nav_proposed").who);
    assert.equal(NAV.data[i + 1][approved].value, step("nav_approved").who);
  }
});

test("the formulas add the cells that they should", () => {
  const { sheets: { NAV } } = workbook();
  const at = (name) => {
    const i = column(NAV, name);
    assert.ok(i >= 0 && i < 26, name);
    return String.fromCharCode(65 + i);
  };
  const [first] = NAV.data.slice(1);
  assert.equal(first[column(NAV, "Net asset value, worked out here")].formula,
    `${at("Cash, TUSD")}2+${at("Gold, value")}2+${at("Euro, value")}2-${at("Management fee owed")}2`);
  assert.match(first[column(NAV, "NAV per share, worked out here")].formula,
    new RegExp(`${at("Net asset value")}2/${at("Shares in issue")}2`));
});

test("words from the ledger can never become a formula", () => {
  const { sheets: { Transactions } } = workbook(({ payments }) => { payments[0].memo = "=1+1"; });
  const memo = Transactions.data[1][column(Transactions, "Note")];
  assert.equal(memo.value, "=1+1");
  assert.equal(memo.type, String);
  assert.equal(memo.formula, undefined);
});

test("it never says that nothing was refused when nobody could tell", () => {
  const says = (refused) => workbook(undefined, refused).sheets["Refused calls"].data[1][0].value;
  assert.match(says([]), /^None in this period/);
  assert.match(says(null), /^Not known/);
});
