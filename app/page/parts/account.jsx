// An investor's own account: every order since the beginning, and what they have made or lost.
import { change, dollars, sharePrice, units, utcDay } from "../format.js";
import { stateOf } from "./dealing.jsx";
import { NotRead, useBooks } from "./use-books.jsx";

export function Account({ desk, view }) {
  const { books, failed } = useBooks(desk, view);
  const mine = books?.investors.find(({ wallet }) => wallet === desk.applicant);
  return (
    <>
      <NotRead found={books} failed={failed} />
      {books && !mine && <p>Nothing yet. Your subscriptions and redemptions will be listed here.</p>}
      {mine && <Totals {...mine} />}
      {mine && <History orders={mine.orders} open={view.book.open_period} />}
    </>
  );
}

const signed = (amount) => `${amount > 0n ? "+" : ""}${dollars(amount)}`;

const Totals = ({ cameIn, wentOut, shares, value, waits, gain, outside }) => (
  <>
    <table class="account">
      <tbody>
        <tr><td>Money put in</td><td class="n">{dollars(cameIn)}</td></tr>
        <tr><td>Money taken out</td><td class="n">{dollars(wentOut)}</td></tr>
        <tr><td>Value today of {units(shares)} shares</td><td class="n">{dollars(value)}</td></tr>
        <tr class="total"><td>{gain < 0n ? "Loss" : "Profit"} so far</td>
          <td class="n">{signed(gain)}{cameIn > 0n && <span class="small"> ({change(Number(gain) / Number(cameIn))})</span>}</td></tr>
      </tbody>
    </table>
    <p class="small">In dollars, at the latest share price and after all fees. The percentage is of the money put in.
      {waits > 0n && ` Another ${dollars(waits)} dollars wait for a price and are not counted yet.`}</p>
    {outside !== 0n && <p class="small">{units(outside)} shares came or went by a direct transfer between wallets. They are not in these figures.</p>}
  </>
);

const History = ({ orders, open }) => (
  <>
    <h3>All subscriptions and redemptions</h3>
    <div class="scrolls" tabIndex={0} role="region" aria-label="All subscriptions and redemptions">
      <table class="order-history">
        <thead><tr><th>Order</th><th class="n">Dollars</th><th class="n">Shares</th><th class="n">Share price</th></tr></thead>
        <tbody>
          {orders.toReversed().map(({ note, money, shares, price }) => {
            const { kind, amount, placed_at: at } = note.order;
            return (
              <tr key={note.number}>
                <td>{kind === 0 ? "Subscription" : "Redemption"}<br /><span class="small">{utcDay(at)}<br />{stateOf(note, open)}</span></td>
                <td class="n">{kind === 0 ? dollars(amount) : price ? dollars(money) : "–"}</td>
                <td class="n">{kind === 0 ? (price ? units(shares) : "–") : units(amount)}</td>
                <td class="n">{price ? sharePrice(price) : "–"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  </>
);
