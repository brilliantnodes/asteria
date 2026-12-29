// Every transaction since the fund opened, for its manager.
import { tradesOf } from "../../lib/books.js";
import { awayFrom, dollars, units, utcDay } from "../format.js";
import { STATUS } from "./payments.jsx";
import { NotRead, useHistory } from "./use-books.jsx";

const WORDS = {
  Buy: (asset) => `Buy ${asset.inText}`,
  Sell: (asset) => `Sell ${asset.inText}`,
  Fee: () => "Management fee",
  Expense: () => "Bill paid for the fund",
  InKind: (asset) => `${asset.name} taken in kind`,
};

export function Trades({ desk, view }) {
  const { found: trades, failed } = useHistory(desk, view, tradesOf);
  return (
    <>
      <h3>All transactions</h3>
      <NotRead found={trades} failed={failed} />
      {trades?.length === 0 && <p>None yet.</p>}
      {trades?.length > 0 && <List trades={trades} assets={view.assets} />}
    </>
  );
}

const List = ({ trades, assets }) => (
  <>
    <div class="scrolls" tabIndex={0} role="region" aria-label="All transactions">
      <table class="trades">
        <thead><tr><th>Transaction</th><th class="n">Amount</th><th class="n">Price</th><th class="n">Dollars</th></tr></thead>
        <tbody>
          {trades.toReversed().map(({ number, tag, asset, status, at, units: many, price, money, off }) => (
            <tr key={`${tag}-${number}-${asset}`}>
              <td>{WORDS[tag](assets[asset])}<br />
                <span class="small">{utcDay(at)}<br />{tag === "InKind" ? `Order ${number}` : `Number ${number}: ${STATUS[status].toLowerCase()}`}{off !== undefined && off !== null && <><br />{awayFrom(off)}</>}</span></td>
              <td class="n">{many === null ? "–" : `${units(many)} ${assets[asset].unit}`}</td>
              <td class="n">{price === null ? "–" : dollars(price)}</td>
              <td class="n">{money === null ? "–" : dollars(money)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    <p class="small">Newest first. The price is what the fund really paid or got for one unit, with the dealer's margin. The deviation is that of the manager's price
      from the live price at that time.</p>
  </>
);
