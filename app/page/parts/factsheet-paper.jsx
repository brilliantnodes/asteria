// The monthly Fund Factsheet, as a paper: the NAV, the fund's size, how it did after all costs,
// what it holds, what it costs and what can go wrong. What has to stand on it follows FINRA's Rule
// 2210 and the SEC's Rule 482: fair and balanced, the risks next to the results, no forecasts.
import { useState } from "preact/hooks";
import { factsheetMonths, factsheetOf } from "../../lib/factsheet.js";
import { aYear, change, cost, dollars, sharePrice, short, units, utcDay, utcMoment } from "../format.js";
import { Code, isLocal } from "./code.jsx";
import { Signatories } from "./letterhead.jsx";
import { Engraving } from "./masthead.jsx";
import { Paper } from "./papers.jsx";
import { span } from "./rules.jsx";
import { useReading } from "./use-reading.jsx";

/** `asked` is the end of a factsheet's link: the month, and up to when if it was still running. */
export function FactsheetPaper({ asked, desk, view, fund, close }) {
  const { books, problem } = useReading(desk, view);
  const [, askedMonth, askedUntil] = /^(\d{4}-\d{2})(?:@(\d{1,11}))?$/.exec(asked ?? "") ?? [];
  const [wanted, setWanted] = useState({ id: askedMonth, until: askedUntil && Number(askedUntil) });
  if (!books) {
    return <Paper title="Fund Factsheet" blank close={close}><p role="status">{problem ? `${problem} So there is no factsheet.` : "Working it out from the ledger. This takes a few seconds…"}</p></Paper>;
  }
  const end = Math.min(wanted.until ?? books.readAt, books.readAt);
  // Up to a moment, so that a link always opens the same figures.
  const ledger = { ...books.ledger, navs: books.ledger.navs.filter(({ approved_at: at }) => Number(at) <= end) };
  const months = factsheetMonths(ledger, end);
  const month = wanted.id ? months.find(({ id }) => id === wanted.id) : months[0];
  if (!month) {
    return (
      <Paper title="Fund Factsheet" blank close={close}>
        <p role="alert">{months.length === 0
          ? "The fund has no NAV yet, so there is nothing to put on a factsheet. The first one comes with the NAV of the first period."
          : "The fund has no NAV for that month."}</p>
        {months.length > 0 && <p class="no-print"><button type="button" class="quiet" onClick={() => setWanted({})}>Show the newest factsheet</button></p>}
      </Paper>
    );
  }
  const link = `${location.href.split("#")[0]}#/fund/${fund.address}/factsheet/${month.id}${month.unfinished ? `@${end}` : ""}`;
  return (
    <Paper title={`Fund Factsheet, ${month.name}`} fund={fund} close={close} proof={(
      <>
        <Code text={link} label="This factsheet as a code to scan" />
        <p class="small">Nobody typed these figures. This page worked them out from the fund's record on Stellar's ledger. <a href={link}>Open
          this factsheet</a> or scan the code to work it out again, and to find the latest NAV. {isLocal() && "The page runs on your own computer now, so the code works only there. "}Days and months are in UTC.</p>
      </>
    )}>
      <div class="statement-choice no-print">
        <label class="field">Month
          <select value={month.id} onChange={(e) => setWanted({ id: e.currentTarget.value })}>
            {months.map(({ id, name, unfinished }) => <option key={id} value={id}>{name}{unfinished ? " so far" : ""}</option>)}
          </select>
        </label>
      </div>
      {problem && <p class="problem" role="alert">The fund could not be read again, so this is what it said at {utcMoment(books.readAt)}. {problem}</p>}
      <Sheet it={factsheetOf(ledger, books.accounts, month)} month={month} ledger={ledger} desk={desk} view={view} />
    </Paper>
  );
}

function Sheet({ it, month, ledger, desk, view }) {
  const { terms, steps } = ledger;
  const { assets } = view;
  const { nav } = it;
  const names = ["Dollars", ...assets.map(({ name }) => name)];
  const stepOf = (name) => steps.findLast(({ what, number }) => what === name && number === nav.period);
  const [proposed, approved] = [stepOf("nav_proposed"), stepOf("nav_approved")];
  const hashOf = (place) => desk.log.find((entry) => !entry.refusal && entry.place === place)?.hash ?? desk.sent?.links.get(place);
  const all = it.mix.reduce((sum, part) => sum + part, 0n);
  const [year] = month.id.split("-");
  const costs = it.fees + it.expenses;
  return (
    <>
      <div class="certificate paper-banner">
        <Engraving />
        <div><span class="banner-name">NAV per share</span><strong>{sharePrice(nav.share_price)}</strong><span>dollars</span></div>
        <div><span class="banner-name">Assets under management</span><strong>{dollars(it.size)}</strong><span>dollars, {units(it.shares)} shares</span></div>
        <p>As of {utcMoment(it.at)}, the close of period {nav.period}</p>
      </div>
      <p class="boxed"><b>This is a test fund.</b> Its money and its shares are worth nothing, and this is no offer to invest.</p>
      {view.doubts.length > 0 && <p class="problem"><b>Look twice.</b> Whoever opened this fund chose other terms. {view.doubts.join(" ")}</p>}

      <h3>What the fund does</h3>
      <p>It holds {names.map((name) => name.toLowerCase()).join(", ").replace(/, ([^,]*)$/, " and $1")}, as tokens on Stellar. The manager decides how
        much of each, and may not buy an asset above {terms.max_holding_bps / 100}% of the fund. The fund has no benchmark, and promises no
        return.</p>

      <h3>Performance, after all fees and expenses</h3>
      <table class="figures">
        <thead><tr><th class="n">{month.name}</th><th class="n">Year {year}</th><th class="n">Since the start</th><th class="n">Last 12 months</th><th class="n">A year, on average</th></tr></thead>
        <tbody><tr>
          <td class="n">{change(it.month)}</td><td class="n">{change(it.year)}</td><td class="n">{change(it.since)}</td>
          <td class="n">{it.lastYear === null ? "–" : change(it.lastYear)}</td><td class="n">{it.aYear === null ? "–" : change(it.aYear)}</td>
        </tr></tbody>
      </table>
      <p class="boxed"><b>Past performance does not guarantee future results.</b> The value of the shares and what they earn go up and down,
        so they may be worth more or less than you paid when you hand them in. You can lose money. Today's performance may be lower or
        higher than shown here.</p>
      <p class="small">Change of the NAV per share. The fund got its first NAV on {utcDay(it.started)}, with a first price
        of {sharePrice(terms.first_price)} dollars. {it.years < 1 && "It is younger than one year, so there is no figure for 12 months, and no yearly average. "}There
        is no sales charge that could lower these figures. An investor's own taxes are not in them.</p>
      {it.prices.length > 1 && <Line points={it.prices} />}
      {it.months.length > 1 && (
        <table>
          <caption>Month by month</caption>
          <tbody>{it.months.toReversed().map(({ id, name, change: part }) => <tr key={id}><td>{name}</td><td class="n">{change(part)}</td></tr>)}</tbody>
        </table>
      )}

      <h3>What the fund holds</h3>
      <table>
        <tbody>
          {it.mix.map((value, i) => (
            <tr key={names[i]}><td>{names[i]}</td>
              <td class="n small">{i > 0 && nav.lines[i - 1].units > 0n && `${units(nav.lines[i - 1].units)} ${assets[i - 1].unit}`}</td>
              <td class="n">{dollars(value)}</td><td class="n">{all > 0n ? `${(Number((value * 10_000n) / all) / 100).toFixed(1)}%` : "–"}</td></tr>
          ))}
        </tbody>
      </table>

      <div class="whole">
        <h3>Fees and expenses</h3>
        <dl>
          <div><dt>Sales charge, exit charge and performance fee</dt><dd>none</dd></div>
          <div><dt>Management fee</dt><dd>{aYear(terms.fee_bps)}</dd></div>
          <div><dt>Management fee, last 12 months</dt><dd>{cost(it.fees)}</dd></div>
          <div><dt>Bills of the fund, last 12 months</dt><dd>{cost(it.expenses)}</dd></div>
          <div class="total"><dt>Total, in dollars and as a part of the fund's size</dt>
            <dd>{cost(costs)}{it.size > 0n && ` (${((Number(costs) / Number(it.size)) * 100).toFixed(2)}%)`}</dd></div>
        </dl>
        <p class="small">All of it is already taken off the NAV. The contract stops bills and trading losses above {terms.cost_cap_bps / 100}% of the
          fund in one period.</p>
      </div>

      <h3>Buying shares, and getting your money back</h3>
      <p>Orders are dealt once a period, usually once a month, and all at the same NAV. The smallest subscription is {dollars(terms.min_subscription)} dollars.
        If many investors leave together, one NAV pays out {terms.gate_bps / 100}% of the fund at most, and the rest waits. After {span(terms.exit_after)} of
        waiting, an investor can take their slice of everything the fund owns instead.</p>

      <h3>Main risks</h3>
      <ul class="rules">
        <li><b>Prices.</b> Gold and the euro can fall against the dollar. The fund does not protect itself against that.</li>
        <li><b>Few assets.</b> The fund holds {assets.length} assets and dollars, so one of them can move the whole fund.</li>
        <li><b>Getting out.</b> You cannot sell every day, and there may be nobody else to buy your shares. The limit above can make you wait.</li>
        <li><b>Technology.</b> The fund is a program on a blockchain. A mistake in it, in a price feed or in the network could cost all the money.</li>
        <li><b>Partners.</b> The gold and euro are tokens, and worth only what their issuer pays for them.</li>
      </ul>

      {proposed && approved && <><h3>Who signed this NAV</h3><Signatories proposed={proposed} approved={approved} hashOf={hashOf} /></>}

      <h3>Important information</h3>
      <div class="fine-print">
        <p>Consider the fund's aims, risks, charges and expenses with care before you invest. They are in the fund's terms, which its
          contract shows to everybody. Read them first.</p>
        <p>Shares in the fund are not a bank deposit. No bank and no government agency insures or guarantees them, and neither the FDIC nor
          SIPC covers them.</p>
        <p>This factsheet was written along the content standards of FINRA Rule 2210 and of SEC Rule 482. FINRA, the SEC and other
          authorities have not seen or approved it, and the fund is not registered with any of them. It is information, and no
          recommendation to buy or sell.</p>
        <p>Published by the fund with the contract <span class="address">{desk.address}</span>. Manager {short(view.roles.manager)}, administrator {short(view.roles.administrator)}, reviewer {short(view.roles.reviewer)}.</p>
      </div>
    </>
  );
}

/** The NAV per share over time, for paper. */
function Line({ points }) {
  const prices = points.map(({ price }) => Number(price) / 1e7);
  const [low, high] = [Math.min(...prices), Math.max(...prices)];
  // Never less than 2% high, so that a tiny change does not look like a fall.
  const room = Math.max(high - low, high * 0.02);
  const bottom = (high + low - room) / 2;
  const at = (price, i) => [8 + (i * 684) / (prices.length - 1), 104 - ((price - bottom) * 88) / room];
  const spots = prices.map(at);
  const line = spots.map((spot) => spot.map((n) => n.toFixed(1)).join(",")).join(" ");
  return (
    <figure class="paper-line">
      <svg viewBox="0 0 700 112" role="img" aria-label={`NAV per share, from ${sharePrice(points[0].price)} to ${sharePrice(points.at(-1).price)}`}>
        <polygon points={`8,110 ${line} 692,110`} />
        <polyline points={line} />
        {spots.map(([x, y]) => <circle key={x} cx={x} cy={y} r="3.5" />)}
      </svg>
      <figcaption class="small"><span>{points[0].name}, {utcDay(points[0].at)}: {sharePrice(points[0].price)}</span>
        <span>{points.at(-1).name}, {utcDay(points.at(-1).at)}: {sharePrice(points.at(-1).price)}</span></figcaption>
    </figure>
  );
}
