import { flawsOf, offersLeft } from "../../lib/inspect.js";
import { contractPage } from "../../lib/network.js";
import { dollars, roleName, sharePrice, short, units, when } from "../format.js";
import { Engraving } from "./masthead.jsx";
import { Rules } from "./rules.jsx";
import { OnLedger } from "./signature.jsx";

/** The fund at a glance. The factsheet for a month is a paper of its own. */
export function Factsheet({ desk, view }) {
  const { counted } = desk;
  const { sheet, book, reserves, navs, terms } = view;
  const latest = navs.at(-1);
  const names = ["Dollars", ...view.assets.map(({ name }) => name)];
  // Between two NAVs the fund's assets are shown at the prices of the latest one.
  // It has no price for an asset bought since, only what the feed said then.
  const worth = latest
    ? book.units.map((held, i) => (held * (latest.lines[i].price || latest.lines[i].feed_price)) / 10n ** 14n)
    : [];
  const parts = [book.cash, ...worth];
  const all = parts.reduce((sum, part) => sum + part, 0n);
  return (
    <section class="factsheet" aria-labelledby="factsheet-title">
      <div class="certificate">
        <Engraving />
        <h2 id="factsheet-title">The fund today</h2>
        <p class="price"><span>{sharePrice(sheet.share_price)}</span> dollars a share</p>
        <p class="small">{latest?.approved_at ? `The NAV of period ${latest.period}, closed ${when(latest.closed_at)}` : "The first price, set in the terms"}</p>
      </div>
      <dl>
        <div><dt>Net assets</dt><dd>{dollars(book.net_assets)}</dd></div>
        <div><dt>Shares in issue</dt><dd>{units(book.shares)}</dd></div>
        <div><dt>Open period</dt><dd>{book.open_period}</dd></div>
      </dl>
      {counted && <CountedShares counted={counted} inBooks={book.shares} />}

      {navs.length > 2 && <PriceLine navs={navs} />}

      <h3>Assets in the fund</h3>
      <table>
        <thead><tr><th>Asset</th><th class="n">In its books</th><th class="n">On the ledger</th></tr></thead>
        <tbody>
          {reserves.map((line, i) => (
            <tr key={line.token}>
              <td>{names[i]}</td>
              <td class="n">{units(line.in_books)}</td>
              <td class={`n ${line.in_contract < line.in_books ? "off" : ""}`}>{units(line.in_contract)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {all > 0n && (
        <div class="mix" role="img" aria-label={parts.map((part, i) => `${names[i]} ${Number((part * 100n) / all)}%`).join(", ")}>
          {parts.map((part, i) => part > 0n && <span key={names[i]} class={`mix-${i}`} style={{ flexGrow: Number(part) }}>{names[i]}</span>)}
        </div>
      )}
      {(book.waiting > 0n || book.owed > 0n) && (
        <p class="small">Of the dollars, {dollars(book.waiting)} wait for a NAV and {dollars(book.owed)} are
          set aside for investors to collect. The manager can touch neither.</p>
      )}

      <h3>Rules in the terms</h3>
      <Rules terms={terms} />
    </section>
  );
}

/** What Stellar knows about the share and the fund's books do not. */
function CountedShares({ counted, inBooks }) {
  if (counted.silent) {
    return <p class="small">Stellar's public list of accounts does not answer now, so this page cannot count the shares there a second time.
      The fund does not need that list to work.</p>;
  }
  // Shares made or handed in since then are being counted again.
  if (counted.inBooks !== inBooks) return null;
  const flaws = flawsOf(counted);
  if (flaws.length > 0) return flaws.map((flaw) => <p class="problem" key={flaw}>{flaw}</p>);
  const offers = offersLeft(counted);
  return (
    <>
      {counted.issued === inBooks && <p class="small">Stellar counts the same number of shares, only the fund can
        make more, and only wallets that the officer approved can hold them.</p>}
      {offers && <p class="small">{offers}</p>}
    </>
  );
}

function PriceLine({ navs }) {
  const prices = navs.map((nav) => Number(nav.share_price));
  const [low, high] = [Math.min(...prices), Math.max(...prices)];
  // The chart is never less than 2% high, so that a tiny change does not look like a fall.
  const span = Math.max(high - low, high * 0.02);
  const bottom = (high + low - span) / 2;
  const at = (price, i) => [6 + (i * 268) / (prices.length - 1), 54 - ((price - bottom) * 44) / span];
  const points = prices.map(at);
  const last = points.at(-1);
  return (
    <figure class="price-line">
      <svg viewBox="0 0 280 62" role="img" aria-label={`NAV per share over ${prices.length} periods, from ${sharePrice(prices[0])} to ${sharePrice(prices.at(-1))}`}>
        <polyline points={points.map((point) => point.join(",")).join(" ")} />
        <circle cx={last[0]} cy={last[1]} r="3.5" />
      </svg>
      <figcaption>NAV per share, periods {navs[0].period} to {navs.at(-1).period}</figcaption>
    </figure>
  );
}

/** Whether a step is an investor's own business: what they did, what was done for them, and every approved NAV. */
export const concerns = (investor, { who, wallet, what }) => who === investor || wallet === investor || what === "nav_approved";

/** Every step from the contract, with the refused calls in between. An investor sees only what concerns them. */
export function Record({ desk, view, seats, nameOf, stepName }) {
  const { steps, sealMatches, book } = view;
  const own = desk.screen === "investor";
  const { links = new Map(), refusals: all = [] } = desk.sent ?? {};
  const refusals = own ? all.filter(({ who }) => who === desk.applicant) : all;
  const shown = own ? steps.filter((step) => concerns(desk.applicant, step)) : steps;
  const hashes = new Map([...links, ...desk.log.filter((entry) => !entry.refusal).map((entry) => [entry.place, entry.hash])]);
  const lines = [
    ...shown.map((step) => ({
      at: Number(step.at), key: `s${step.place}`, place: step.place,
      by: step.who, who: nameOf(step.who), text: stepName(step, view.roles), note: step.note, hash: hashes.get(step.place),
    })),
    ...desk.log.filter((entry) => entry.refusal && (!own || entry.who === roleName("investor"))).map((entry, i) => ({
      at: entry.at, key: `r${i}`, by: entry.who, who: entry.who, text: entry.refusal.why, hash: entry.hash, refused: true,
    })),
    ...refusals.map(({ at, who, why, hash }) => ({ at, key: hash, by: who, who: nameOf(who), text: why, hash, refused: true })),
  ].sort((a, b) => b.at - a.at || (b.place ?? 0) - (a.place ?? 0));
  return (
    <section class="record" aria-labelledby="record-title">
      <h2 id="record-title">{own ? "Your record" : "The record"}</h2>
      {own && <p>What you did, what was decided about you, and every approved NAV.</p>}
      <p class={sealMatches ? "seal" : "seal broken"}>
        {sealMatches
          ? own ? "Read back from the contract. This page checked the seal of the fund's whole record, and it matches: none of your steps is missing or changed."
            : `${steps.length} ${steps.length === 1 ? "step" : "steps"} read back from the contract. This page worked out their seal again, and it matches: none is missing or changed.`
          : `${steps.length} of ${book.steps} steps found. The seal cannot be checked without all of them. An investor who has just asked is found once somebody has answered.`}
      </p>
      {refusals.length > 0 && <p class="small">Stellar also kept {refusals.length === 1 ? "one call" : `${refusals.length} calls`} of
        these people that the fund or the share refused. They are in red.</p>}
      {/* The list scrolls, so the keyboard must be able to reach it. */}
      <ol tabIndex={0} aria-labelledby="record-title">
        {lines.map((line) => (
          <li key={line.key} class={line.refused ? "was-refused" : ""} data-seat={seats.find(([seat, holder]) => [holder, roleName(seat)].includes(line.by))?.[0]}>
            <time>{when(line.at)}</time>
            <span><b>{line.who}</b> {line.refused ? "was refused. " : ""}{line.text}{line.note ? `: ${line.note}` : ""}</span>
            <OnLedger hash={line.hash}>ledger</OnLedger>
          </li>
        ))}
      </ol>
      <p class="small"><a href={contractPage(desk.address)} target="_blank" rel="noreferrer">{short(desk.address)} on the explorer</a></p>
    </section>
  );
}
