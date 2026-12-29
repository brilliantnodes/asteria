// The auditor's workbook: a fund's history in a year, or between any two days, as sheets that a
// person can read, sort and add up. The manager gets the whole fund, an investor only their own part.
// Where Excel can work a figure out again, the cell holds the formula and the contract's own figure
// stands beside it.
import { checksOf } from "../lib/audit.js";
import { hex, transactionPage } from "../lib/network.js";
import { concerns, deviation } from "../lib/books.js";
import { FUND, movedOutside, play, statementOf } from "../lib/statements.js";
import { roleName, stepName } from "./format.js";

const ORDER = ["Open", "Settled", "Cancelled", "Taken back", "Taken in kind"];
const DONE = 1;
const MANY = "#,##0.0000000";
const MOVES = { bought: "Bought", sold: "Sold", in_kind: "Taken in kind" };
const STATE = ["Waiting for the reviewer", "Done", "Rejected", "Withdrawn"];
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
 * The sheets, as `write-excel-file` takes them. `span` is the period: its name, and the seconds it
 * goes from and up to. `fund` has the address, name and code. `roles` are
 * the people who run it now. `transactions` has the `links` from steps to transactions and the
 * `refusals`, as far as Stellar's nodes still know them. `refusals` is null if they did not answer.
 * With an `investor`, a wallet, the sheets hold only what this investor did and the NAVs they dealt at.
 */
export function sheetsOf({ ledger, span: period, investor, fund, roles, assets, currency, transactions: { links, refusals }, readAt }) {
  const { book, terms, steps, notes, balances } = ledger;
  const accounts = play(ledger);
  const inside = (at) => Number(at) >= period.from && Number(at) < period.to;
  // A NAV belongs to the period that its prices are from.
  const navs = ledger.navs.filter(({ closed_at: at }) => inside(at));
  const payments = ledger.payments.map((payment, i) => ({ ...payment, number: i + 1 }))
    .filter(({ proposed_at: from, finished_at: to }) => inside(from) || inside(to));
  const names = new Map(Object.entries(roles).map(([role, who]) => [who, roleName(role)]));
  names.set(fund.address, "The fund");
  Object.keys(balances).forEach((who) => names.has(who) || names.set(who, "Investor"));
  const nameOf = (who) => names.get(who) ?? "Somebody else";
  const stepOf = (what, number) => steps.findLast((step) => step.what === what && step.number === number);
  const signer = (step) => text(step?.who);
  const hashOf = (step) => link(step && links.get(step.place));
  const whole = statementOf(accounts.get(investor ?? FUND), period);

  const purpose = ({ purpose: { tag, values } }) => {
    if (tag === "Buy" || tag === "Sell") return `${tag} ${assets[values[0]].inText}`;
    return tag === "Fee" ? "Management fee" : `Bill, to ${values[0]}`;
  };

  const investors = Object.keys(balances).filter((who) => !investor || who === investor);
  const flows = investors.map((who) => statementOf(accounts.get(who), period));
  const register = table(investor ? "Account" : "Investors", [["Wallet", 62], ["Shares at the start", 18], ["Value at the start", 16], ["Money put in", 16], ["Money taken out", 16],
    ["Gain or loss", 16], ["Shares at the end", 18], ["Value at the end", 16], ["Value at the end, worked out here", 16],
    ["Shares sent or received outside the fund, until today", 18], ["Shares in the wallet today", 18]],
  investors.map((who, i) => {
    const [it, row] = [flows[i], i + 2];
    return [text(who), amount(it.opening.shares), money(it.opening.value), money(it.paidIn), money(it.paidOut), money(it.gain),
      amount(it.closing.shares), money(it.closing.value), sum(`C${row}+D${row}-E${row}+F${row}`, it.closing.value),
      amount(movedOutside(ledger, who, accounts.get(who))), amount(balances[who])];
  }));
  if (!investor && investors.length > 0) {
    const all = (i, of, format) => ({
      ...sum(`SUM(${letter(i)}2:${letter(i)}${investors.length + 1})`, flows.reduce((so, it) => so + of(it), 0n), format), fontWeight: "bold",
    });
    register.data.push([{ ...text("Total"), fontWeight: "bold" }, all(1, (it) => it.opening.shares, MANY), all(2, (it) => it.opening.value),
      all(3, (it) => it.paidIn), all(4, (it) => it.paidOut), all(5, (it) => it.gain), all(6, (it) => it.closing.shares, MANY), all(7, (it) => it.closing.value)]);
  }
  register.data.push([], [long("The ledger never holds an investor's name, only a sealed one. The compliance officer has the private files with the names.")]);

  // The columns of the prices: seven, then four for each asset, then the totals.
  const first = 7;
  const after = first + assets.length * 4;
  const [cash, fees, nav, navAgain, shares, price, priceAgain] = [6, after, after + 1, after + 2, after + 3, after + 4, after + 5].map(letter);
  const prices = table("NAV", [["Period", 8], ["Closed, the moment of the prices", 20], ["Proposed", 20], ["Administrator who proposed", 62], ["Approved", 20], ["Reviewer who approved", 62], [`Cash, ${currency}`, 16],
    ...assets.flatMap(({ name, unit }) => [[`${name}, ${unit} held`, 16], [`${name}, price used`, 15], [`${name}, Reflector's price at the close`, 15], [`${name}, value`, 16]]),
    ["Management fee owed", 13], ["Net asset value", 16], ["Net asset value, worked out here", 16], ["Shares in issue", 18], ["NAV per share", 15],
    ["NAV per share, worked out here", 15], ["No price from the feed", 9], ["Officer signed too", 10], ["On the ledger", 16]],
  navs.map((one, i) => {
    const row = i + 2;
    const [proposed, approved] = [stepOf("nav_proposed", one.period), stepOf("nav_approved", one.period)];
    const values = assets.map((_, a) => `${letter(first + a * 4 + 3)}${row}`);
    return [count(one.period), moment(one.closed_at), moment(one.proposed_at), signer(proposed), moment(one.approved_at), signer(approved), amount(one.cash),
      ...one.lines.flatMap((line) => [amount(line.units), feedPrice(line.price), feedPrice(line.feed_price), amount(line.value)]),
      amount(one.fees_due), amount(one.nav), sum(`${[`${cash}${row}`, ...values].join("+")}-${fees}${row}`, one.nav, "#,##0.0000000"),
      amount(one.shares), amount(one.share_price),
      sum(`IF(${shares}${row}=0,${price}${row},ROUNDDOWN(${nav}${row}/${shares}${row},7))`, one.share_price, "#,##0.0000000"),
      text(one.feed_silent ? "Yes" : "No"), text(one.officer_confirmed ? "Yes" : "No"), hashOf(approved)];
  }));

  const orders = table("Orders", [["Investor", 62], ["Order", 8], ["What", 14], ["Placed", 20], ["Period", 8], ["Amount", 18], ["In", 9], ["State", 15],
    ["NAV per share", 15], ["Result so far", 18], ["In", 9], ["Collected so far", 18]],
  notes.filter(({ investor: who, number, order }) => investors.includes(who) && (inside(order.placed_at)
    || accounts.get(who).lines.some((line) => line.number === number && inside(line.at)))).map((note) => {
    const { order } = note;
    const buying = order.kind === 0;
    return [text(note.investor), count(note.number), text(buying ? "Subscription" : "Redemption"), moment(order.placed_at), count(order.period),
      amount(order.amount), text(buying ? currency : "Shares"), text(ORDER[order.status]), note.priced ? amount(note.share_price) : text("No NAV yet"),
      amount(note.due), text(buying ? "Shares" : currency), amount(order.collected)];
  }));

  const ends = ["payment_made", "payment_declined", "payment_withdrawn"];
  const paid = table("Transactions", [["Number", 9], ["What for", 32], ["Amount", 18], ["In", 9], ["Received", 18], ["Price, dollars", 15], ["Live price then", 15],
    ["Deviation from the live price", 13], ["Note", 34], ["Proposed", 20], ["Manager who proposed", 62], ["State", 24], ["Signed by", 24], ["Finished", 20],
    ["Who finished it", 62], ["On the ledger", 16]],
  payments.map((payment) => {
    const { number } = payment;
    const end = steps.find((step) => ends.includes(step.what) && step.number === number);
    const selling = payment.purpose.tag === "Sell";
    const traded = selling || payment.purpose.tag === "Buy";
    const waited = stepOf("payment_proposed", number);
    const [, asked] = payment.purpose.values ?? [];
    return [count(number), text(purpose(payment)), amount(payment.amount), text(selling ? assets[payment.purpose.values[0]].unit : currency),
      traded && payment.received ? amount(payment.received) : null, traded ? feedPrice(asked) : null, traded ? feedPrice(payment.live_price) : null,
      traded ? { value: deviation(asked, payment.live_price) / 10_000, type: Number, format: "0.00%" } : null, text(payment.memo), moment(payment.proposed_at),
      signer(waited ?? end), text(STATE[payment.status]), payment.status === DONE ? text(waited ? "Manager and reviewer" : "Manager") : null,
      moment(payment.finished_at), signer(end), hashOf(end)];
  }));

  const record = table("Record", [["Step", 7], ["Time", 20], ["Who", 20], ["Their address", 62], ["What they did", 36], ["Number", 9], ["Wallet concerned", 62], ["Note", 34], ["On the ledger", 16]],
    steps.filter((step) => inside(step.at) && (!investor || concerns(investor, step))).map((step) => [count(step.place), moment(step.at), text(nameOf(step.who)), text(step.who), text(stepName(step, roles)),
      step.number ? count(step.number) : null, text(step.wallet), text(step.note), hashOf(step)]));

  const refusedThen = refusals?.filter(({ at, who }) => inside(at) && (!investor || who === investor));
  const refused = table("Refused calls", [["Time", 20], ["Who", 20], ["Their address", 62], ["Why it was refused", 80], ["On the ledger", 16]],
    refusedThen?.length > 0
      ? refusedThen.map(({ at, who, why, hash }) => [moment(at), text(nameOf(who)), text(who), text(why), link(hash)])
      : [[long(refusals ? "None in this period that Stellar's nodes still know of." : "Not known: Stellar's list of transactions did not answer when this file was saved.")]]);

  // Every change of an investor's holding, with the number of shares after it.
  const moves = investor && table("Bought and sold", [["Date", 20], ["What", 22], ["Order", 8], ["Shares", 18], ["NAV per share", 15], ["Dollars", 16], ["Shares held after it", 18]], [
    [moment(period.from > 0 ? period.from : steps[0].at), text("Held at the start"), null, amount(whole.opening.shares), null, null, sum("D2", whole.opening.shares, MANY)],
    ...whole.lines.map((line, i) => {
      const held = whole.lines.slice(0, i + 1).reduce((all, { shares }) => all + shares, whole.opening.shares);
      return [moment(line.at), text(MOVES[line.what]), count(line.number), amount(line.shares), amount(line.price),
        money(line.what === "bought" ? line.money : -line.money), sum(`G${i + 2}+D${i + 3}`, held, MANY)];
    }),
  ]);
  const ownPrices = investor && table("NAV", [["Period", 8], ["Closed, the moment of the prices", 20], ["NAV per share", 15], ["Administrator who proposed", 62],
    ["Reviewer who approved", 62], ["Approved", 20], ["On the ledger", 16]],
  navs.map((one) => {
    const approved = stepOf("nav_approved", one.period);
    return [count(one.period), moment(one.closed_at), amount(one.share_price), signer(stepOf("nav_proposed", one.period)), signer(approved), moment(one.approved_at), hashOf(approved)];
  }));

  const pair = (name, value) => [{ ...text(name), alignVertical: "top" }, value && { align: "left", ...value }];
  const summary = {
    sheet: "Summary", columns: [{ width: 34 }, { width: 84 }], orientation: "landscape", showGridLines: false, data: [
      [title(fund.name)],
      [{ ...text(`Auditor's file${investor ? " of one investor" : ""}: ${period.name}`), fontWeight: "bold", fontSize: 12 }],
      [text("Read from Stellar's test network. The money and the shares are worth nothing.")],
      [],
      ...(investor ? [pair("The investor's wallet", text(investor))] : []),
      pair("Contract", text(fund.address)), pair("Code it runs (hash)", text(fund.code)), pair("Read from the ledger", moment(readAt)), pair("Times", text("All times are in UTC")),
      [], [title("Figures")],
      pair(investor ? "Value at the start" : "Net assets at the start", money(whole.opening.value)),
      pair(investor ? "Money put in" : "Money that came in", money(whole.paidIn)), pair(investor ? "Money taken out" : "Money that went out", money(whole.paidOut)),
      pair("Gain or loss after costs", money(whole.gain)), pair(investor ? "Value at the end" : "Net assets at the end", money(whole.closing.value)),
      pair(investor ? "Shares at the end" : "Shares in issue at the end", amount(whole.closing.shares)), pair("NAV per share at the end", amount(whole.closing.price || terms.first_price)),
      pair(investor ? "Part of the management fee" : "Management fee", money(whole.fees)), pair(investor ? "Part of the bills" : "Bills", money(whole.expenses)),
      pair("Dealing periods with a NAV", count(navs.length)), ...(investor ? [] : [pair("Transactions", count(payments.length))]), pair("Steps in the record", count(record.data.length - 1)),
      [], [title("Who runs it now")],
      ...Object.entries(roles).map(([role, who]) => pair(roleName(role), text(who))),
      [], [title("Checks of the fund's whole life, made when this file was saved")],
      ...checksOf({ ...ledger, steps: steps.map((step) => ({ ...step, shown: step })) }).slice(1)
        .map(([holds, says]) => pair(holds ? "Holds" : "DOES NOT HOLD", long(says[0].toUpperCase() + says.slice(1)))),
      pair("Seal of the record", text(hex(book.seal))),
      [], [title("How to use this file")],
      pair("Sheets", long(`${investor
        ? "Account, Bought and sold, Orders, NAV, Record, Refused calls and Rules. They hold only what this investor did, and nobody else's orders."
        : "Investors, NAV, Orders, Transactions, Record, Refused calls and Rules."} The columns “worked out here” hold formulas, next to the contract's own figure. A NAV, and the shares dealt at it, count on the day when the period closed.`)),
      pair("Links", long("The links open Stellar's public explorer. A step has a link only if Stellar's nodes still knew its transaction when this file was saved. The step itself stays in the contract.")),
      pair("Is it genuine?", long(investor
        ? "A workbook can be edited. The investor's statement has a code to scan: it opens the fund's page, which works the same figures out from the ledger again."
        : "A workbook can be edited. To check the history against the ledger, save the computer's copy from the fund's page and run: npm run check-file -- <file>")),
    ],
  };

  const rules = {
    sheet: "Rules", columns: [{ width: 44 }, { width: 74 }], orientation: "landscape", data: [
      [head("Rule in the terms"), head("What it says")],
      pair("Length of a period", text(span(terms.period))),
      pair("Management fee", text(`${percent(terms.fee_bps)} a year, to ${terms.fee_payee}`)),
      pair("Smallest subscription", money(terms.min_subscription)),
      pair("Price of the first share", money(terms.first_price)),
      pair("Earliest close of a period", text(terms.min_period > 0n ? `${span(terms.min_period)} after the one before` : "at any time, by the administrator")),
      pair("Prices of a NAV", text("Exactly those of the feed at the moment when the period closed")),
      pair("A NAV has to be signed within", text(span(terms.sign_within))),
      pair("The manager trades alone", text(`Up to ${percent(terms.tolerance_bps)} from the live price`)),
      pair("A price that stands still counts as silent after", text(span(terms.price_max_still))),
      pair("Prices when the feed is silent", text(`At most ${percent(terms.silent_move_bps)} from the last ones, and the officer signs too`)),
      pair("Redemption gate", text(`One NAV pays out ${percent(terms.gate_bps)} of the fund at most`)),
      pair("Shares can be taken in kind after", text(span(terms.exit_after))),
      pair("Largest holding in one asset, when bought", text(`${percent(terms.max_holding_bps)} of the fund`)),
      pair("Bills and trading losses together", text(`Under ${percent(terms.cost_cap_bps)} a period`)),
      pair("Sanctions lists that must be checked", text(terms.required_lists.join(", "))),
      ...terms.payees.map((payee) => pair("Payee allowed for bills", text(payee))),
      pair("Share token", text(terms.share)), pair("Money token", text(terms.currency)), pair("Price feed", text(terms.feed)),
      ...assets.map(({ name, token }) => pair(`Asset: ${name}`, text(token))),
    ],
  };
  return investor ? [summary, register, moves, orders, ownPrices, record, refused, rules] : [summary, register, prices, orders, paid, record, refused, rules];
}

/** The workbook, ready to save. The library comes only when somebody asks for the file. */
export async function workbookOf(history) {
  const { default: writeExcelFile } = await import("write-excel-file/browser");
  return writeExcelFile(sheetsOf(history), PAPER).toBlob();
}
