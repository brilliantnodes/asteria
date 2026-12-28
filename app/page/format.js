// Numbers, dates and addresses the way the page shows them.
export const seconds = () => Math.floor(Date.now() / 1000);
const number = (digits, least = 0) => new Intl.NumberFormat("en", {
  minimumFractionDigits: least, maximumFractionDigits: digits, signDisplay: "negative",
});
const [money, amount, price] = [number(2, 2), number(4), number(4, 2)];
const moment = new Intl.DateTimeFormat("en-GB", {
  day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit",
});

export const dollars = (n) => money.format(Number(n) / 1e7);
/** A cost of less than a cent is still a cost, so it is not shown as 0.00. */
export const cost = (n) => (n > 0n && n < 100_000n ? "under 0.01" : dollars(n));
/** A yearly rate, from hundredths of a percent. */
export const aYear = (bps) => `${bps / 100}% a year`;
/** The price of one share, with enough digits to see it move. */
export const sharePrice = (n) => price.format(Number(n) / 1e7);
export const units = (n) => amount.format(Number(n) / 1e7);
/** A price from the feed, which has fourteen decimals. */
export const feedDollars = (n) => price.format(Number(n) / 1e14);
export const when = (seconds) => moment.format(new Date(Number(seconds) * 1000));
const hour = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
export const clock = (seconds) => hour.format(new Date(Number(seconds) * 1000));
const date = new Intl.DateTimeFormat("en-GB", { dateStyle: "long" });
export const day = (seconds) => date.format(new Date(Number(seconds) * 1000));
/** On paper every day is a day in UTC, wherever the reader is. */
const inUtc = (options) => new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...options });
const [longDay, shortDay, utcTime] = [
  inUtc({ dateStyle: "long" }),
  inUtc({ day: "numeric", month: "short" }),
  inUtc({ day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" }),
];
export const utcDay = (seconds, brief = false) => (brief ? shortDay : longDay).format(new Date(Number(seconds) * 1000));
export const utcMoment = (seconds) => `${utcTime.format(new Date(Number(seconds) * 1000))} UTC`;
const percent = new Intl.NumberFormat("en", { style: "percent", minimumFractionDigits: 2, signDisplay: "exceptZero" });
export const change = (part) => percent.format(part);
export const short = (address) => `${address.slice(0, 4)}…${address.slice(-4)}`;

export const AMOUNT_HINT = "Write an amount like 250, 1,250 or 250.50.";
/** Reads an amount someone typed. Returns whole units of 0.0000001, or null. */
export function toUnits(text) {
  // Commas only between thousands: in "12,50" somebody means twelve and a half, not 1,250.
  const match = /^(\d{1,12}|\d{1,3}(?:,\d{3}){1,3})(?:\.(\d{0,7}))?$/.exec(text.trim());
  return match && BigInt(match[1].replaceAll(",", "")) * 10_000_000n + BigInt((match[2] ?? "").padEnd(7, "0"));
}

const ROLE_NAMES = {
  manager: "Manager",
  administrator: "Administrator",
  reviewer: "Reviewer",
  officer: "Compliance officer",
  agent: "Screening agent",
  investor: "Investor",
};
export const roleName = (seat) => ROLE_NAMES[seat];

const STEPS = {
  fund_opened: "Fund opened",
  screening_asked: "Asked to be screened",
  list_posted: "Posted a sanctions list",
  name_proved: "Proved the name is on no list",
  screened: "Recorded a screening",
  wallet_approved: "Approved a wallet",
  wallet_refused: "Refused a wallet",
  wallet_frozen: "Froze a wallet",
  wallet_unfrozen: "Lifted a freeze",
  approval_ended: "Ended an approval",
  subscribed: "Subscribed",
  redemption_asked: "Handed in shares",
  order_cancelled: "Cancelled an order",
  order_reclaimed: "Took an order back",
  shares_collected: "Received shares",
  money_collected: "Received dollars",
  left_in_kind: "Left with a slice of everything",
  rest_collected: "Received what was left behind",
  period_closed: "Closed the period",
  nav_proposed: "Proposed the NAV",
  nav_confirmed: "Confirmed the NAV without the feed",
  nav_rejected: "Sent the NAV back",
  nav_approved: "Approved the NAV",
  payment_proposed: "Proposed a payment",
  payment_made: "Countersigned a payment",
  payment_declined: "Declined a payment",
  payment_withdrawn: "Withdrew a payment",
  key_proposed: "Proposed a new key",
  key_approved: "Agreed to a new key",
  key_stopped: "Stopped a key change",
  key_replaced: "Took over a role",
};
export const stepName = (what) => STEPS[what] ?? "Done";
/** The same words inside a sentence: only the first letter changes, so "NAV" stays. */
export const inSentence = (words) => words[0].toLowerCase() + words.slice(1);
