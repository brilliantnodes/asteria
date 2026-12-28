// A sheet of paper on the screen, ready to print, and the contract note for one order.
import { useEffect, useRef } from "preact/hooks";
import { transactionPage } from "../../lib/network.js";
import { dollars, sharePrice, units, utcMoment } from "../format.js";
import { Code } from "./code.jsx";
import { sliceOf } from "./dealing.jsx";
import { LedgerStamp, Letterhead, Signatories } from "./letterhead.jsx";

/** With a `fund`, the paper carries its letterhead. One that is still `blank` cannot be printed. */
export function Paper({ title, fund, blank, close, children }) {
  const dialog = useRef();
  useEffect(() => dialog.current.showModal(), []);
  return (
    <dialog ref={dialog} class="paper" onClose={close} aria-label={title}>
      {fund && <Letterhead fund={fund} />}
      <h2>{title}</h2>
      {children}
      <p class="no-print paper-actions">
        {!blank && <button type="button" onClick={() => window.print()}>Print or save as PDF</button>}
        <button type="button" class="quiet" onClick={() => dialog.current.close()}>Close</button>
      </p>
    </dialog>
  );
}

/** The confirmation of one order that has its price. */
export function ContractNote({ note, desk, view, fund, currency, close }) {
  const { order } = note;
  const buying = order.kind === 0;
  const stepOf = (name) => view.steps.findLast(({ what, number }) => what === name && number === order.period);
  const [proposed, approved] = [stepOf("nav_proposed"), stepOf("nav_approved")];
  const hashOf = (place) => desk.log.find((entry) => !entry.refusal && entry.place === place)?.hash ?? desk.sent?.links.get(place);
  const dealt = approved && hashOf(approved.place);
  const link = dealt ? transactionPage(dealt) : `${location.href.split("#")[0]}#/fund/${fund.address}`;
  return (
    <Paper title={`Contract note ${note.number}`} fund={fund} close={close}>
      <p>To the investor with the wallet<br /><span class="address">{note.investor}</span></p>
      <p>The fund confirms your order. It was dealt at the same price as every other order of period {order.period}.</p>
      <dl>
        <div><dt>Order</dt><dd>{buying ? "Subscription" : "Redemption"}</dd></div>
        <div><dt>Placed</dt><dd>{utcMoment(order.placed_at)}</dd></div>
        {approved && <div><dt>Dealt, in period {order.period}</dt><dd>{utcMoment(approved.at)}</dd></div>}
        <div><dt>{buying ? "Paid in" : "Shares handed in"}</dt><dd>{buying ? `${dollars(order.amount)} ${currency}` : units(order.amount)}</dd></div>
        <div><dt>Price of a share</dt><dd>{sharePrice(note.share_price)} {currency}</dd></div>
        <div class="total"><dt>{buying ? "Shares bought" : "Paid out so far"}</dt><dd>{buying ? units(note.due) : `${dollars(note.due)} ${currency}`}</dd></div>
        <div><dt>Already collected</dt><dd>{buying ? units(order.collected) : dollars(order.collected)}</dd></div>
        {order.in_kind.map((slice) => (
          <div key="slice"><dt>{units(slice.shares)} shares taken in kind</dt><dd>{sliceOf(slice, desk.deployment)}</dd></div>
        ))}
        {note.still_waiting > 0n && <div><dt>Shares behind the gate</dt><dd>{units(note.still_waiting)}</dd></div>}
      </dl>
      {proposed && approved && (
        <div class="signed-off">
          <Signatories proposed={proposed} approved={approved} hashOf={hashOf} />
          <LedgerStamp step={approved} />
        </div>
      )}
      <div class="proof">
        <Code text={link} label={dealt ? "The transaction as a code to scan" : "The fund as a code to scan"} />
        <p class="small">{dealt
          ? <>Scan the code to see <a href={link} target="_blank" rel="noreferrer">the transaction that dealt this order</a>. </>
          : <>Scan the code to read <a href={link}>the fund and its record</a>. </>}The
          strokes above are drawn from the signers' addresses. Their real signatures are on the ledger. This is a test fund:
          its money and its shares are worth nothing.</p>
      </div>
    </Paper>
  );
}
