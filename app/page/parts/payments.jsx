import { useState } from "preact/hooks";
import { dollars, short, toUnits, units } from "../format.js";
import { Answer, Signed, SignLine } from "./signature.jsx";

const PROPOSED = 0;
const STATUS = ["Waiting for the reviewer", "Paid", "Declined", "Withdrawn"];

function describe(payment, deployment) {
  const { tag, values } = payment.purpose;
  if (tag === "Buy") return `Buy ${deployment.assets[values[0]].name.toLowerCase()} for ${dollars(payment.amount)}`;
  if (tag === "Sell") return `Sell ${units(payment.amount)} ${deployment.assets[values[0]].symbol}`;
  if (tag === "Fee") return `Management fee, ${dollars(payment.amount)}`;
  return `Pay ${dollars(payment.amount)} to ${short(values[0])}`;
}

export function Payments({ desk, view }) {
  const { deployment, house, people } = desk;
  const waiting = view.payments.filter((payment) => payment.status === PROPOSED);
  return (
    <>
      <Propose desk={desk} view={view} />
      {waiting.map((payment) => (
        <div class="slip" key={payment.number}>
          <h4>Payment {payment.number}: {describe(payment, deployment)}</h4>
          <Signed role="manager" address={view.roles.manager} />
          <SignLine desk={desk} id={`pay-${payment.number}`} role="reviewer" verb="Countersign and pay"
            act={(person) => house.attempt(person, "approve_payment",
              { reviewer: person.address, payment: payment.number })} />
          <button type="button" class="quiet" disabled={Boolean(desk.busy)} onClick={() =>
            desk.run("decline", "reviewer", () => house.attempt(people.reviewer, "decline_payment",
              { reviewer: people.reviewer.address, payment: payment.number, reason: "Not now" }))}>
            Decline as the reviewer
          </button>
        </div>
      ))}
      <Answer desk={desk} id="decline" />
      {view.payments.length > waiting.length && (
        <PaymentTable title="Earlier payments" deployment={deployment}
          payments={view.payments.filter(({ status }) => status !== PROPOSED)} />
      )}
    </>
  );
}

/** Payments, newest first. */
export const PaymentTable = ({ title, payments, deployment }) => (
  <table>
    <caption>{title}</caption>
    <tbody>
      {payments.toReversed().map((payment) => (
        <tr key={payment.number}>
          <td>{payment.number}</td><td>{describe(payment, deployment)}</td>
          <td>{STATUS[payment.status]}{payment.received > 0n ? `, ${units(payment.received)} came back` : ""}</td>
        </tr>
      ))}
    </tbody>
  </table>
);

function Propose({ desk, view }) {
  const { house, deployment, people } = desk;
  const choices = {
    ...Object.fromEntries(deployment.assets.flatMap(({ name }, i) => [
      [`buy-${i}`, { label: `Buy ${name.toLowerCase()}`, unit: "dollars", purpose: { tag: "Buy", values: [i] } }],
      [`sell-${i}`, { label: `Sell ${name.toLowerCase()}`, unit: "units", purpose: { tag: "Sell", values: [i] } }],
    ])),
    auditor: { label: "Pay the auditor", unit: "dollars", purpose: { tag: "Expense", values: [people.auditor.address] } },
    fee: { label: "Pay the management fee", unit: "dollars", purpose: { tag: "Fee" } },
    friend: { label: "Pay the manager's friend", unit: "dollars", purpose: { tag: "Expense", values: [people.issuer.address] } },
  };
  const [choice, setChoice] = useState("buy-0");
  const [text, setText] = useState("100");
  const amount = toUnits(text);
  const { label, unit, purpose } = choices[choice];
  return (
    <SignLine desk={desk} id="propose-payment" role="manager" verb="Propose" disabled={!amount}
      act={(person) => house.attempt(person, "propose_payment",
        { manager: person.address, purpose, amount, memo: label })}>
      <div class="two">
        <label class="field">What for
          <select value={choice} onChange={(e) => setChoice(e.currentTarget.value)}>
            {Object.entries(choices).map(([key, { label }]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
        <label class="field">How much
          <span class="with-unit">
            <input inputMode="decimal" value={text} onInput={(e) => setText(e.currentTarget.value)} />
            {unit}
          </span>
        </label>
      </div>
      <p class="small">The fund has {dollars(view.book.cash)} dollars of its own in cash. A proposal moves nothing.</p>
    </SignLine>
  );
}
