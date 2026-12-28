// What each person can print, save or hand on, in one row near the top of every screen.
import { Answer } from "./signature.jsx";

const Row = ({ children, desk }) => (
  <section class="documents" aria-labelledby="documents-title">
    <h2 id="documents-title">Documents</h2>
    {children}
    <Answer desk={desk} id="audit" />
  </section>
);

/** An investor gets their own statement. The statements of all and the auditor's file are for the fund's own people. */
export function Documents({ desk, investor, show, whole }) {
  const busy = Boolean(desk.busy);
  if (desk.screen === "investor") {
    return (
      <Row desk={desk}>
        {investor && desk.statement?.notes.length > 0
          ? <p class="choices"><button type="button" class="quiet" onClick={() => show(investor)}>Monthly or annual statement</button></p>
          : <p>Your monthly and annual statement will be here after your first subscription, to print or save.</p>}
      </Row>
    );
  }
  return (
    <Row desk={desk}>
      <p class="choices">
        <button type="button" class="quiet" onClick={() => show(whole)}>Monthly and annual statements</button>
        <button type="button" class="quiet" disabled={busy} onClick={desk.saveWorkbook}>{desk.busy === "audit" ? "Reading the whole history…" : "File for an auditor (Excel)"}</button>
      </p>
      <p class="small">There is also <button type="button" class="as-link" disabled={busy} onClick={desk.saveAuditFile}>a copy for a computer</button>,
        to check the history against the ledger.</p>
    </Row>
  );
}
