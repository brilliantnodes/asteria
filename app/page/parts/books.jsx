// The administrator's books: the price of every period, and the register of investors.
import { shareOfAll } from "../../lib/books.js";
import { change, dollars, sharePrice, short, units, utcDay } from "../format.js";
import { nameFor } from "./investors.jsx";
import { statusOf } from "./next.js";
import { NotRead, useBooks } from "./use-books.jsx";

export function Books({ desk, view }) {
  const { books, failed } = useBooks(desk, view);
  return (
    <>
      <NotRead found={books} failed={failed} />
      {books && <Prices {...books} />}
      {books && <Register {...books} desk={desk} />}
    </>
  );
}

const Prices = ({ periods }) => (
  <>
    <h3>NAV history</h3>
    {periods.length === 0 ? <p>No period has been priced yet.</p> : (
      <div class="scrolls" tabIndex={0} role="region" aria-label="NAV history">
        <table class="nav-history">
          <thead><tr><th>Period</th><th class="n">Share price</th><th class="n">Came in</th><th class="n">Went out</th><th class="n">Shares</th><th class="n">Net assets</th></tr></thead>
          <tbody>
            {periods.toReversed().map((line) => (
              <tr key={line.period}>
                <td>{line.period}<br /><span class="small">{utcDay(line.at)}</span></td>
                <td class="n">{sharePrice(line.price)}<br /><span class="small">{line.before ? change(Number(line.price) / Number(line.before) - 1) : "first"}</span></td>
                <td class="n">{dollars(line.cameIn)}</td>
                <td class="n">{dollars(line.wentOut)}</td>
                <td class="n">{units(line.shares)}</td>
                <td class="n">{dollars(line.value)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )}
    <p class="small">One line for each period, after its orders. A fund that is priced every month has one line a month. Amounts are in dollars.</p>
  </>
);

const Register = ({ investors, shares, value, desk }) => (
  <>
    <h3>Register of investors</h3>
    {investors.length === 0 ? <p>Nobody has invested yet.</p> : (
      <div class="scrolls" tabIndex={0} role="region" aria-label="Register of investors">
        <table class="register">
          <thead><tr><th>Investor</th><th class="n">Put in</th><th class="n">Taken out</th><th class="n">Shares</th><th class="n">Value</th><th class="n">Of the fund</th></tr></thead>
          <tbody>
            {investors.map((line) => {
              const name = nameFor(line.file, desk);
              return (
                <tr key={line.wallet}>
                  <td>{name && <b>{name}<br /></b>}<code title={line.wallet}>{short(line.wallet)}</code><br /><span class="small">{statusOf(line.file)}</span></td>
                  <td class="n">{dollars(line.cameIn)}{line.waits > 0n && <><br /><span class="small">{dollars(line.waits)} waits</span></>}</td>
                  <td class="n">{dollars(line.wentOut)}</td>
                  <td class="n">{units(line.shares)}{line.outside !== 0n && <><br /><span class="small">{units(line.outside)} by transfer</span></>}</td>
                  <td class="n">{dollars(line.value)}</td>
                  <td class="n">{shareOfAll(line.shares, shares)}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot><tr><th>Total</th><td /><td /><td class="n"><b>{units(shares)}</b></td><td class="n"><b>{dollars(value)}</b></td><td class="n">{shareOfAll(shares, shares)}</td></tr></tfoot>
        </table>
      </div>
    )}
    <p class="small">At the latest share price, with shares that wait to be collected. Money that waits for a price is not the fund's yet.</p>
  </>
);
