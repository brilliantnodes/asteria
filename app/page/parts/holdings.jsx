// The manager's portfolio: what the fund owns, at the live prices, and every trade that led there.
import { shareOfAll } from "../../lib/books.js";
import { dollars, feedDollars, units } from "../format.js";
import { FEED_UNIT, useLivePrices } from "./payments.jsx";
import { Trades } from "./trades.jsx";

export function Holdings({ desk, view }) {
  const { assets, book, terms } = view;
  const prices = useLivePrices(terms, book);
  const worth = book.units.map((held, i) => {
    if (held === 0n) return 0n;
    return prices?.[i] ? (held * prices[i]) / FEED_UNIT : null;
  });
  // Without a live price for something it owns, the fund has no live total either.
  const total = worth.includes(null) ? null : worth.reduce((sum, part) => sum + part, book.cash);
  const partOf = (value) => (total === null || value === null ? "–" : shareOfAll(value, total));
  const rows = [
    { name: "Dollars", held: dollars(book.cash), price: "1.00", value: book.cash },
    ...assets.map(({ name, unit }, i) => ({
      name, held: `${units(book.units[i])} ${unit}`, price: prices?.[i] ? feedDollars(prices[i]) : "–", value: worth[i],
    })),
  ];
  return (
    <>
      <table class="holdings">
        <thead><tr><th>Asset</th><th class="n">Amount</th><th class="n">Live price</th><th class="n">Value, dollars</th><th class="n">Of the fund</th></tr></thead>
        <tbody>
          {rows.map(({ name, held, price, value }) => (
            <tr key={name}>
              <td>{name}</td><td class="n">{held}</td><td class="n">{price}</td>
              <td class="n">{value === null ? "–" : dollars(value)}</td><td class="n">{partOf(value)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot><tr><th>Total</th><td /><td /><td class="n"><b>{total === null ? "–" : dollars(total)}</b></td><td class="n">{partOf(total)}</td></tr></tfoot>
      </table>
      {!prices && <p class="small">Reading the live prices from Reflector…</p>}
      {prices?.includes(null) && <p class="small">Where no price stands, Reflector has none at the moment that counts.</p>}
      <p class="small">The manager may buy an asset up to {terms.max_holding_bps / 100}% of the fund. The total is at live prices, before
        fees still to be charged. The NAV per share changes only when a period gets its NAV.</p>
      {(book.waiting > 0n || book.owed > 0n) && (
        <p class="small">Not counted here: {dollars(book.waiting)} dollars that wait for a NAV and {dollars(book.owed)} set aside for
          investors to collect. The manager can touch neither.</p>
      )}
      <Trades desk={desk} view={view} />
    </>
  );
}
