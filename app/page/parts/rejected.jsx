// Tells the manager that the reviewer turned down a payment, until the manager has seen it.
import { useState } from "preact/hooks";
import { describe } from "./payments.jsx";

const DECLINED = 2;
const slot = (address) => `asteria-seen-rejected:${address}`;

/** The declined payments that the manager has not answered yet, with the reviewer's reason. */
export function useRejected({ address, view, people }) {
  const [seen, setSeen] = useState(() => Number(sessionStorage.getItem(slot(address)) ?? 0));
  if (!view || !people.manager) return { rejected: [] };
  const rejected = view.payments.filter(({ status, number }) => status === DECLINED && number > seen)
    .map((payment) => ({
      ...payment,
      reason: view.steps.findLast(({ what, number }) => what === "payment_declined" && number === payment.number)?.note,
    }));
  const dismiss = () => {
    const newest = rejected.at(-1).number;
    sessionStorage.setItem(slot(address), newest);
    setSeen(newest);
  };
  return { rejected, dismiss };
}

export const Rejected = ({ desk: { rejected, dismiss }, view }) => rejected.length > 0 && (
  <div class="rejected" role="alert">
    <p><b>The reviewer rejected {rejected.length > 1 ? `${rejected.length} of your payments` : "your payment"}.</b> No money moved.</p>
    <ul>
      {rejected.toReversed().map((payment) => (
        <li key={payment.number}>Payment {payment.number}: {describe(payment, view.assets)}. Reason: “{payment.reason}”</li>
      ))}
    </ul>
    <button type="button" class="quiet" onClick={dismiss}>I have seen it</button>
  </div>
);
