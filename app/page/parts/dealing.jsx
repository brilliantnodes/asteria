import { useState } from "preact/hooks";
import { dollars, toUnits, units } from "../format.js";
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
        {amount ? null : <small class="problem">Write an amount like 250 or 250.50.</small>}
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
          <small>You have {dollars(desk.money)}. It waits, outside the fund, until period {open} has its price.</small>
        </AmountForm>
        <AmountForm desk={desk} id="redeem" label="Take money out" verb="Hand in shares" start="10"
          unit="shares" act={(person, shares) =>
            house.attempt(person, "redeem", { investor: person.address, shares })}>
          <small>You hold {units(statement?.shares ?? 0n)} shares.</small>
        </AmountForm>
      </div>
      <Orders desk={desk} open={open} notes={statement?.notes ?? []} showNote={showNote} />
    </>
  );
}

const STATUS = ["", "Settled", "Cancelled", "Taken back"];

function stateOf(note, open) {
  if (note.order.status !== 0) return STATUS[note.order.status];
  if (note.order.period === open) return "In the open period";
  if (!note.priced) return "Waiting for the price";
  if (note.still_waiting > 0n) return `${units(note.still_waiting)} shares behind the gate`;
  return "Ready to collect";
}

function Orders({ desk, open, notes, showNote }) {
  const { house, people } = desk;
  if (notes.length === 0) return <p class="small">No orders yet.</p>;
  const order = (note) => ({ investor: note.investor, order: note.number });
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
                {note.priced && <button type="button" class="quiet" onClick={() => showNote(note)}>Contract note</button>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <Answer desk={desk} id="order" />
    </>
  );
}
