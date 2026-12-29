// What an investor has in the fund: the value on a banner like a share certificate, and below it how
// it got there.
import { portfolioOf } from "../../lib/portfolio.js";
import { change, dollars, seconds, sharePrice, units, utcDay } from "../format.js";
import { Engraving } from "./masthead.jsx";
import { useHistory } from "./use-books.jsx";

const signed = (amount) => `${amount > 0n ? "+" : ""}${dollars(amount)}`;
const ofCost = (gain, cost) => (cost > 0n ? ` (${change(Number(gain) / Number(cost))})` : "");

export function Portfolio({ desk, view }) {
  const wallet = desk.people.investor?.address;
  const { found: it, failed } = useHistory(desk, view, (ledger) =>
    portfolioOf(ledger, wallet, Math.max(seconds(), Number(ledger.steps.at(-1).at))) ?? { none: true });
  if (!it || it.none || it.wallet !== wallet) return <Empty view={view} failed={failed} reading={!it && Boolean(wallet)} />;
  const notes = desk.statement?.notes ?? [];
  const ready = (kind) => notes.filter(({ order }) => order.kind === kind).reduce((sum, { to_collect: due }) => sum + due, 0n);
  const [toCollect, dollarsReady] = [ready(0), ready(1)];
  const queued = notes.filter(({ order }) => order.kind === 1 && order.status === 0)
    .reduce((sum, { priced, order, still_waiting: waits }) => sum + (priced ? waits : order.amount), 0n);
  const { gain, cameIn, waits, month, year, realised, unrealised } = it;
  return (
    <section class="factsheet portfolio" aria-labelledby="portfolio-title">
      <div class="certificate">
        <Engraving />
        <h2 id="portfolio-title">Your portfolio</h2>
        <p class="price"><span>{dollars(it.value)}</span> dollars</p>
        {it.nav
          ? <p class="small">{units(it.shares)} shares at {sharePrice(it.nav.price)}, the NAV of {utcDay(it.nav.at)}</p>
          : <p class="small">Your first shares come with the NAV of period {view.book.open_period}</p>}
        {cameIn > 0n && (
          <p class="result" data-loss={gain < 0n}>
            <b>{gain < 0n ? "▼" : gain > 0n ? "▲" : "■"} {signed(gain)}</b> {gain < 0n ? "loss" : "profit"} since you came in{ofCost(gain, cameIn)}</p>
        )}
        {it.prices.length > 1 && <Spark prices={it.prices} />}
      </div>
      <dl>
        <div><dt>Shares</dt><dd>{units(it.shares)}</dd></div>
        {it.nav && <div><dt>Last NAV per share</dt><dd>{sharePrice(it.nav.price)}</dd></div>}
        <div class="total"><dt>Value</dt><dd>{dollars(it.value)}</dd></div>
      </dl>
      <h3>Profit and loss</h3>
      <dl class="results">
        <div><dt>This month</dt><dd>{signed(month.gain)}</dd></div>
        <div><dt>This year</dt><dd>{signed(year.gain)}</dd></div>
        {realised !== undefined && <div><dt>On shares you handed in</dt><dd>{signed(realised)}</dd></div>}
        {unrealised !== undefined && <div><dt>On shares you still have</dt><dd>{signed(unrealised)}</dd></div>}
        <div class="total"><dt>Since you came in</dt><dd>{signed(gain)}</dd></div>
      </dl>
      <h3>Your money</h3>
      <dl>
        <div><dt>You put in</dt><dd>{dollars(cameIn)}</dd></div>
        <div><dt>You took out</dt><dd>{dollars(it.wentOut)}</dd></div>
        {waits > 0n && <div><dt>Waits for the next NAV</dt><dd>{dollars(waits)}</dd></div>}
      </dl>
      {(toCollect > 0n || dollarsReady > 0n) && <p class="small"><b>Ready for you under Dealing:</b> {[
        toCollect > 0n && `${units(toCollect)} shares`, dollarsReady > 0n && `${dollars(dollarsReady)} dollars`].filter(Boolean).join(" and ")}.</p>}
      {queued > 0n && <p class="small">{units(queued)} of your shares are handed in and wait to be paid. They stay yours until then.</p>}
      {it.outside !== 0n && <p class="small">{units(it.outside)} shares came or went by a direct transfer between wallets. They are not in these figures.</p>}
      <p class="small">In dollars, at the last NAV and after all fees. The value moves with the next NAV, and can fall.</p>
    </section>
  );
}

/** The same banner before there is anything to show. */
const Empty = ({ view, failed, reading }) => (
  <section class="factsheet portfolio" aria-labelledby="portfolio-title">
    <div class="certificate">
      <Engraving />
      <h2 id="portfolio-title">Your portfolio</h2>
      <p class="price"><span>{reading ? "…" : "0.00"}</span> dollars</p>
      <p class="small">{reading ? "Reading your orders from the ledger" : "You own no shares yet"}</p>
    </div>
    {failed && <p class="problem">The fund's history could not be read just now. It is read again after the next step.</p>}
    <p>{reading ? "" : `Your shares, their value and your profit or loss will stand here after your first subscription. One share costs ${sharePrice(view.sheet.share_price)} dollars at the moment.`}</p>
  </section>
);

/** The NAV per share since the investor came in, as a gold line. */
function Spark({ prices }) {
  const all = prices.map(({ price }) => Number(price));
  const [low, high] = [Math.min(...all), Math.max(...all)];
  const room = Math.max(high - low, high * 0.01);
  const bottom = (high + low - room) / 2;
  const spots = all.map((price, i) => [4 + (i * 292) / (all.length - 1), 46 - ((price - bottom) * 40) / room]);
  const [x, y] = spots.at(-1);
  return (
    <svg class="spark" viewBox="0 0 300 52" role="img" aria-label={`NAV per share since you came in, from ${sharePrice(prices[0].price)} to ${sharePrice(prices.at(-1).price)}`}>
      <polyline points={spots.map((spot) => spot.map((n) => n.toFixed(1)).join(",")).join(" ")} />
      <circle cx={x} cy={y} r="4" />
    </svg>
  );
}
