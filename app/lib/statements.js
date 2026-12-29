// Statements for a month, a year or a dealing period, for one investor or for the whole fund.
//
// The contract keeps every order, price and payment for good, but only the latest totals. So the
// fund's life is played again here, step by step and with the contract's own rounding, and
// everybody's holding is written down after each step. At the end the totals must be the
// contract's own. If they are not, there is no statement.
//
// A price speaks of the moment its period closed, not of the moment somebody signed it. So on
// paper everything it settles has the date of the close: the shares bought and sold, their price
// and the fee.
import { readFund } from "./snapshot.js";
import { isAddress, UNIT } from "./network.js";

const FEED_UNIT = 10n ** 14n;

const REDEEM = 1;
const PAID = 1; // a payment that was made
const MOST_PERIODS_PAID = 24; // by one NAV
const range = (from, to) => Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i);
const part = (amount, bps) => (amount * BigInt(bps)) / 10_000n;
const smaller = (a, b) => (a < b ? a : b);
const larger = (a, b) => (a > b ? a : b);

/**
 * Reads all of a fund, for statements and for the auditor's file. It takes a moment, and if the
 * fund goes on meanwhile, the pieces do not fit together. Then it reads again.
 */
export async function readLedger(fund, investor) {
  for (let look = 1; look <= 4; look++) {
    const seen = await readFund(fund, investor);
    if (!seen.sealMatches && seen.steps.length <= seen.book.steps) {
      throw new Error("Not every step of the fund's history was found.");
    }
    if (!seen.sealMatches) continue;
    const ledger = await readRest(fund, seen);
    const { book } = await fund.read("factsheet");
    if (book.steps === seen.book.steps) return ledger;
  }
  throw new Error("The fund is busy at the moment. Please try again in a minute.");
}

/** Every price, payment and order, and what each investor's wallet holds today. */
async function readRest(fund, { book, terms, steps }) {
  const asked = steps.filter(({ what }) => what === "subscribed" || what === "redemption_asked");
  const wallets = [...new Set(asked.map(({ wallet }) => wallet))];
  const [closing, navs, payments, notes, balances] = await Promise.all([
    fund.read("closing"),
    Promise.all(range(1, book.priced).map((period) => fund.read("nav_record", { period }))),
    Promise.all(range(1, book.payments).map((number) => fund.read("payment", { number }))),
    Promise.all(asked.map(({ wallet, number }) => fund.read("note", { investor: wallet, order: number }))),
    Promise.all(wallets.map(async (wallet) => [wallet, (await fund.read("statement", { wallet })).shares])),
  ]);
  return { book, terms, steps, closing, navs, payments, notes, balances: Object.fromEntries(balances) };
}

/** Everybody's holding over the fund's whole life. The fund itself is under `FUND`. */
export const FUND = "fund";
export function play({ book, terms, steps, navs, payments, notes }) {
  const orders = new Map(notes.map((note) => [`${note.investor} ${note.number}`, note]));
  const accounts = new Map([[FUND, newAccount()]]);
  const periods = new Map();
  const events = []; // what gave the shares a price or changed their number, for the second half
  let placed = 0;
  // `left` is how many shares left in kind since the last close, and `cash` how the cash changed.
  const fund = { shares: 0n, worth: 0n, queueFrom: 1, closedBy: 0, left: 0n, cash: 0n };
  const account = (who) => {
    if (!accounts.has(who)) accounts.set(who, newAccount());
    return accounts.get(who);
  };
  const period = (number) => {
    if (!periods.has(number)) periods.set(number, { orders: [], subscribed: 0n, redeeming: 0n, redeemed: 0n, paid: 0n });
    return periods.get(number);
  };
  const wait = (who, at, money) => [who, FUND].forEach((one) => account(one).waits.push({ at, money }));

  const ordered = ({ at, wallet, number }) => {
    const note = orders.get(`${wallet} ${number}`);
    placed += 1;
    const its = period(note.order.period);
    its.orders.push(note);
    account(wallet);
    if (note.order.kind === REDEEM) its.redeeming += note.order.amount;
    else {
      its.subscribed += note.order.amount;
      wait(wallet, at, note.order.amount);
    }
  };

  const takenBack = ({ at, wallet, number }) => {
    const note = orders.get(`${wallet} ${number}`);
    const its = period(note.order.period);
    its.orders = its.orders.filter((other) => other !== note);
    if (note.order.kind === REDEEM) its.redeeming -= note.order.amount;
    else {
      its.subscribed -= note.order.amount;
      wait(wallet, at, -note.order.amount);
    }
  };

  const leftInKind = ({ at, wallet, number, place }) => {
    const note = orders.get(`${wallet} ${number}`);
    const [slice] = note.order.in_kind;
    const its = period(note.order.period);
    const done = its.redeeming > 0n ? (its.redeemed * note.order.amount) / its.redeeming : 0n;
    const earned = its.redeeming > 0n ? (its.paid * note.order.amount) / its.redeeming : 0n;
    its.redeeming -= note.order.amount;
    its.redeemed -= done;
    its.paid -= earned;
    its.orders = its.orders.filter((other) => other !== note);
    fund.worth -= (fund.worth * slice.shares) / fund.shares;
    fund.shares -= slice.shares;
    fund.left += slice.shares;
    fund.cash -= slice.cash;
    events.push({ place, at, exit: { wallet, number, slice } });
  };

  const closed = ({ place }) => Object.assign(fund, { closedBy: place, left: 0n, cash: 0n });

  const approved = ({ number }) => {
    const nav = navs[number - 1];
    const at = Number(nav.closed_at);
    const its = period(number);
    if (nav.shares !== fund.shares + fund.left || !addsUp(nav, terms)) throw disagreement();
    const lines = [];
    fund.worth = nav.shares > 0n ? (nav.nav * fund.shares) / nav.shares : nav.nav;
    const gate = larger(part(fund.worth, terms.gate_bps), terms.gate_floor);
    let cash = nav.cash + fund.cash;

    let issued = 0n;
    if (its.subscribed > 0n) {
      issued = nav.shares > 0n
        ? (its.subscribed * nav.shares) / nav.nav
        : (its.subscribed * UNIT) / terms.first_price;
      cash += its.subscribed;
      fund.worth += its.subscribed;
      const buyers = its.orders.filter(({ order }) => order.kind !== REDEEM);
      if (!fairlyShared(issued, its.subscribed, buyers)) throw disagreement();
      buyers.forEach(({ investor, number: order, order: { amount }, due }) => {
        lines.push({ who: investor, what: "bought", number: order, shares: due, money: amount });
        wait(investor, at, -amount);
      });
      lines.push({ who: FUND, what: "bought", number: 0, shares: issued, money: its.subscribed });
    }

    const paid = payRedemptions(nav, gate, cash);
    lines.push(...paid.lines);
    fund.worth -= paid.money;
    fund.shares += issued - paid.shares;
    if (paid.shares > 0n) lines.push({ who: FUND, what: "sold", number: 0, shares: -paid.shares, money: paid.money });
    events.push({ place: fund.closedBy, at, nav, lines });
  };

  /** Oldest period first, as far as the gate and the cash allow. */
  function payRedemptions(nav, gate, cash) {
    const all = { shares: 0n, money: 0n, lines: [] };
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
        if (line.shares < 0n) all.lines.push({ who: investor, what: "sold", number, ...line });
      });
      cash -= money;
      gate = larger(gate - money, 0n);
      all.shares += shares;
      all.money += money;
      if (shares < wanted) break;
    }
    return all;
  }

  const paid = ({ at, number, place }) => {
    const { purpose: { tag }, amount, received, status } = payments[number - 1];
    if (status !== PAID) return;
    fund.cash += tag === "Sell" ? received : -amount;
    if (tag === "Expense") events.push({ place, at, bill: amount });
  };

  const plays = {
    subscribed: ordered,
    redemption_asked: ordered,
    order_cancelled: takenBack,
    order_reclaimed: takenBack,
    left_in_kind: leftInKind,
    period_closed: closed,
    closed_again: closed,
    nav_approved: approved,
    payment_made: paid,
  };
  for (const step of steps) plays[step.what]?.({ ...step, at: Number(step.at) });
  if (placed !== notes.length || orders.size !== notes.length) throw disagreement();
  check(book, fund, periods);
  writeDown(accounts, events, terms);
  if (accounts.get(FUND).shares !== fund.shares) throw disagreement();
  return accounts;
}

/**
 * The second half: everybody's holding after each event, in the order in which the events count.
 * Somebody can leave in kind, or a bill can be paid, between a close and the signature under its
 * price. That comes after the close, so it counts at the new price and for the new holders.
 */
function writeDown(accounts, events, terms) {
  const whole = accounts.get(FUND);
  const investors = [...accounts].filter(([who]) => who !== FUND).map(([, held]) => held);
  let [price, worth] = [terms.first_price, 0n];
  const move = (held, line) => {
    held.lines.push(line);
    held.shares += line.shares;
  };
  const charge = (at, what, total) => {
    investors.forEach((held) => held.costs.push({
      at, what, money: whole.shares > 0n ? (total * held.shares) / whole.shares : 0n,
    }));
    whole.costs.push({ at, what, money: total });
  };
  const priced = ({ at, nav, lines }) => {
    charge(at, "fee", nav.fee);
    [price, worth] = [nav.share_price, nav.nav];
    lines.forEach(({ who, ...line }) => {
      move(accounts.get(who), { at, period: nav.period, price, ...line });
      if (who === FUND) worth += line.what === "bought" ? line.money : -line.money;
    });
  };
  const exited = ({ at, exit: { wallet, number, slice } }) => {
    const held = accounts.get(wallet);
    const line = { at, what: "in_kind", shares: -slice.shares, price, slice };
    const [before, after] = [held.shares, held.shares - slice.shares].map((shares) => (shares * price) / UNIT);
    move(held, { ...line, number, money: before - after });
    const money = (worth * slice.shares) / whole.shares;
    worth -= money;
    move(whole, { ...line, number: 0, money });
  };
  for (const event of events.sort((a, b) => a.place - b.place)) {
    if (event.bill) {
      charge(event.at, "expense", event.bill);
      continue;
    }
    (event.nav ? priced : exited)(event);
    investors.forEach((held) => held.points.push({
      at: event.at, shares: held.shares, price, value: (held.shares * price) / UNIT,
    }));
    whole.points.push({ at: event.at, shares: whole.shares, price, value: worth });
  }
}

const newAccount = () => ({ shares: 0n, points: [], lines: [], costs: [], waits: [] });

/** The totals must be the contract's, and each redemption must have earned what its note says. */
function check(book, fund, periods) {
  const same = fund.shares === book.shares && fund.worth === book.net_assets
    && [...periods.values()].every((its) => its.orders.every(({ order, due }) =>
      order.kind !== REDEEM || due === (its.paid * order.amount) / its.redeeming));
  if (!same) throw disagreement();
}

/** Each buyer's shares, by the money they put in. The last one to collect also gets what rounding left. */
const fairlyShared = (issued, subscribed, buyers) =>
  buyers.reduce((all, { due }) => all + due, 0n) <= issued
  && buyers.every(({ order, due }) => {
    const least = (issued * order.amount) / subscribed;
    return due >= least && due <= least + BigInt(buyers.length);
  });

const disagreement = () =>
  new Error("The figures worked out here do not agree with the contract, so there is no statement.");

/** A price record on its own: what the fund held, less the fee it owed, gives the price of a share. */
const addsUp = ({ cash, lines, fees_due: owed, nav, shares, share_price: price }, terms) =>
  lines.every((line) => line.value === (line.units * line.price) / FEED_UNIT
    && (line.units === 0n || line.feed_price === 0n || line.price === line.feed_price))
  && nav === lines.reduce((total, { value }) => total + value, cash) - owed
  && price === (shares > 0n ? (nav * UNIT) / shares : terms.first_price);

/**
 * What a wallet has today beyond what its orders explain. A share is an ordinary Stellar asset, so
 * two approved wallets can send shares to each other, and the fund's history does not see it.
 */
export function movedOutside({ book, notes, balances }, who, account) {
  const least = 100n; // a hundred-thousandth of a share: less than that is only rounding
  const elsewhere = notes.filter(({ investor, order }) => investor === who && order.status === 0)
    .map((note) => {
      if (note.order.kind === REDEEM) return note.still_waiting; // with the fund, not yet paid
      return note.order.period <= book.priced ? note.to_collect : 0n;
    });
  const outside = balances[who] - account.shares + elsewhere.reduce((all, shares) => all + shares, 0n);
  return outside < least && outside > -least ? 0n : outside;
}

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
    // Dollars that waited for a price at the end. They were not in the fund yet, so nothing counts them.
    waiting: sum(account.waits.filter(({ at }) => at < to)),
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
  // A period's own statement starts after the close before it, and ends with its own.
  const periods = navs.map((nav, i) => span(
    `period-${nav.period}`, `Dealing period ${nav.period}`,
    i > 0 ? Number(navs[i - 1].closed_at) + 1 : Number(steps[0].at), Number(nav.closed_at) + 1,
  ));
  return { months: months.reverse(), years: years.reverse(), periods: periods.reverse() };
}

/**
 * When the last close of a span was, if nobody has signed its price yet. Then the figures can
 * still change: the price will count from that moment on.
 */
export function unsignedIn({ closing, book }, { from, to }) {
  const waits = closing && closing.period > book.priced;
  const at = waits ? Number(closing.at) : null;
  return at !== null && at >= from && at < to ? at : null;
}

/**
 * Reads what a link says after "/statement/": whose statement, and perhaps which one and up to when,
 * as in "G…/2026-12@1798219999". Null if it cannot be the link of a statement.
 */
export function readAsked(asked) {
  const [, who, , id, until] = /^(fund|[GC][A-Z2-7]{55})(\/(\d{4}(?:-\d{2})?|period-\d{1,6})(?:@(\d{1,11}))?)?$/.exec(asked) ?? [];
  if (!who || (who !== FUND && !isAddress(who))) return null;
  return { who, id, until: until ? Number(until) : undefined };
}

const CLOCKS_DIFFER = 600; // seconds by which another computer's clock may be ahead

/**
 * The span that a link asks for, among all there are. Null if the fund has no such span: a made-up
 * time could put the end before the beginning, and a paper would show gains that nobody made.
 */
export function spanAsked(ledger, { id, until }, readAt) {
  const opened = Number(ledger.steps[0].at);
  if (until !== undefined && (until < opened || until > readAt + CLOCKS_DIFFER)) return null;
  const end = until ?? readAt;
  const spans = spansOf(ledger, end);
  const all = [...spans.months, ...spans.years, ...spans.periods];
  const chosen = id ? all.find((span) => span.id === id) : all[0];
  // A period has a price or it has none, so its link never carries a time.
  if (!chosen || (until !== undefined && chosen.id.startsWith("period"))) return null;
  // The month or year that is still running goes up to that moment.
  return { spans, end, chosen, span: { ...chosen, to: Math.min(chosen.to, end + 1) } };
}
