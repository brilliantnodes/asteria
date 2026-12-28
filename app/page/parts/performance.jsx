// What the manager is judged by: the fund's price over time, and what it made or lost.
import { useEffect, useState } from "preact/hooks";
import { booksOf } from "../../lib/books.js";
import { feedPriceAt } from "../../lib/network.js";
import { beginnings, lastPriceBefore, resultOf } from "../../lib/results.js";
import { change, dollars, seconds, utcDay } from "../format.js";
import { NavChart } from "./nav-chart.jsx";
import { useLivePrices } from "./payments.jsx";
import { NotRead, useHistory } from "./use-books.jsx";

export function Performance({ desk, view }) {
  const { found, failed } = useHistory(desk, view, async (ledger) => ({ ledger, midnight: await atMidnight(ledger) }));
  const live = useLivePrices(view.terms, view.book);
  if (!found) return <NotRead found={found} failed={failed} />;
  const { ledger, midnight } = found;
  if (ledger.navs.length === 0) return <p>The first period has no price yet. The graph and the results begin with it.</p>;

  // While the feed has no price that counts, the last one that the fund remembers stands in.
  const missing = live ? view.assets.filter((_, i) => live[i] === null && ledger.book.units[i] > 0n) : [];
  const prices = live?.map((price, i) => price ?? ledger.book.seen[i].trusted);
  const now = Math.max(seconds(), Number(ledger.steps.at(-1).at));
  const began = beginnings(now);
  const starts = [["Today", midnight], ["This month", lastPriceBefore(ledger, began.month)], ["This year", lastPriceBefore(ledger, began.year)]];
  const results = prices && starts.map(([name, start]) => ({ name, start, ...resultOf(ledger, { prices, now, start }) }));
  const points = booksOf(ledger).periods.map(({ period, at, price, value }) => ({ name: `Period ${period}`, at, price, value }));
  const today = results?.[0].sharePrice && { name: "Now, at live prices", short: "Now", at: now, price: results[0].sharePrice, value: results[0].value };
  return (
    <>
      <NotRead found={found} failed={failed} />
      <NavChart points={today ? [...points, today] : points} />
      <h3>Profit and loss</h3>
      {results ? <Results results={results} assets={view.assets} /> : <p>Reading the live prices from Reflector…</p>}
      {missing.length > 0 && <p class="small">Reflector has no price that counts for {missing.map(({ inText }) => inText).join(" and ")} at the
        moment, so the last one that the fund remembers is used.</p>}
      <p class="small">In dollars, at live prices. Today begins at midnight UTC. A month and a year begin with the last approved price before
        them{starts.some(([, start]) => !start) && `, or with the fund's own start on ${utcDay(ledger.steps[0].at)}`}. Costs are the management fee and the bills.
        The last line is the change of one share's value.</p>
    </>
  );
}

/** What the fund's assets were worth when today began. Without the feed's word, the last approved price. */
async function atMidnight(ledger) {
  const { day } = beginnings(seconds());
  if (!lastPriceBefore(ledger, day)) return null;
  const found = await Promise.all(ledger.terms.assets.map(({ symbol }) => feedPriceAt(ledger.terms.feed, symbol, day).catch(() => null)));
  return found.every((answer) => answer?.price > 0n)
    ? { at: day, prices: found.map(({ price }) => price) }
    : lastPriceBefore(ledger, day);
}

const signed = (amount) => `${amount >= 100_000n / 2n ? "+" : ""}${dollars(amount)}`;

const Results = ({ results, assets }) => (
  <div class="scrolls" tabIndex={0} role="region" aria-label="Profit and loss">
    <table class="results">
      <thead><tr><th />{results.map(({ name }) => <th key={name} class="n">{name}</th>)}</tr></thead>
      <tbody>
        {assets.map(({ name }, i) => (
          <tr key={name}><td>{name}</td>{results.map((result) => <td key={result.name} class="n">{signed(result.assets[i])}</td>)}</tr>
        ))}
        <tr><td>Costs</td>{results.map(({ name, costs }) => <td key={name} class="n">{signed(-costs)}</td>)}</tr>
        <tr class="total"><td>Profit or loss</td>{results.map(({ name, total }) => <td key={name} class="n">{signed(total)}</td>)}</tr>
        <tr><td>Share price</td>{results.map(({ name, change: part }) => <td key={name} class="n">{part === null ? "–" : change(part)}</td>)}</tr>
      </tbody>
    </table>
  </div>
);
