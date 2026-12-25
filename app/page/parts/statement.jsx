// A statement for a month, a year or a dealing period, worked out from the ledger when it is
// opened. Its code opens the same statement again, so whoever holds the paper can check it.
import { useEffect, useState } from "preact/hooks";
import {
  FUND, movedOutside, play, spansOf, statementOf, waitingMoney,
} from "../../lib/statements.js";
import { change, dollars, sharePrice, short, units, utcDay, utcMoment } from "../format.js";
import { Code, isLocal } from "./code.jsx";
import { sliceOf } from "./dealing.jsx";
import { Paper } from "./papers.jsx";

const now = () => Math.floor(Date.now() / 1000);

/** `asked` is whose statement, and perhaps which one and up to when: "G…/2026-12@1798219999". */
function wanted(asked) {
  const [who, rest = ""] = asked.split("/");
  const [id, until] = rest.split("@");
  return { who, id, until: Number(until) || now() };
}

export function StatementPaper({ asked, desk, view, fund, nameOf, close }) {
  const [{ who, id, until }, setWanted] = useState(() => wanted(asked));
  const [books, setBooks] = useState(null);
  const [problem, setProblem] = useState(null);

  // A new step changes the figures, so they are read again.
  useEffect(() => {
    let latest = true;
    (async () => {
      if (!view.sealMatches) throw new Error("Not every step of the fund's history was found, so there is no statement.");
      const ledger = await desk.readLedger();
      return { ledger, accounts: play(ledger), spans: spansOf(ledger, until) };
    })().then(
      (found) => { if (latest) { setBooks(found); setProblem(null); } },
      (error) => { if (latest) setProblem(error.message); },
    );
    return () => { latest = false; };
  }, [view.book.steps, until]);

  if (!books) {
    return <Paper title="Statement" close={close}><p role="status">{problem ?? "Working it out from the ledger…"}</p></Paper>;
  }
  const { ledger, accounts, spans } = books;
  const all = [...spans.months, ...spans.years, ...spans.periods];
  const chosen = all.find((span) => span.id === id) ?? all[0];
  // The month or year that is still running goes up to this moment.
  const span = { ...chosen, to: Math.min(chosen.to, until + 1) };
  const holder = accounts.get(who);
  const choose = (change) => setWanted((before) => ({ ...before, until: now(), ...change }));
  const link = `${location.href.split("#")[0]}#/fund/${fund.address}/statement/${who}/${chosen.id}${chosen.unfinished ? `@${until}` : ""}`;

  return (
    <Paper title={`Statement, ${inTitle(chosen.name)}`} close={close}>
      <div class="statement-choice no-print">
        <label class="field">Whose
          <select value={who} onChange={(e) => choose({ who: e.currentTarget.value })}>
            <option value={FUND}>The whole fund</option>
            {[...accounts.keys()].filter((key) => key !== FUND).map((key) => (
              <option key={key} value={key}>{nameOf(key) === short(key) ? `Investor ${short(key)}` : `${nameOf(key)} ${short(key)}`}</option>
            ))}
          </select>
        </label>
        <label class="field">For
          <select value={chosen.id} onChange={(e) => choose({ id: e.currentTarget.value })}>
            <Choices label="Months" spans={spans.months} />
            <Choices label="Years" spans={spans.years} />
            <Choices label="Dealing periods" spans={spans.periods} />
          </select>
        </label>
      </div>
      <p>{fund.name}, contract {short(fund.address)}<br />
        {who === FUND ? "The whole fund, all investors together" : `Investor ${short(who)}`}<br />
        {chosen.unfinished ? `${utcDay(span.from)} up to ${utcMoment(until)}` : dates(chosen)}</p>
      {holder
        ? <Figures holder={holder} span={span} ledger={ledger} who={who} deployment={desk.deployment} />
        : <p>This wallet has placed no order in this fund, so it has no statement yet.</p>}
      <div class="proof">
        <Code text={link} label="This statement as a code to scan" />
        <p class="small">Nobody typed these figures. This page worked them out from the {ledger.steps.length} steps on
          Stellar's ledger, and they agree with the contract's own totals. <a href={link}>Open this statement</a> or
          scan the code to work it out again. {isLocal() && "The page runs on your own computer now, so the code works only there. "}Days
          and months are in UTC.</p>
      </div>
    </Paper>
  );
}

/** "December 2026" keeps its capital, "Year 2026" and "Dealing period 3" do not. */
const inTitle = (name) => name.replace(/^(Year|Dealing)/, (word) => word.toLowerCase());
const dates = ({ id, from, to }) => (id.startsWith("period")
  ? `${utcMoment(from)} to ${utcMoment(to - 1)}`
  : `${utcDay(from)} to ${utcDay(to - 1)}`);

const Choices = ({ label, spans }) => spans.length > 0 && (
  <optgroup label={label}>
    {spans.map(({ id, name, unfinished }) => <option key={id} value={id}>{name}{unfinished ? " so far" : ""}</option>)}
  </optgroup>
);

const DID = { bought: "Shares bought", sold: "Shares paid out", in_kind: "Taken in kind" };

function Figures({ holder, span, ledger, who, deployment }) {
  const it = statementOf(holder, span);
  const whole = who === FUND;
  const waiting = span.unfinished ? waitingMoney(ledger, who) : 0n;
  const outside = whole || !span.unfinished ? 0n : movedOutside(ledger, who, holder);
  return (
    <>
      <dl>
        <div><dt>{whole ? "Net assets at the start" : "Value at the start"}</dt><dd>{dollars(it.opening.value)}</dd></div>
        <div><dt>Money put in</dt><dd>{dollars(it.paidIn)}</dd></div>
        <div><dt>Money taken out</dt><dd>{dollars(-it.paidOut)}</dd></div>
        <div><dt>Gain or loss, after all costs</dt><dd>{dollars(it.gain)}</dd></div>
        <div class="total"><dt>{whole ? "Net assets at the end" : "Value at the end"}</dt><dd>{dollars(it.closing.value)} dollars</dd></div>
      </dl>
      <dl>
        <div><dt>Shares, start and end</dt><dd>{units(it.opening.shares)} → {units(it.closing.shares)}</dd></div>
        {it.change !== null && <div><dt>Price of a share, start and end</dt><dd>{sharePrice(it.firstPrice)} → {sharePrice(it.lastPrice)} ({change(it.change)})</dd></div>}
        <div><dt>{whole ? "Management fee" : "Part of the management fee"}</dt><dd>{dollars(it.fees)}</dd></div>
        <div><dt>{whole ? "Expenses" : "Part of the expenses"}</dt><dd>{dollars(it.expenses)}</dd></div>
      </dl>
      {span.months?.length > 0 && <ByMonth holder={holder} months={span.months} until={span.to} />}
      {it.lines.length > 0 && (
        <table>
          <caption>What happened</caption>
          <thead><tr><th>Date</th><th>Order</th><th class="n">Shares</th><th class="n">Price</th><th class="n">Dollars</th></tr></thead>
          <tbody>
            {it.lines.map((line) => (
              <tr key={`${line.at} ${line.what} ${line.number}`}>
                <td>{utcDay(line.at, true)}</td>
                <td>{DID[line.what]}{line.number > 0 && `, no. ${line.number}`}{line.slice && <small> {sliceOf(line.slice, deployment)}</small>}</td>
                <td class="n">{units(line.shares)}</td><td class="n">{sharePrice(line.price)}</td>
                <td class="n">{dollars(line.what === "bought" ? line.money : -line.money)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {it.lines.some(({ what }) => what === "in_kind") && <p class="small">What was taken in kind is counted at the last price of a share.</p>}
      {waiting > 0n && <p class="small">Another {dollars(waiting)} dollars wait for the next price. They are not in the fund yet.</p>}
      {outside !== 0n && <p class="small">This wallet also {outside > 0n ? "received" : "sent away"} {units(outside > 0n ? outside : -outside)} shares
        directly, without the fund. They are not part of this statement.</p>}
    </>
  );
}

function ByMonth({ holder, months, until }) {
  const rows = months.toReversed().filter(({ from }) => from < until)
    .map((month) => ({ month, it: statementOf(holder, { ...month, to: Math.min(month.to, until) }) }));
  return (
    <table>
      <caption>Month by month</caption>
      <thead><tr><th>Month</th><th class="n">Put in</th><th class="n">Taken out</th><th class="n">Gain or loss</th><th class="n">Value at the end</th></tr></thead>
      <tbody>
        {rows.map(({ month, it }) => (
          <tr key={month.id}>
            <td>{month.name.split(" ")[0]}</td><td class="n">{dollars(it.paidIn)}</td><td class="n">{dollars(-it.paidOut)}</td>
            <td class="n">{dollars(it.gain)}</td><td class="n">{dollars(it.closing.value)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
