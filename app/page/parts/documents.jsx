// What each person can print, save or hand on, in one row near the top of every screen.
import { useState } from "preact/hooks";
import { FUND } from "../../lib/statements.js";
import { seconds, utcDay } from "../format.js";
import { Answer } from "./signature.jsx";

/** An investor gets their own papers. The statements of all and the auditor's file are for the fund's own people. */
export function Documents({ desk, view, investor, show }) {
  const [choosing, setChoosing] = useState(false);
  const own = desk.screen === "investor";
  const mine = own && investor && desk.statement?.notes.length > 0;
  const factsheet = <button type="button" class="quiet" onClick={() => show("factsheet")}>Fund Factsheet</button>;
  return (
    <section class="documents" aria-labelledby="documents-title">
      <h2 id="documents-title">Documents</h2>
      {own ? (
        <>
          <p class="choices">
            {factsheet}
            {mine && <button type="button" class="quiet" onClick={() => show("statement", investor)}>Monthly or annual statement</button>}
            {mine && <button type="button" class="quiet" onClick={() => show("tax", investor)}>Tax information</button>}
          </p>
          {!mine && <p class="small">Your statements and your tax information will be here after your first subscription.</p>}
        </>
      ) : (
        <p class="choices">
          {factsheet}
          <button type="button" class="quiet" onClick={() => show("statement", FUND)}>Monthly and annual statements</button>
          <button type="button" class="quiet" aria-expanded={choosing} onClick={() => setChoosing(!choosing)}>File for an auditor</button>
        </p>
      )}
      {choosing && !own && <ForAuditor desk={desk} view={view} />}
      <Answer desk={desk} id="audit" />
    </section>
  );
}

const dayOf = (at) => new Date(at * 1000).toISOString().slice(0, 10);
const startOf = (day) => Date.parse(`${day}T00:00:00Z`) / 1000;
const DAY = 86_400;

/** Which part of the fund's life the auditor's file is about: the last whole year, or any days. */
function ForAuditor({ desk, view }) {
  const [opened, now] = [Number(view.steps[0].at), seconds()];
  const last = new Date(now * 1000).getUTCFullYear() - 1;
  const began = new Date(opened * 1000).getUTCFullYear();
  const [choice, setChoice] = useState(began <= last ? "year" : "days");
  const [from, setFrom] = useState(dayOf(opened));
  const [to, setTo] = useState(dayOf(now));
  const busy = Boolean(desk.busy);
  const missing = began > last;
  const span = choice === "year"
    ? { name: `Fiscal year ${last}`, from: Date.UTC(last, 0) / 1000, to: Date.UTC(last + 1, 0) / 1000 }
    : { name: `${utcDay(startOf(from) || 0)} to ${utcDay(startOf(to) || 0)}`, from: startOf(from), to: startOf(to) + DAY };
  const problem = choice === "year"
    ? missing && `This fund opened on ${utcDay(opened)}, so it has no figures for ${last}. Choose a custom period.`
    : !(span.from < span.to) ? "The first day has to come before the last one." : span.to <= opened && `This fund opened on ${utcDay(opened)}.`;
  const save = (event) => {
    event.preventDefault();
    desk.saveWorkbook(span);
  };
  return (
    <form class="for-auditor" onSubmit={save}>
      <fieldset>
        <legend>Which period does the auditor need?</legend>
        <label><input type="radio" name="span" checked={choice === "year"} onChange={() => setChoice("year")} /> <b>Fiscal year {last}</b>
          <span class="small">1 January to 31 December {last}</span></label>
        <label><input type="radio" name="span" checked={choice === "days"} onChange={() => setChoice("days")} /> <b>Custom period</b></label>
        {choice === "days" && (
          <p class="days">
            <label class="field">From <input type="date" value={from} max={to} required onInput={(e) => setFrom(e.currentTarget.value)} /></label>
            <label class="field">To <input type="date" value={to} min={from} max={dayOf(now)} required onInput={(e) => setTo(e.currentTarget.value)} /></label>
          </p>
        )}
      </fieldset>
      {problem && <p class="problem" role="alert">{problem}</p>}
      <p class="choices"><button type="submit" disabled={busy || Boolean(problem)}>{desk.busy === "audit" ? "Reading the whole history…" : "Save the file (Excel)"}</button></p>
      <p class="small">There is also <button type="button" class="as-link" disabled={busy} onClick={desk.saveAuditFile}>a copy for a computer</button> of the
        fund's whole life, to check it against the ledger.</p>
    </form>
  );
}
