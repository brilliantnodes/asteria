// Statements for a month, a year or a dealing period, for one investor or for the whole fund.
//
// The contract keeps every order, price and payment for good, but only the latest totals. So the
// fund's life is played again here, step by step and with the contract's own rounding, and
// everybody's holding is written down after each step. At the end the totals must be the
// contract's own. If they are not, there is no statement.
import { UNIT } from "./network.js";

const FEED_UNIT = 10n ** 14n;

const REDEEM = 1;
const PAID = 1; // a payment that both people signed
const MOST_PERIODS_PAID = 24; // by one NAV
const range = (from, to) => Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i);
const part = (amount, bps) => (amount * BigInt(bps)) / 10_000n;
const smaller = (a, b) => (a < b ? a : b);
const larger = (a, b) => (a > b ? a : b);

/** Reads what a statement needs and the page does not show anyway: every price, payment and order. */
export async function readLedger(fund, { book, terms, steps }) {
  const asked = steps.filter(({ what }) => what === "subscribed" || what === "redemption_asked");
  const wallets = [...new Set(asked.map(({ wallet }) => wallet))];
  const [navs, payments, notes, balances] = await Promise.all([
    Promise.all(range(1, book.priced).map((period) => fund.read("nav_record", { period }))),
    Promise.all(range(1, book.payments).map((number) => fund.read("payment", { number }))),
    Promise.all(asked.map(({ wallet, number }) => fund.read("note", { investor: wallet, order: number }))),
    Promise.all(wallets.map(async (wallet) => [wallet, (await fund.read("statement", { wallet })).shares])),
  ]);
  return { book, terms, steps, navs, payments, notes, balances: Object.fromEntries(balances) };
}

/** Everybody's holding over the fund's whole life. The fund itself is under `FUND`. */
export const FUND = "fund";
export function play({ book, terms, steps, navs, payments, notes }) {
  const orders = new Map(notes.map((note) => [`${note.investor} ${note.number}`, note]));
  const accounts = new Map([[FUND, newAccount()]]);
  const periods = new Map();
  const fund = { shares: 0n, worth: 0n, price: terms.first_price, queueFrom: 1, takenSinceProposal: { cash: 0n, shares: 0n } };
  const account = (who) => {
    if (!accounts.has(who)) accounts.set(who, newAccount());
    return accounts.get(who);
  };
  const period = (number) => {
    if (!periods.has(number)) periods.set(number, { orders: [], subscribed: 0n, redeeming: 0n, redeemed: 0n, paid: 0n });
    return periods.get(number);
  };
  const investors = () => [...accounts].filter(([who]) => who !== FUND).map(([, held]) => held);
  const writeDown = (at) => {
    investors().forEach((held) => held.points.push({
      at, shares: held.shares, price: fund.price, value: (held.shares * fund.price) / UNIT,
    }));
    accounts.get(FUND).points.push({ at, shares: fund.shares, price: fund.price, value: fund.worth });
  };
  const move = (who, line) => {
    account(who).lines.push(line);
    account(who).shares += line.shares;
  };

  const ordered = ({ wallet, number }) => {
    const note = orders.get(`${wallet} ${number}`);
    const its = period(note.order.period);
    its.orders.push(note);
    account(wallet);
    if (note.order.kind === REDEEM) its.redeeming += note.order.amount;
    else its.subscribed += note.order.amount;
  };

  const takenBack = ({ wallet, number }) => {
    const note = orders.get(`${wallet} ${number}`);
    const its = period(note.order.period);
    its.orders = its.orders.filter((other) => other !== note);
    if (note.order.kind === REDEEM) its.redeeming -= note.order.amount;
    else its.subscribed -= note.order.amount;
  };

  const leftInKind = ({ at, wallet, number }) => {
    const note = orders.get(`${wallet} ${number}`);
    const [slice] = note.order.in_kind;
    const its = period(note.order.period);
    const done = its.redeeming > 0n ? (its.redeemed * note.order.amount) / its.redeeming : 0n;
    const earned = its.redeeming > 0n ? (its.paid * note.order.amount) / its.redeeming : 0n;
    its.redeeming -= note.order.amount;
    its.redeemed -= done;
    its.paid -= earned;
    its.orders = its.orders.filter((other) => other !== note);
    const worth = (fund.worth * slice.shares) / fund.shares;
    fund.worth -= worth;
    fund.shares -= slice.shares;
    fund.takenSinceProposal.cash += slice.cash;
    fund.takenSinceProposal.shares += slice.shares;
    const line = { at, what: "in_kind", number, shares: -slice.shares, price: fund.price, slice };
    const before = (account(wallet).shares * fund.price) / UNIT;
    const after = ((account(wallet).shares - slice.shares) * fund.price) / UNIT;
    move(wallet, { ...line, money: before - after });
    move(FUND, { ...line, number: 0, money: worth });
    writeDown(at);
  };

  const approved = ({ at, number }) => {
    const nav = navs[number - 1];
    const its = period(number);
    if (nav.shares !== fund.shares + fund.takenSinceProposal.shares || !addsUp(nav, terms)) throw disagreement();
    // Whoever holds shares now has borne the fee of the time since the last price.
    const charge = (held) => (nav.shares > 0n ? (nav.fee * held.shares) / nav.shares : 0n);
    investors().forEach((held) => held.costs.push({ at, what: "fee", money: charge(held) }));
    const left = (total) => (nav.shares > 0n ? (total * fund.shares) / nav.shares : total);
    accounts.get(FUND).costs.push({ at, what: "fee", money: left(nav.fee) });
    fund.price = nav.share_price;
    fund.worth = left(nav.nav);
    const gate = larger(part(fund.worth, terms.gate_bps), terms.gate_floor);
    let cash = nav.cash - fund.takenSinceProposal.cash;

    let issued = 0n;
    if (its.subscribed > 0n) {
      issued = nav.shares > 0n
        ? (its.subscribed * nav.shares) / nav.nav
        : (its.subscribed * UNIT) / terms.first_price;
      cash += its.subscribed;
      fund.worth += its.subscribed;
      its.orders.filter(({ order }) => order.kind !== REDEEM).forEach(({ investor, number: order, order: { amount }, due }) =>
        move(investor, { at, what: "bought", number: order, period: number, shares: due, money: amount, price: nav.share_price }));
      move(FUND, { at, what: "bought", number: 0, period: number, shares: issued, money: its.subscribed, price: nav.share_price });
    }

    const paid = payRedemptions(nav, gate, cash);
    fund.worth -= paid.money;
    fund.shares += issued - paid.shares;
    if (paid.shares > 0n) {
      move(FUND, { at, what: "sold", number: 0, period: number, shares: -paid.shares, money: paid.money, price: nav.share_price });
    }
    writeDown(at);
  };

  /** Oldest period first, as far as the gate and the cash allow. */
  function payRedemptions(nav, gate, cash) {
    const all = { shares: 0n, money: 0n };
    const last = Math.min(nav.period, fund.queueFrom + MOST_PERIODS_PAID - 1);
    for (; fund.queueFrom <= last; fund.queueFrom++) {
      const its = period(fund.queueFrom);
      const wanted = its.redeeming - its.redeemed;
      if (wanted === 0n) continue;
      const limit = nav.period - fund.queueFrom >= terms.gate_max_wait ? cash : smaller(gate, cash);
      const full = (wanted * nav.nav) / nav.shares;
      const shares = full <= limit ? wanted : (limit * nav.shares) / nav.nav;
      const money = full <= limit ? full : (shares * nav.nav) / nav.shares;
      const before = { ...its };
      its.redeemed += shares;
      its.paid += money;
      its.orders.filter(({ order }) => order.kind === REDEEM).forEach(({ investor, number, order: { amount } }) => {
        const mine = (total) => (total * amount) / its.redeeming;
        const line = { shares: mine(before.redeemed) - mine(its.redeemed), money: mine(its.paid) - mine(before.paid) };
        if (line.shares < 0n) {
          move(investor, { at: Number(nav.approved_at), what: "sold", number, period: nav.period, price: nav.share_price, ...line });
        }
      });
      cash -= money;
      gate = larger(gate - money, 0n);
      all.shares += shares;
      all.money += money;
      if (shares < wanted) break;
    }
    return all;
  }

  const spent = ({ at, number }) => {
    const { purpose, amount, status } = payments[number - 1];
    if (purpose.tag !== "Expense" || status !== PAID) return;
    investors().forEach((held) => held.costs.push({
      at, what: "expense", money: fund.shares > 0n ? (amount * held.shares) / fund.shares : 0n,
    }));
    accounts.get(FUND).costs.push({ at, what: "expense", money: amount });
  };

  const plays = {
    subscribed: ordered,
    redemption_asked: ordered,
    order_cancelled: takenBack,
    order_reclaimed: takenBack,
    left_in_kind: leftInKind,
    nav_proposed: () => { fund.takenSinceProposal = { cash: 0n, shares: 0n }; },
    nav_approved: approved,
    payment_made: spent,
  };
  for (const step of steps) plays[step.what]?.({ ...step, at: Number(step.at) });
  check(book, fund, periods);
  return accounts;
}

const newAccount = () => ({ shares: 0n, points: [], lines: [], costs: [] });

/** The totals must be the contract's, and each redemption must have earned what its note says. */
function check(book, fund, periods) {
  const same = fund.shares === book.shares && fund.worth === book.net_assets
    && [...periods.values()].every((its) => its.orders.every(({ order, due }) =>
      order.kind !== REDEEM || due === (its.paid * order.amount) / its.redeeming));
  if (!same) throw disagreement();
}

const disagreement = () =>
  new Error("The figures worked out here do not agree with the contract, so there is no statement.");

/** A price record on its own: what the fund held, less the fee it owed, gives the price of a share. */
const addsUp = ({ cash, lines, fees_due: owed, nav, shares, share_price: price }, terms) =>
  lines.every((line) => line.value === (line.units * line.price) / FEED_UNIT)
  && nav === lines.reduce((total, { value }) => total + value, cash) - owed
  && price === (shares > 0n ? (nav * UNIT) / shares : terms.first_price);

/**
 * What a wallet has today beyond what its orders explain. A share is an ordinary Stellar asset, so
 * two approved wallets can send shares to each other, and the fund's history does not see it.
 */
export function movedOutside({ book, notes, balances }, who, account) {
  const elsewhere = notes.filter(({ investor, order }) => investor === who && order.status === 0)
    .map((note) => {
      if (note.order.kind === REDEEM) return note.still_waiting; // with the fund, not yet paid
      return note.order.period <= book.priced ? note.to_collect : 0n;
    });
  return balances[who] - account.shares + elsewhere.reduce((all, shares) => all + shares, 0n);
}

/** Dollars that wait for a price. They are not in the fund yet, so no statement counts them. */
export const waitingMoney = ({ book, notes }, who) => notes
  .filter(({ investor, order }) => (who === FUND || investor === who)
    && order.kind !== REDEEM && order.status === 0 && order.period > book.priced)
  .reduce((all, { order }) => all + order.amount, 0n);

const sum = (lines) => lines.reduce((total, { money }) => total + money, 0n);
const NOTHING = { shares: 0n, price: 0n, value: 0n };

/** What happened to one holding from one moment up to another, which is not included. */
export function statementOf(account, { from, to }) {
  const inside = ({ at }) => at >= from && at < to;
  const opening = account.points.findLast(({ at }) => at < from) ?? NOTHING;
  const closing = account.points.findLast(({ at }) => at < to) ?? NOTHING;
  const lines = account.lines.filter(inside);
  const costs = account.costs.filter(inside);
  const [paidIn, paidOut] = [true, false].map((into) => sum(lines.filter(({ what }) => (what === "bought") === into)));
  // The price at the start is the one the holding began with, or the first one paid.
  const first = opening.shares > 0n ? opening.price : lines[0]?.price;
  const last = closing.shares > 0n ? closing.price : lines.at(-1)?.price;
  return {
    opening, closing, lines, paidIn, paidOut,
    gain: closing.value - opening.value - paidIn + paidOut,
    fees: sum(costs.filter(({ what }) => what === "fee")),
    expenses: sum(costs.filter(({ what }) => what === "expense")),
    firstPrice: first,
    lastPrice: last,
    change: first && last ? Number(last) / Number(first) - 1 : null,
  };
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September",
  "October", "November", "December"];
/** Months begin at midnight UTC, so that everybody gets the same statement. */
const monthStart = (year, month) => Date.UTC(year, month) / 1000;

/** Every month and year since the fund opened, and every period with a price. Newest first. */
export function spansOf({ steps, navs }, now) {
  const opened = new Date(Number(steps[0].at) * 1000);
  const today = new Date(now * 1000);
  const span = (id, name, from, to) => ({ id, name, from, to, unfinished: to > now });
  const months = [];
  for (let n = opened.getUTCFullYear() * 12 + opened.getUTCMonth(); n <= today.getUTCFullYear() * 12 + today.getUTCMonth(); n++) {
    const [year, month] = [Math.floor(n / 12), n % 12];
    months.push({
      ...span(`${year}-${String(month + 1).padStart(2, "0")}`, `${MONTHS[month]} ${year}`, monthStart(year, month), monthStart(year, month + 1)),
      year,
    });
  }
  const years = range(opened.getUTCFullYear(), today.getUTCFullYear())
    .map((year) => ({
      ...span(`${year}`, `Year ${year}`, monthStart(year, 0), monthStart(year + 1, 0)),
      months: months.filter((month) => month.year === year),
    }));
  // A period's own statement starts after the price before it, and ends with its own price.
  const periods = navs.map((nav, i) => span(
    `period-${nav.period}`, `Dealing period ${nav.period}`,
    i > 0 ? Number(navs[i - 1].approved_at) + 1 : Number(steps[0].at), Number(nav.approved_at) + 1,
  ));
  return { months: months.reverse(), years: years.reverse(), periods: periods.reverse() };
}
