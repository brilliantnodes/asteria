// An investor's own orders since the beginning. What they made or lost is in their portfolio.
import { dollars, sharePrice, units, utcDay } from "../format.js";
import { stateOf } from "./dealing.jsx";
import { NotRead, useBooks } from "./use-books.jsx";

export function Account({ desk, view }) {
  const { books, failed } = useBooks(desk, view);
  const mine = books?.investors.find(({ wallet }) => wallet === desk.applicant);
  return (
    <>
      <NotRead found={books} failed={failed} />
      {books && !mine && <p>Nothing yet. Your subscriptions and redemptions will be listed here.</p>}
      {mine && <History orders={mine.orders} open={view.book.open_period} />}
    </>
  );
}

const History = ({ orders, open }) => (
  <>
    <div class="scrolls" tabIndex={0} role="region" aria-label="All subscriptions and redemptions">
      <table class="order-history">
        <thead><tr><th>Order</th><th class="n">Dollars</th><th class="n">Shares</th><th class="n">NAV per share</th></tr></thead>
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
