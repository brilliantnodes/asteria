// The auditor's workbook: a fund's whole history as sheets that a person can read, sort and add up.
// Where Excel can work a figure out again, the cell holds the formula and the contract's own figure
// stands beside it.
import { checksOf } from "../lib/audit.js";
import { hex, transactionPage } from "../lib/network.js";
import { movedOutside, play, statementOf } from "../lib/statements.js";
import { roleName, stepName } from "./format.js";

const ALWAYS = { from: 0, to: Infinity };
const ORDER = ["Open", "Settled", "Cancelled", "Taken back", "Taken in kind"];
const PAYMENT = ["Waiting for the reviewer", "Paid", "Declined", "Withdrawn"];
const PAPER = { fontFamily: "Calibri", fontSize: 11 };
const [INK, WASH] = ["#1d3fbb", "#e4eaec"];

const real = (n, decimals = 7) => Number(n) / 10 ** decimals;
const money = (n) => ({ value: real(n), type: Number, format: "#,##0.00" });
const amount = (n) => ({ value: real(n), type: Number, format: "#,##0.0000000" });
const feedPrice = (n) => (n > 0n ? { value: real(n, 14), type: Number, format: "#,##0.000000" } : text("silent"));
const count = (n) => ({ value: Number(n), type: Number, format: "0" });
const moment = (at) => (at > 0 ? { value: new Date(Number(at) * 1000), type: Date, format: "d mmm yyyy hh:mm:ss" } : null);
// "@" keeps Excel from reading words as numbers or as formulas.
const text = (value) => (value === null || value === undefined || value === "" ? null : { value: String(value), type: String, format: "@" });
const long = (value) => ({ ...text(value), wrap: true, alignVertical: "top" });
const sum = (formula, n, format = "#,##0.00") => ({ formula, value: real(n), type: Number, format });
const link = (hash) => (hash ? {
  formula: `HYPERLINK("${transactionPage(hash)}","${hash.slice(0, 12)}…")`, value: `${hash.slice(0, 12)}…`, type: String,
  textColor: INK, textDecoration: { underline: true },
} : null);
const title = (value) => ({ ...text(value), fontWeight: "bold", fontSize: 14, textColor: INK });
const head = (value) => ({ ...text(value), fontWeight: "bold", backgroundColor: WASH, wrap: true, alignVertical: "center" });

const letter = (i) => (i >= 26 ? letter(Math.floor(i / 26) - 1) : "") + String.fromCharCode(65 + (i % 26));

/** A sheet of rows under one line of headings. `columns` are pairs: a heading and its width. */
const table = (sheet, columns, rows) => ({
  sheet, data: [columns.map(([name]) => head(name)), ...rows], columns: columns.map(([, width]) => ({ width })),
  stickyRowsCount: 1, orientation: "landscape",
});

const span = (seconds) => {
  const [size, word] = seconds >= 86_400n ? [86_400n, "day"] : [60n, "minute"];
  const whole = Number(seconds / size);
  return `${whole} ${word}${whole === 1 ? "" : "s"}`;
};
const percent = (bps) => `${bps / 100}%`;

/**
 * The sheets, as `write-excel-file` takes them. `fund` has the address, name and code. `roles` are
 * the people who run it now. `transactions` has the `links` from steps to transactions and the
 * `refusals`, as far as Stellar's nodes still know them. `refusals` is null if they did not answer.
 */
export function sheetsOf({ ledger, fund, roles, assets, currency, transactions: { links, refusals }, readAt }) {
  const { book, terms, steps, navs, payments, notes, balances } = ledger;
  const accounts = play(ledger);
  const names = new Map(Object.entries(roles).map(([role, who]) => [who, roleName(role)]));
  names.set(fund.address, "The fund");
  Object.keys(balances).forEach((who) => names.has(who) || names.set(who, "Investor"));
  const nameOf = (who) => names.get(who) ?? "Somebody else";
  const stepOf = (what, number) => steps.findLast((step) => step.what === what && step.number === number);
  const signer = (step) => text(step?.who);
  const hashOf = (step) => link(step && links.get(step.place));
  const last = navs.at(-1);

  const purpose = ({ purpose: { tag, values } }) => {
    if (tag === "Buy" || tag === "Sell") return `${tag} ${assets[values[0]].inText}`;
    return tag === "Fee" ? "Management fee" : `Expense, to ${values[0]}`;
  };

  const investors = Object.keys(balances);
  const register = table("Investors", [["Wallet", 62], ["Shares, from the orders", 18], ["Shares sent or received outside the fund", 18],
    ["Shares in the wallet", 18], ["Money put in", 16], ["Money taken out", 16], ["Value at the last price", 16]],
  investors.map((who, i) => {
    const holder = accounts.get(who);
    const it = statementOf(holder, ALWAYS);
    return [text(who), amount(holder.shares), amount(movedOutside(ledger, who, holder)), amount(balances[who]),
      money(it.paidIn), money(it.paidOut), money((balances[who] * (last?.share_price ?? terms.first_price)) / 10_000_000n)];
  }));
  if (investors.length > 0) {
    const all = (i, n, format) => ({ ...sum(`SUM(${letter(i)}2:${letter(i)}${investors.length + 1})`, n, format), fontWeight: "bold" });
    const total = (of) => investors.reduce((so, who) => so + of(who), 0n);
    const flows = investors.map((who) => statementOf(accounts.get(who), ALWAYS));
    register.data.push([{ ...text("Total"), fontWeight: "bold" }, all(1, total((who) => accounts.get(who).shares), "#,##0.0000000"),
      null, all(3, total((who) => balances[who]), "#,##0.0000000"),
      all(4, flows.reduce((so, { paidIn }) => so + paidIn, 0n)), all(5, flows.reduce((so, { paidOut }) => so + paidOut, 0n)), null]);
  }
  register.data.push([], [long("The ledger never holds an investor's name, only a sealed one. The compliance officer has the private files with the names.")]);

  // The columns of the prices: six, then four for each asset, then the totals.
  const first = 6;
  const after = first + assets.length * 4;
  const [cash, fees, nav, navAgain, shares, price, priceAgain] = [5, after, after + 1, after + 2, after + 3, after + 4, after + 5].map(letter);
  const prices = table("Prices", [["Period", 8], ["Proposed", 20], ["Administrator who proposed", 62], ["Approved", 20], ["Reviewer who approved", 62], [`Cash, ${currency}`, 16],
    ...assets.flatMap(({ name, unit }) => [[`${name}, ${unit} held`, 16], [`${name}, price used`, 15], [`${name}, price of the feed`, 15], [`${name}, value`, 16]]),
    ["Fees and costs owed", 13], ["Net asset value", 16], ["Net asset value, worked out here", 16], ["Shares in issue", 18], ["Price of a share", 15],
    ["Price of a share, worked out here", 15], ["No live feed", 9], ["Officer signed too", 10], ["Transaction", 16]],
  navs.map((one, i) => {
    const row = i + 2;
    const [proposed, approved] = [stepOf("nav_proposed", one.period), stepOf("nav_approved", one.period)];
    const values = assets.map((_, a) => `${letter(first + a * 4 + 3)}${row}`);
    return [count(one.period), moment(one.proposed_at), signer(proposed), moment(one.approved_at), signer(approved), amount(one.cash),
      ...one.lines.flatMap((line) => [amount(line.units), feedPrice(line.price), feedPrice(line.feed_price), amount(line.value)]),
      amount(one.fees_due), amount(one.nav), sum(`${[`${cash}${row}`, ...values].join("+")}-${fees}${row}`, one.nav, "#,##0.0000000"),
      amount(one.shares), amount(one.share_price),
      sum(`IF(${shares}${row}=0,${price}${row},ROUNDDOWN(${nav}${row}/${shares}${row},7))`, one.share_price, "#,##0.0000000"),
      text(one.feed_silent ? "Yes" : "No"), text(one.officer_confirmed ? "Yes" : "No"), hashOf(approved)];
  }));

  const orders = table("Orders", [["Investor", 62], ["Order", 8], ["What", 14], ["Placed", 20], ["Period", 8], ["Amount", 18], ["In", 9], ["State", 15],
    ["Price of a share", 15], ["Result so far", 18], ["In", 9], ["Collected so far", 18]],
  notes.map((note) => {
    const { order } = note;
    const buying = order.kind === 0;
    return [text(note.investor), count(note.number), text(buying ? "Subscription" : "Redemption"), moment(order.placed_at), count(order.period),
      amount(order.amount), text(buying ? currency : "Shares"), text(ORDER[order.status]), note.priced ? amount(note.share_price) : text("No price yet"),
      amount(note.due), text(buying ? "Shares" : currency), amount(order.collected)];
  }));

  const ends = ["payment_made", "payment_declined", "payment_withdrawn"];
  const paid = table("Payments", [["Payment", 9], ["What for", 32], ["Amount", 18], ["In", 9], ["Received", 18], ["Note", 34], ["Proposed", 20], ["Manager who proposed", 62],
    ["State", 24], ["Finished", 20], ["Who finished it", 62], ["Transaction", 16]],
  payments.map((payment, i) => {
    const number = i + 1;
    const end = steps.find((step) => ends.includes(step.what) && step.number === number);
    const selling = payment.purpose.tag === "Sell";
    const traded = selling || payment.purpose.tag === "Buy";
    return [count(number), text(purpose(payment)), amount(payment.amount), text(selling ? assets[payment.purpose.values[0]].unit : currency),
      traded && payment.received ? amount(payment.received) : null, text(payment.memo), moment(payment.proposed_at), signer(stepOf("payment_proposed", number)),
      text(PAYMENT[payment.status]), moment(payment.finished_at), signer(end), hashOf(end)];
  }));

  const record = table("Record", [["Step", 7], ["Time", 20], ["Who", 20], ["Their address", 62], ["What they did", 36], ["Number", 9], ["Wallet concerned", 62], ["Note", 34], ["Transaction", 16]],
    steps.map((step) => [count(step.place), moment(step.at), text(nameOf(step.who)), text(step.who), text(stepName(step.what)),
      step.number ? count(step.number) : null, text(step.wallet), text(step.note), hashOf(step)]));

  const refused = table("Refused calls", [["Time", 20], ["Who", 20], ["Their address", 62], ["Why it was refused", 80], ["Transaction", 16]],
    refusals?.length > 0
      ? refusals.map(({ at, who, why, hash }) => [moment(at), text(nameOf(who)), text(who), text(why), link(hash)])
      : [[long(refusals ? "None that Stellar's nodes still know of." : "Not known: Stellar's list of transactions did not answer when this file was saved.")]]);

  const pair = (name, value) => [{ ...text(name), alignVertical: "top" }, value && { align: "left", ...value }];
  const summary = {
    sheet: "Summary", columns: [{ width: 34 }, { width: 84 }], orientation: "landscape", showGridLines: false, data: [
      [title(fund.name)],
      [text("Auditor's file: the fund's whole history, read from Stellar's test network. The money and the shares are worth nothing.")],
      [],
      pair("Contract", text(fund.address)), pair("Code it runs (hash)", text(fund.code)), pair("Read from the ledger", moment(readAt)), pair("Times", text("All times are in UTC")),
      [], [title("Figures")],
      pair("Net assets", money(book.net_assets)), pair("Cash", money(book.cash)), pair("Shares in issue", amount(book.shares)), pair("Last price of a share", amount(last?.share_price ?? terms.first_price)),
      pair("Investors who ever placed an order", count(investors.length)), pair("Periods with a price", count(book.priced)), pair("Payments", count(book.payments)), pair("Steps in the record", count(book.steps)),
      [], [title("Who runs it now")],
      ...Object.entries(roles).map(([role, who]) => pair(roleName(role), text(who))),
      [], [title("Checks made when this file was saved")],
      ...checksOf({ ...ledger, steps: steps.map((step) => ({ ...step, shown: step })) }).slice(1)
        .map(([holds, says]) => pair(holds ? "Holds" : "DOES NOT HOLD", long(says[0].toUpperCase() + says.slice(1)))),
      pair("Seal of the record", text(hex(book.seal))),
      [], [title("How to use this file")],
      pair("Sheets", long("Investors, Prices, Orders, Payments, Record, Refused calls and Rules. The columns “worked out here” hold formulas, next to the contract's own figure.")),
      pair("Transactions", long("The links open Stellar's public explorer. A step has a link only if Stellar's nodes still knew its transaction when this file was saved. The step itself stays in the contract.")),
      pair("Is it genuine?", long("A workbook can be edited. To check the history against the ledger, save the computer's copy from the fund's page and run: npm run check-file -- <file>")),
    ],
  };

  const rules = {
    sheet: "Rules", columns: [{ width: 44 }, { width: 74 }], orientation: "landscape", data: [
      [head("Rule in the terms"), head("What it says")],
      pair("Length of a period", text(span(terms.period))),
      pair("Management fee", text(`${percent(terms.fee_bps)} a year, to ${terms.fee_payee}`)),
      pair("Smallest subscription", money(terms.min_subscription)),
      pair("Price of the first share", money(terms.first_price)),
      pair("Prices against the live feed", text(`At most ${percent(terms.tolerance_bps)} away`)),
      pair("A price that stands still counts as silent after", text(span(terms.price_max_still))),
      pair("Prices when the feed is silent", text(`At most ${percent(terms.silent_move_bps)} from the last ones, and the officer signs too`)),
      pair("Redemption gate", text(`One price pays out ${percent(terms.gate_bps)} of the fund at most`)),
      pair("Shares can be taken in kind after", text(span(terms.exit_after))),
      pair("Largest holding in one asset, when bought", text(`${percent(terms.max_holding_bps)} of the fund`)),
      pair("Expenses and trading losses together", text(`Under ${percent(terms.cost_cap_bps)} a period`)),
      pair("Sanctions lists that must be checked", text(terms.required_lists.join(", "))),
      ...terms.payees.map((payee) => pair("Payee allowed for expenses", text(payee))),
      pair("Share token", text(terms.share)), pair("Money token", text(terms.currency)), pair("Price feed", text(terms.feed)),
      ...assets.map(({ name, token }) => pair(`Asset: ${name}`, text(token))),
    ],
  };
  return [summary, register, prices, orders, paid, record, refused, rules];
}

/** The workbook, ready to save. The library comes only when somebody asks for the file. */
export async function workbookOf(history) {
  const { default: writeExcelFile } = await import("write-excel-file/browser");
  return writeExcelFile(sheetsOf(history), PAPER).toBlob();
}
