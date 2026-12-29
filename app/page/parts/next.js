// What a fund is waiting for: the next useful step, and where on the page to do it.
import { isComparable } from "../../lib/screening.js";

export const CANCELLED = 2; // the contract's number for a cancelled order
export const IN_KIND = 4; // and for one that ended with a slice of everything

/** When a redemption that still waits may be taken in kind, or null if there is nothing to take. */
export const leavesAt = ({ order, priced, still_waiting: waiting }, terms) =>
  (order.kind === 1 && order.status === 0 && (!priced || waiting > 0n)
    ? Number(order.placed_at + terms.exit_after)
    : null);

const SEAT_OF = {
  "The manager": "manager",
  "The administrator": "administrator",
  "The reviewer": "reviewer",
  "The compliance officer": "officer",
  "The screening agent": "agent",
  "The investor": "investor",
};

/** Whether an approval has run out, or the officer ended it. */
export const hasEnded = (file) => file?.standing === 1 && Number(file.valid_until) * 1000 <= Date.now();

const [APPROVED, REFUSED, FROZEN] = [1, 2, 3];

/** A wallet's status in words, from its file on the ledger. */
export function statusOf(file) {
  if (file.standing === FROZEN) return "Frozen";
  if (file.asked_at > 0n) {
    const waits = file.screened_at > 0n ? "waits for the officer" : "waits for the agent";
    return file.standing === APPROVED && !hasEnded(file) ? `Approved, and asked again: ${waits}` : `Asked, ${waits}`;
  }
  if (file.standing === APPROVED) return hasEnded(file) ? "Approval ended" : "Approved";
  return file.standing === REFUSED ? "Refused" : "Never decided";
}

/** Whether the ledger has a proof for the newest copy of every list. `lists` are their numbers. */
export const isProved = (file, terms, lists) =>
  lists.length >= terms.required_lists.length && lists.every((number) => file.cleared.includes(number));

/** `seat` is who has to act, so that a shared fund can tell people that it is their turn. `stage` is the step
 * on the map in cycle.jsx, and `over` says that every step was taken once. */
export function nextStep(desk, { sheet, waitingNav, payments, book, terms, steps }) {
  const { house, applicant, file, statement, name, agentOff, lists } = desk;
  const step = (stage, section, who, what) => ({ stage, section, who, what, seat: SEAT_OF[who] });
  if (house.shared && agentOff && !steps.some(({ what }) => what === "screened")) {
    return step(2, "screening", "The compliance officer", "lets the agent in");
  }
  if (!applicant) {
    return house.people.agent
      ? step(1, "screening", "You", "choose who invests")
      : step(1, "screening", "The person who opened the fund", "chooses who invests");
  }
  if (!file || (file.asked_at === 0n && file.standing !== 1 && file.standing !== 3)) {
    return step(1, "screening", "The investor", "asks to be screened");
  }
  if (file.asked_at > 0n) {
    if (file.screened_at === 0n) {
      return agentOff
        ? step(3, "screening", "The compliance officer", "decides without the agent")
        : step(2, "screening", "The screening agent", "checks the request");
    }
    // Only the investor's own device knows the name. On the others the proof is still to come.
    const provable = name ? !name.listed && isComparable(name.name) : house.shared;
    return !isProved(file, terms, lists) && provable
      ? { ...step(2, "screening", "The investor's browser", "finishes the secret sanctions check"), seat: "investor", byItself: true }
      : step(3, "screening", "The compliance officer", "decides on the wallet");
  }
  if (file.standing === 3) return step(3, "safety", "The compliance officer", "lifts the freeze");
  const notes = (statement?.notes ?? []).filter(({ order }) => order.status !== CANCELLED);
  if (waitingNav) return step(7, "valuation", "The reviewer", "approves the NAV");
  if (sheet.to_price > 0) return step(6, "valuation", "The administrator", "proposes the NAV");
  if (notes.some((note) => note.to_collect > 0n)) return step(8, "dealing", "The investor", "collects");
  if (hasEnded(file) && !notes.some(({ order }) => order.status === 0)) {
    return step(4, "screening", "The investor", "asks to be screened again, or hands in shares");
  }
  if (notes.length === 0) return step(4, "dealing", "The investor", "puts money in");
  if (notes.some(({ order }) => order.status === 0 && order.period === book.open_period)) {
    return step(5, "valuation", "The administrator", "closes the period");
  }
  if (payments.some(({ status }) => status === 0)) return step(10, "payments", "The reviewer", "countersigns a transaction");
  if (payments.length === 0) return step(9, "payments", "The manager", "makes the first investment");
  if (!notes.some(({ order }) => order.kind === 1)) return step(4, "dealing", "The investor", "hands some shares in");
  if (notes.some((note) => note.priced && leavesAt(note, terms))) {
    return step(4, "dealing", "The investor", "takes the shares behind the gate in kind");
  }
  return { ...step(4, "safety", "You", "try to break something"), over: true };
}
