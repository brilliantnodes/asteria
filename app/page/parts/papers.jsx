// A sheet of paper on the screen, ready to print, and the contract note for one order.
import { useEffect, useRef, useState } from "preact/hooks";
import { transactionPage } from "../../lib/network.js";
import { dollars, sharePrice, units, utcMoment } from "../format.js";
import { Code } from "./code.jsx";
import { sliceOf } from "./dealing.jsx";
import { LedgerStamp, Letterhead, Signatories } from "./letterhead.jsx";

/** A name for a file: "Lantern Practice Fund, statement" becomes "lantern-practice-fund-statement". */
export const fileName = (...words) => words.join(" ").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").replace(/\b(\w+)-\1\b/g, "$1");

/**
 * With a `fund`, the paper carries its letterhead. One that is still `blank` cannot be printed.
 * `proof` stands at the very bottom of the sheet, and `extra` are more buttons for this paper alone.
 */
export function Paper({ title, fund, blank, close, extra, proof, children }) {
  const dialog = useRef();
  const [saving, setSaving] = useState(null); // "busy", or what went wrong
  useEffect(() => dialog.current.showModal(), []);
  const save = async () => {
    setSaving("busy");
    try {
      // Whoever only reads does not have to load what makes the file.
      const { savePdf } = await import("../pdf.js");
      await savePdf(dialog.current, { name: fileName(fund.name, title), title: `${fund.name}, ${title}` });
      setSaving(null);
    } catch (error) {
      setSaving(`The file could not be made (${error.message}). You can press Print and choose "Save as PDF" there.`);
    }
  };
  return (
    <dialog ref={dialog} class="paper" onClose={close} aria-label={title}>
      <div class={blank ? "" : "paper-sheet"}>
        <div>
          {fund && <Letterhead fund={fund} />}
          <h2>{title}</h2>
          {children}
        </div>
        {proof && <div class="proof">{proof}</div>}
      </div>
      <div class="no-print paper-actions">
        {!blank && <button type="button" disabled={saving === "busy"} onClick={save}>{saving === "busy" ? "Saving…" : "Save as PDF"}</button>}
        {!blank && <button type="button" class="quiet" onClick={() => window.print()}>Print</button>}
        {!blank && extra}
        <button type="button" class="quiet" onClick={() => dialog.current.close()}>Close</button>
        {saving && saving !== "busy" && <p class="problem" role="alert">{saving}</p>}
      </div>
    </dialog>
  );
}

/** The confirmation of one order that has its price. */
export function ContractNote({ note, desk, view, fund, currency, close }) {
  const { order } = note;
  const buying = order.kind === 0;
  const stepOf = (name) => view.steps.findLast(({ what, number }) => what === name && number === order.period);
  const [proposed, approved] = [stepOf("nav_proposed"), stepOf("nav_approved")];
  const nav = view.navs.find(({ period }) => period === order.period);
  const hashOf = (place) => desk.log.find((entry) => !entry.refusal && entry.place === place)?.hash ?? desk.sent?.links.get(place);
  const dealt = approved && hashOf(approved.place);
  const link = dealt ? transactionPage(dealt) : `${location.href.split("#")[0]}#/fund/${fund.address}`;
  return (
    <Paper title={`Contract note ${note.number}`} fund={fund} close={close} proof={(
      <>
        <Code text={link} label={dealt ? "The transaction as a code to scan" : "The fund as a code to scan"} />
        <p class="small">{dealt
          ? <>Scan the code to see <a href={link} target="_blank" rel="noreferrer">the transaction that dealt this order</a>. </>
          : <>Scan the code to read <a href={link}>the fund and its record</a>. </>}The
          strokes above are drawn from the signers' addresses. Their real signatures are on the ledger. This is a test fund:
          its money and its shares are worth nothing.</p>
      </>
    )}>
      <p>To the investor with the wallet<br /><span class="address">{note.investor}</span></p>
      <p>The fund confirms your order. It was dealt at the same NAV as every other order of period {order.period}.</p>
      <dl>
        <div><dt>Order</dt><dd>{buying ? "Subscription" : "Redemption"}</dd></div>
        <div><dt>Placed</dt><dd>{utcMoment(order.placed_at)}</dd></div>
        {approved && <div><dt>Dealt, in period {order.period}</dt><dd>{utcMoment(approved.at)}</dd></div>}
        {nav && <div><dt>At the prices of</dt><dd>{utcMoment(nav.closed_at)}</dd></div>}
        <div><dt>{buying ? "Paid in" : "Shares handed in"}</dt><dd>{buying ? `${dollars(order.amount)} ${currency}` : units(order.amount)}</dd></div>
        <div><dt>NAV per share</dt><dd>{sharePrice(note.share_price)} {currency}</dd></div>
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
    </Paper>
  );
}
