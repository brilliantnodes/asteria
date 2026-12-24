// The papers an investor gets: a contract note for one order, and a statement.
import { useEffect, useRef } from "preact/hooks";
import { sliceOf } from "./dealing.jsx";
import { CANCELLED, IN_KIND } from "./next.js";
import { dollars, sharePrice, short, units, when } from "../format.js";

export function Paper({ title, close, children }) {
  const dialog = useRef();
  useEffect(() => dialog.current.showModal(), []);
  return (
    <dialog ref={dialog} class="paper" onClose={close} aria-label={title}>
      <h2>{title}</h2>
      {children}
      <p class="no-print paper-actions">
        <button type="button" onClick={() => window.print()}>Print</button>
        <button type="button" class="quiet" onClick={() => dialog.current.close()}>Close</button>
      </p>
    </dialog>
  );
}

export function ContractNote({ note, fund, currency, deployment, close }) {
  const buying = note.order.kind === 0;
  return (
    <Paper title={`Contract note ${note.number}`} close={close}>
      <p>{fund.name}, contract {short(fund.address)}<br />Investor {short(note.investor)}</p>
      <dl>
        <div><dt>Order</dt><dd>{buying ? "Subscription" : "Redemption"}</dd></div>
        <div><dt>Placed</dt><dd>{when(note.order.placed_at)}</dd></div>
        <div><dt>{buying ? "Paid in" : "Shares handed in"}</dt><dd>{buying ? `${dollars(note.order.amount)} ${currency}` : units(note.order.amount)}</dd></div>
        <div><dt>Dealt in period</dt><dd>{note.order.period}</dd></div>
        <div><dt>Price of a share</dt><dd>{sharePrice(note.share_price)}</dd></div>
        <div><dt>{buying ? "Shares bought" : "Dollars paid so far"}</dt><dd>{buying ? units(note.due) : dollars(note.due)}</dd></div>
        <div><dt>Already collected</dt><dd>{units(note.order.collected)}</dd></div>
        {note.order.in_kind.map((slice) => (
          <div key="slice"><dt>{units(slice.shares)} shares taken in kind</dt><dd>{sliceOf(slice, deployment)}</dd></div>
        ))}
        {note.still_waiting > 0n && <div><dt>Shares behind the gate</dt><dd>{units(note.still_waiting)}</dd></div>}
      </dl>
    </Paper>
  );
}

export function StatementPaper({ statement, fund, close }) {
  return (
    <Paper title="Statement" close={close}>
      <p>{fund.name}, contract {short(fund.address)}<br />Investor {short(statement.wallet)}<br />{when(statement.at)}</p>
      <dl>
        <div><dt>Shares held</dt><dd>{units(statement.shares)}</dd></div>
        <div><dt>Latest price</dt><dd>{sharePrice(statement.share_price)}</dd></div>
        <div class="total"><dt>Value</dt><dd>{dollars(statement.value)}</dd></div>
      </dl>
      <table>
        <thead><tr><th>No.</th><th>Order</th><th class="n">Amount</th><th class="n">Collected</th></tr></thead>
        <tbody>
          {statement.notes.map((note) => (
            <tr key={note.number}>
              <td>{note.number}</td><td>{note.order.kind === 0 ? "Subscription" : "Redemption"}{note.order.status === CANCELLED && ", cancelled"}{note.order.status === IN_KIND && ", taken in kind"}</td>
              <td class="n">{units(note.order.amount)}</td><td class="n">{units(note.order.collected)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Paper>
  );
}
