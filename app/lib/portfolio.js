// An investor's holding as they would like to see it: what it is worth at the last NAV, and what
// they have made or lost, over all time, this year and this month.
import { booksOf } from "./books.js";
import { beginnings } from "./results.js";
import { play, statementOf } from "./statements.js";
import { lotsOf } from "./tax.js";

/** Null for a wallet that never placed an order. */
export function portfolioOf(ledger, wallet, now) {
  const own = booksOf(ledger).investors.find((investor) => investor.wallet === wallet);
  if (!own) return null;
  const account = play(ledger).get(wallet);
  const nav = ledger.navs.at(-1);
  const { sales, open } = safely(() => lotsOf(account)) ?? {};
  const cost = open?.reduce((total, lot) => total + lot.cost, 0n);
  const since = (from) => {
    const { gain, change } = statementOf(account, { from, to: now + 1 });
    return { gain, change };
  };
  const { month, year } = beginnings(now);
  const first = account.lines[0]?.at;
  return {
    ...own,
    nav: nav && { price: nav.share_price, at: Number(nav.closed_at), period: nav.period },
    // What was made on the shares that are gone, and on those that are still there.
    realised: sales?.reduce((total, { gain }) => total + gain, 0n),
    unrealised: cost === undefined ? undefined : own.value - cost,
    cost, month: since(month), year: since(year),
    prices: ledger.navs.filter(({ closed_at: at }) => Number(at) >= first)
      .map(({ closed_at: at, share_price: price }) => ({ at: Number(at), price })),
  };
}

/** Shares can come from another wallet, past the fund. Then nobody here knows what they had cost. */
const safely = (work) => {
  try { return work(); } catch { return null; }
};
