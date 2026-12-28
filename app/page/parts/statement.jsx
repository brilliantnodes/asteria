// A statement for a month, a year or a dealing period, worked out from the ledger when it is
// opened. Its code opens the same statement again, so whoever holds the paper can check it.
import { useEffect, useMemo, useState } from "preact/hooks";
import {
  FUND, movedOutside, play, readAsked, spanAsked, statementOf,
} from "../../lib/statements.js";
import { aYear, change, cost, dollars, sharePrice, short, units, utcDay, utcMoment } from "../format.js";
import { Code, isLocal } from "./code.jsx";
import { sliceOf } from "./dealing.jsx";
import { Paper } from "./papers.jsx";

/** `asked` is the end of a statement's link: whose statement, and perhaps which one and up to when. */
export function StatementPaper({ asked, desk, view, fund, nameOf, close }) {
  // An investor's own screen shows that investor's statements. The fund's own people can choose whose.
  const own = desk.screen === "investor" ? desk.people.investor?.address : undefined;
  const [wanted, setWanted] = useState(() => {
    const named = readAsked(asked);
    return own && named?.who !== own ? { who: own } : named;
  });
  const [books, setBooks] = useState(null);
  const [problem, setProblem] = useState(null);

  // A new step changes the figures, so they are read again.
  useEffect(() => {
    let latest = true;
    desk.readLedger().then((ledger) => {
      const readAt = Math.max(Math.floor(Date.now() / 1000), Number(ledger.steps.at(-1).at));
      return { ledger, accounts: play(ledger), readAt };
    }).then(
      (found) => { if (latest) { setBooks(found); setProblem(null); } },
      (error) => { if (latest) setProblem(error.message); },
    );
    return () => { latest = false; };
  }, [view.book.steps, view.sealMatches]);
  const found = useMemo(() => wanted && books && spanAsked(books.ledger, wanted, books.readAt), [wanted, books]);

  if (wanted && !books) {
    return <Paper title="Statement" blank close={close}><p role="status">{problem ? `${problem} So there is no statement.` : "Working it out from the ledger. This takes a few seconds…"}</p></Paper>;
  }
  if (!found) {
    return (
      <Paper title="No such statement" blank close={close}>
        <p role="alert">This link names no statement of this fund. It may have been cut off, or somebody changed it.</p>
        <p class="no-print"><button type="button" class="quiet" onClick={() => setWanted({ who: own ?? FUND })}>Show {own ? "your" : "the fund's"} newest statement</button></p>
      </Paper>
    );
  }
  const { ledger, accounts } = books;
  const { who } = wanted;
  const { spans, end, chosen, span } = found;
  const holder = accounts.get(who);
  // Another choice is worked out from the same reading, up to the moment of that reading.
  const choose = (change) => setWanted({ who, id: chosen.id, ...change });
  const link = `${location.href.split("#")[0]}#/fund/${fund.address}/statement/${who}/${chosen.id}${chosen.unfinished ? `@${end}` : ""}`;

  return (
    <Paper title={`Statement, ${inTitle(chosen.name)}`} fund={fund} close={close}>
      <div class="statement-choice no-print">
        {!own && <label class="field">Whose
          <select value={who} onChange={(e) => choose({ who: e.currentTarget.value })}>
            <option value={FUND}>The whole fund</option>
            {[...accounts.keys()].filter((key) => key !== FUND).map((key) => (
              <option key={key} value={key}>{nameOf(key) === short(key) ? `Investor ${short(key)}` : `${nameOf(key)} ${short(key)}`}</option>
            ))}
          </select>
        </label>}
        <label class="field">For
          <select value={chosen.id} onChange={(e) => choose({ id: e.currentTarget.value })}>
            <Choices label="Months" spans={spans.months} />
            <Choices label="Years" spans={spans.years} />
            <Choices label="Dealing periods" spans={spans.periods} />
          </select>
        </label>
      </div>
      {problem && <p class="problem" role="alert">The fund could not be read again, so this is what it said at {utcMoment(books.readAt)}. {problem}</p>}
      <p>{who === FUND ? "The whole fund, all investors together" : `Investor ${short(who)}`}<br />
        {chosen.unfinished ? `${utcDay(span.from)} up to ${utcMoment(end)}` : dates(chosen)}</p>
      {view.doubts.length > 0 && <p class="problem"><b>Look twice.</b> Whoever opened this fund chose other terms. {view.doubts.join(" ")}</p>}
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
  const outside = whole ? 0n : movedOutside(ledger, who, holder);
  if (holder.points.some(({ shares }) => shares < 0n)) {
    return <p class="problem">Another wallet sent shares straight to this one, and it handed them in. The fund does not see such
      payments between investors, so there is no right statement for this wallet.</p>;
  }
  return (
    <>
      {outside !== 0n && <p class="problem">This wallet also {outside > 0n ? "received" : "sent away"} {units(outside > 0n ? outside : -outside)} shares
        directly, without the fund. The figures below leave them out, so they do not show all that this wallet holds.</p>}
      <dl>
        <div><dt>{whole ? "Net assets at the start" : "Value at the start"}</dt><dd>{dollars(it.opening.value)}</dd></div>
        <div><dt>Money put in</dt><dd>{dollars(it.paidIn)}</dd></div>
        <div><dt>Money taken out</dt><dd>{dollars(-it.paidOut)}</dd></div>
        <div><dt>Gain or loss after costs, up to the last price</dt><dd>{dollars(it.gain)}</dd></div>
        <div class="total"><dt>{whole ? "Net assets at the end" : "Value at the end"}</dt><dd>{dollars(it.closing.value)} dollars</dd></div>
      </dl>
      <dl>
        <div><dt>Shares, start and end</dt><dd>{units(it.opening.shares)} → {units(it.closing.shares)}</dd></div>
        {it.change !== null && <div><dt>Price of a share, start and end</dt><dd>{sharePrice(it.firstPrice)} → {sharePrice(it.lastPrice)} ({change(it.change)})</dd></div>}
        <div><dt>{whole ? "Management fee" : "Part of the management fee"}, {aYear(ledger.terms.fee_bps)}</dt><dd>{cost(it.fees)}</dd></div>
        <div><dt>{whole ? "Expenses" : "Part of the expenses"}</dt><dd>{cost(it.expenses)}</dd></div>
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
      {it.waiting > 0n && <p class="small">Another {dollars(it.waiting)} dollars waited for the next price at the end. They were not in the fund yet.</p>}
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
