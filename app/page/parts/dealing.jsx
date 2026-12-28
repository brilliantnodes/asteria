import { useEffect, useState } from "preact/hooks";
import { act, Asset, Operation } from "../../lib/network.js";
import { AMOUNT_HINT, clock, dollars, toUnits, units } from "../format.js";
import { leavesAt } from "./next.js";
import { Answer, SignLine } from "./signature.jsx";

function AmountForm({ desk, id, label, verb, start, unit, children, act }) {
  const [text, setText] = useState(start);
  const amount = toUnits(text);
  return (
    <SignLine desk={desk} id={id} role="investor" verb={verb} disabled={!amount}
      act={(person) => act(person, amount)}>
      <label class="field">{label}
        <span class="with-unit">
          <input inputMode="decimal" value={text} onInput={(e) => setText(e.currentTarget.value)} />
          {unit}
        </span>
        {amount ? null : <small class="problem">{AMOUNT_HINT}</small>}
        {children}
      </label>
    </SignLine>
  );
}

export function Dealing({ desk, view, showNote }) {
  const { house, statement } = desk;
  const open = view.book.open_period;
  return (
    <>
      <div class="two">
        <AmountForm desk={desk} id="subscribe" label="Put money in" verb="Subscribe" start="500"
          unit={house.currency} act={(person, amount) =>
            house.attempt(person, "subscribe", { investor: person.address, amount })}>
          <small>Your wallet has {dollars(desk.money)} {house.currency === "TUSD" ? "test dollars" : house.currency}.</small>
          <small>What you put in is kept apart from the fund's money until period {open} has its price. Then it buys your shares at
            that price.</small>
        </AmountForm>
        <AmountForm desk={desk} id="redeem" label="Take money out" verb="Hand in shares" start="10"
          unit="shares" act={(person, shares) =>
            house.attempt(person, "redeem", { investor: person.address, shares })}>
          <small>Your wallet has {units(statement?.shares ?? 0n)} shares.</small>
          <small>Shares you hand in are paid at the price of period {open}, or at a later one if many leave at the same time.</small>
        </AmountForm>
      </div>
      <Orders desk={desk} terms={view.terms} open={open} notes={statement?.notes ?? []} showNote={showNote} />
    </>
  );
}

/** A slice in words: "12.00 dollars, 0.02 oz of gold, 31.5 euro". */
export const sliceOf = ({ cash, units: got }, { assets }) => [
  `${dollars(cash)} dollars`,
  ...assets.map(({ name, unit, symbol }, i) => got[i] > 0n
    && `${units(got[i])} ${unit === symbol ? "" : `${unit} of `}${name.toLowerCase()}`).filter(Boolean),
].join(", ");

const STATUS = ["", "Settled", "Cancelled", "Taken back", "Taken in kind"];

export function stateOf(note, open) {
  if (note.order.status !== 0) return STATUS[note.order.status];
  if (note.order.period === open) return "In the open period";
  if (!note.priced) return "Waiting for the price";
  if (note.still_waiting > 0n) return `${units(note.still_waiting)} shares behind the gate`;
  return "Ready to collect";
}

/** The time now, to the nearest five seconds, so that a button can appear when its time comes. */
function useClock() {
  const [now, setNow] = useState(() => Date.now() / 1000);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now() / 1000), 5_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

function Orders({ desk, terms, open, notes, showNote }) {
  const { house, people, deployment } = desk;
  const now = useClock();
  if (notes.length === 0) return <p class="small">No orders yet.</p>;
  const order = (note) => ({ investor: note.investor, order: note.number });
  const nameOf = (token) =>
    deployment.assets.find((asset) => asset.token === token)?.name.toLowerCase() ?? "dollars";
  const leaving = notes.map((note) => leavesAt(note, terms)).filter(Boolean);
  const leave = async (note) => {
    const { investor } = people;
    // Ordinary accounts have to accept an asset before they can receive it.
    if (!investor.passkeys) {
      const { issuer } = deployment.dollars.TUSD;
      await act(investor, deployment.assets.map(({ code }) =>
        Operation.changeTrust({ asset: new Asset(code, issuer) })));
    }
    const answer = await house.attempt(investor, "leave_in_kind", { ...order(note), without: [] });
    return answer.refusal ? answer : { ...answer, text: `You left with ${sliceOf(answer.value, deployment)}.` };
  };
  return (
    <>
      <table>
        <caption>Your orders</caption>
        <thead><tr><th>No.</th><th>Order</th><th>Period</th><th>State</th><th><span class="sr">Actions</span></th></tr></thead>
        <tbody>
          {notes.map((note) => (
            <tr key={note.number}>
              <td>{note.number}</td>
              <td>{note.order.kind === 0
                ? `${dollars(note.order.amount)} in`
                : `${units(note.order.amount)} shares out`}</td>
              <td>{note.order.period}</td>
              <td>{stateOf(note, open)}</td>
              <td class="actions">
                {note.to_collect > 0n && (
                  // Anyone may call this: it can only pay the investor who placed the order.
                  <button type="button" disabled={Boolean(desk.busy)} onClick={() =>
                    desk.run("order", "company", () => house.attempt(people.company, "collect", order(note)))}>
                    Collect {units(note.to_collect)}
                  </button>
                )}
                {note.order.status === 0 && note.order.period === open && (
                  <button type="button" class="quiet" disabled={Boolean(desk.busy)} onClick={() =>
                    desk.run("order", "investor", () => house.attempt(people.investor, "cancel", order(note)))}>
                    Cancel
                  </button>
                )}
                {note.order.left.map(({ token }) => (
                  <button key={token} type="button" disabled={Boolean(desk.busy)} onClick={() =>
                    desk.run("order", "company", () => house.attempt(people.company, "collect_left", { ...order(note), token }))}>
                    Collect the {nameOf(token)} left behind
                  </button>
                ))}
                {leavesAt(note, terms) && (
                  <button type="button" class="quiet" disabled={Boolean(desk.busy) || now < leavesAt(note, terms)}
                    onClick={() => desk.run("order", "investor", () => leave(note))}>
                    {now < leavesAt(note, terms) ? `In kind from ${clock(leavesAt(note, terms))}` : "Take it in kind"}
                  </button>
                )}
                {note.priced && <button type="button" class="quiet" onClick={() => showNote(note)}>Contract note</button>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <Answer desk={desk} id="order" />
      {leaving.length > 0 && <p class="small">Taking it in kind needs nobody else: you sign alone and get your
        exact slice of the cash, the gold and the euro. Real funds would make you wait months for this, practice funds two minutes.</p>}
    </>
  );
}
