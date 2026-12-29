// What the manager and the reviewer have to hear about a transaction, at the top of their screens.
import { useState } from "preact/hooks";
import { awayFrom } from "../format.js";
import { describe, FAR, offLive, WORTH_A_LOOK } from "./payments.jsx";

const [PROPOSED, DONE, DECLINED] = [0, 1, 2];
const slot = (address, seat) => `asteria-seen:${seat}:${address}`;

/**
 * For the manager: what the reviewer rejected, and what still waits for the reviewer. For the
 * reviewer: trades that the manager made alone, but not quite at the live price.
 */
export function useNotices({ address, view, people }) {
  const load = (seat) => Number(sessionStorage.getItem(slot(address, seat)) ?? 0);
  const [seen, setSeen] = useState(() => ({ manager: load("manager"), reviewer: load("reviewer") }));
  if (!view) return { notices: { rejected: [], waiting: [], off: [] } };
  const stepOf = (name, { number }) => view.steps.findLast((step) => step.what === name && step.number === number);
  const rejected = !people.manager ? [] : view.payments
    .filter(({ status, number }) => status === DECLINED && number > seen.manager)
    .map((payment) => ({ ...payment, reason: stepOf("payment_declined", payment)?.note }));
  const waiting = view.payments.filter(({ status }) => status === PROPOSED);
  const off = !people.reviewer ? [] : view.payments.filter((payment) => payment.status === DONE && payment.number > seen.reviewer
    && Math.abs(offLive(payment) ?? 0) > WORTH_A_LOOK && !stepOf("payment_proposed", payment));
  const dismiss = (seat, newest) => {
    sessionStorage.setItem(slot(address, seat), newest);
    setSeen({ ...seen, [seat]: newest });
  };
  return { notices: { rejected, waiting, off }, dismiss };
}

const Seen = ({ onClick }) => <button type="button" class="quiet" onClick={onClick}>I have seen it</button>;

export const ForManager = ({ desk: { notices: { rejected, waiting }, dismiss }, view }) => (
  <>
    {rejected.length > 0 && (
      <div class="rejected" role="alert">
        <p><b>The reviewer rejected {rejected.length > 1 ? `${rejected.length} of your transactions` : "your transaction"}.</b> No money moved.</p>
        <ul>
          {rejected.toReversed().map((payment) => (
            <li key={payment.number}>Transaction {payment.number}: {describe(payment, view.assets)}. Reason: “{payment.reason}”</li>
          ))}
        </ul>
        <Seen onClick={() => dismiss("manager", rejected.at(-1).number)} />
      </div>
    )}
    {waiting.length > 0 && (
      <div class="notice" role="status">
        <p><b>{waiting.length > 1 ? "A reviewer needs to countersign these transactions." : FAR}</b></p>
        <ul>
          {waiting.toReversed().map((payment) => (
            <li key={payment.number}>Transaction {payment.number}: {describe(payment, view.assets)}{offLive(payment) !== null && `, ${awayFrom(offLive(payment))}`}</li>
          ))}
        </ul>
      </div>
    )}
  </>
);

export const ForReviewer = ({ desk: { notices: { off }, dismiss }, view }) => off.length > 0 && (
  <div class="notice" role="alert">
    {off.toReversed().map((payment) => {
      const away = offLive(payment);
      return (
        <p key={payment.number}><b>This transaction had a deviation of {Math.abs(away / 100).toFixed(2)}% from the live price at the time of the
          transaction.</b> Transaction {payment.number}: {describe(payment, view.assets)}, {awayFrom(away)}. The manager made it alone,
          because it was within {view.terms.tolerance_bps / 100}%.</p>
      );
    })}
    <Seen onClick={() => dismiss("reviewer", off.at(-1).number)} />
  </div>
);
