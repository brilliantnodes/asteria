// What the fund buys, sells and pays. The contract calls all of it payments, and people read
// "transactions". A trade near the live price needs only the manager. Everything else waits for the
// reviewer.
import { useEffect, useState } from "preact/hooks";
import { deviation } from "../../lib/books.js";
import { closingPrices, isOrdinary, pricesThatCount } from "../../lib/feeds.js";
import { DESK_MARGIN_BPS } from "../../lib/house.js";
import { AMOUNT_HINT, awayFrom, dollars, feedDollars, off, short, toPrice, toUnits, units } from "../format.js";
import { Reject } from "./reject.jsx";
import { Elsewhere, EVERYBODY, isFor } from "./screens.jsx";
import { Answer, Signed, SignLine } from "./signature.jsx";

const [PROPOSED, DONE] = [0, 1];
export const STATUS = ["Waiting for the reviewer", "Done", "Rejected", "Withdrawn"];
/** From here on the reviewer hears of a deviation, in hundredths of a percent. */
export const WORTH_A_LOOK = 50;
export const NEAR = "The reviewer does not need to countersign this transaction, because there is no significant deviation from the live price.";
export const FAR = "A reviewer needs to countersign the transaction.";

const isTrade = ({ purpose: { tag } }) => tag === "Buy" || tag === "Sell";
/** How far a trade's price was from the live one, in hundredths of a percent. Null for a bill or a fee. */
export const offLive = (payment) => (isTrade(payment) ? deviation(payment.purpose.values[1], payment.live_price) : null);

export function describe(payment, assets) {
  const { tag, values } = payment.purpose;
  if (tag === "Fee") return `Management fee, ${dollars(payment.amount)} dollars`;
  if (tag === "Expense") return `Pay ${dollars(payment.amount)} dollars to ${short(values[0])}`;
  const { inText, unit } = assets[values[0]];
  const price = `at ${feedDollars(values[1])} dollars`;
  return tag === "Buy" ? `Buy ${inText} for ${dollars(payment.amount)} dollars, ${price}` : `Sell ${units(payment.amount)} ${unit} of ${inText}, ${price}`;
}

const LOOK_AGAIN = 60_000; // Reflector has a new price every five minutes
export const FEED_UNIT = 10n ** 14n;

/** The live price of each of the fund's assets, or null while they are not known. */
export function useLivePrices(terms, book) {
  const [prices, setPrices] = useState(null);
  useEffect(() => {
    let latest = true;
    const look = () => pricesThatCount(terms, book).then((found) => latest && setPrices(found.map(({ price }) => price)), () => {});
    look();
    const timer = setInterval(look, LOOK_AGAIN);
    return () => { latest = false; clearInterval(timer); };
  }, [book.steps]);
  return prices;
}

/**
 * New money belongs to its investors until it is dealt. Whoever holds both seats here can go
 * through the three signatures at once, instead of one by one further up.
 */
function DealFirst({ desk, view }) {
  const { house, people } = desk;
  const { book, sheet, statement, waitingNav } = view;
  const comes = (statement?.notes ?? [])
    .filter(({ order, priced }) => order.kind === 0 && order.status === 0 && !priced)
    .reduce((sum, { order }) => sum + order.amount, 0n);
  if (book.cash > 0n) return null;
  if (comes === 0n) return <p>The fund has no money yet. First an investor has to be approved and put some in.</p>;
  const work = async () => {
    const steps = [
      !waitingNav && !sheet.to_price && (() => house.attempt(people.administrator, "close_period", { caller: people.administrator.address })),
      !waitingNav && (async () => house.attempt(people.administrator, "propose_nav",
        { administrator: people.administrator.address, prices: closingPrices(await house.fund.read("closing")) })),
      async () => house.attempt(people.reviewer, "approve_nav",
        { reviewer: people.reviewer.address, nav: (await house.fund.read("nav_waiting")).nav }),
    ].filter(Boolean);
    let answer;
    for (const step of steps) {
      answer = await step();
      if (answer.refusal) return answer;
    }
    return { ...answer, text: "The money is the fund's now, and the investor can collect the shares." };
  };
  return (
    <div class="sign-form">
      <p><b>{dollars(comes)} dollars from the investor are waiting.</b> They become the fund's money when the administrator closes the
        period and proposes the NAV, and the reviewer signs it. So everybody in a period gets the same price.</p>
      {desk.screen !== EVERYBODY && <Elsewhere desk={desk} role={waitingNav ? "reviewer" : "administrator"}
        what={waitingNav ? "approve the NAV" : sheet.to_price ? "propose the NAV" : `close period ${book.open_period}`} />}
      {desk.screen === EVERYBODY && people.administrator && people.reviewer && (
        <button type="button" disabled={Boolean(desk.busy)} onClick={() => desk.run("deal", "reviewer", work)}>
          {desk.busy === "deal" ? "Three signatures, about 20 seconds…" : "Sign all three now"}
        </button>
      )}
    </div>
  );
}

/** What came back for a transaction. */
function received({ purpose: { tag, values }, received: got }, assets) {
  if (!got) return "";
  return tag === "Sell" ? `, ${dollars(got)} dollars came in` : `, ${units(got)} ${assets[values[0]].unit} came in`;
}

export function Payments({ desk, view }) {
  const { house, people } = desk;
  const waiting = view.payments.filter((payment) => payment.status === PROPOSED);
  const prices = useLivePrices(view.terms, view.book);
  return (
    <>
      <DealFirst desk={desk} view={view} />
      <Answer desk={desk} id="deal" />
      {isFor(desk, "manager") && <Propose desk={desk} view={view} prices={prices} />}
      {!isFor(desk, "manager") && waiting.length === 0 && <p class="elsewhere">No transaction waits for your signature.</p>}
      {waiting.map((payment) => (
        <div class="slip" key={payment.number}>
          <h4>Transaction {payment.number}: {describe(payment, view.assets)}</h4>
          <Signed role="manager" address={view.roles.manager} />
          <WhyTwo payment={payment} view={view} prices={prices} />
          <SignLine desk={desk} id={`pay-${payment.number}`} role="reviewer" verb={isTrade(payment) ? "Countersign and trade" : "Countersign and pay"}
            act={(person) => house.attempt(person, "approve_payment",
              { reviewer: person.address, payment: payment.number })} />
          {people.reviewer && isFor(desk, "reviewer") && (
            <Reject desk={desk} id="decline" whom="manager" start={isTrade(payment) ? "The price is too far from the market" : "This bill is not for the fund"} act={(reviewer, reason) =>
              house.attempt(reviewer, "decline_payment", { reviewer: reviewer.address, payment: payment.number, reason })} />
          )}
        </div>
      ))}
      <Answer desk={desk} id="decline" />
      {view.payments.length > waiting.length && (
        <PaymentTable title="Earlier transactions" assets={view.assets} steps={view.steps}
          payments={view.payments.filter(({ status }) => status !== PROPOSED)} />
      )}
    </>
  );
}

/** Why a transaction waits for the reviewer, and for a trade both prices next to each other. */
function WhyTwo({ payment, view: { assets, terms }, prices }) {
  if (!isTrade(payment)) return <p><b>{FAR}</b> This money leaves the fund, so it always needs two people.</p>;
  const [asset, price] = payment.purpose.values;
  const now = prices?.[asset];
  const away = offLive(payment);
  return (
    <>
      <p><b>{FAR}</b> {Math.abs(away) > terms.tolerance_bps
        ? `The manager's price was ${awayFrom(away)} when it was proposed. Up to ${terms.tolerance_bps / 100}% the manager can trade alone.`
        : "The live price had moved a lot since the fund last looked, so a second person has to look too."}</p>
      <table class="compared">
        <thead><tr><th>1 {assets[asset].unit} of {assets[asset].inText}</th><th class="n">Dollars</th><th class="n">Deviation</th></tr></thead>
        <tbody>
          <tr><td>Manager's price</td><td class="n">{feedDollars(price)}</td><td /></tr>
          <tr><td>Reflector, when it was proposed</td><td class="n">{feedDollars(payment.live_price)}</td><td class="n off">{off(away)}</td></tr>
          {now > 0n && <tr><td>Reflector now</td><td class="n">{feedDollars(now)}</td><td class="n">{off(deviation(price, now))}</td></tr>}
        </tbody>
      </table>
    </>
  );
}

/** Transactions, newest first. `steps` say who signed: one that never waited needed only the manager. */
export const PaymentTable = ({ title, payments, assets, steps }) => {
  const waited = new Set(steps.filter(({ what }) => what === "payment_proposed").map(({ number }) => number));
  return (
    <table class="transactions">
      <caption>{title}</caption>
      <tbody>
        {payments.toReversed().map((payment) => {
          const away = payment.status === DONE || payment.status === PROPOSED ? offLive(payment) : null;
          return (
            <tr key={payment.number}>
              <td>{payment.number}</td>
              <td>{describe(payment, assets)}{away !== null && <span class="small aside">{awayFrom(away)}</span>}</td>
              <td>{STATUS[payment.status]}{received(payment, assets)}
                {payment.status === DONE && <span class="small aside">{waited.has(payment.number) ? "signed by the manager and the reviewer" : "signed by the manager"}</span>}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
};

/** A price that leaves the dealer its margin and a little room: a tenth of a percent worse than the live one. */
const fairPrice = (tag, live) => (live * (tag === "Buy" ? 1001n : 999n)) / 1000n;
const inDollars = (price) => (Number(price) / 1e14).toFixed(price > 100n * FEED_UNIT ? 2 : 4);

function Propose({ desk, view, prices }) {
  const { house } = desk;
  const choices = {
    ...Object.fromEntries(view.assets.flatMap(({ inText, unit }, i) => [
      [`buy-${i}`, { label: `Buy ${inText}`, unit: "dollars", tag: "Buy", asset: i }],
      [`sell-${i}`, { label: `Sell ${inText}`, unit, tag: "Sell", asset: i }],
    ])),
    auditor: { label: "Pay the auditor", unit: "dollars", purpose: { tag: "Expense", values: [view.terms.payees[0]] } },
    fee: { label: "Pay the management fee", unit: "dollars", purpose: { tag: "Fee" } },
    friend: { label: "Pay the manager's friend", unit: "dollars", purpose: { tag: "Expense", values: [house.share.issuer] } },
  };
  const [choice, setChoice] = useState("buy-0");
  const [text, setText] = useState("100");
  const [typed, setTyped] = useState(null); // the manager's own price, once they have written one
  const { label, unit, tag, asset, purpose: other } = choices[choice];
  const live = asset === undefined ? null : prices?.[asset];
  const priceText = typed ?? (live ? inDollars(fairPrice(tag, live)) : "");
  const price = toPrice(priceText);
  const amount = toUnits(text);
  const purpose = other ?? { tag, values: [asset, price] };
  const alone = Boolean(live && price && isOrdinary(view.terms, view.book.seen[asset], price, live));

  const act = async (person) => {
    const answer = await house.attempt(person, "propose_payment", { manager: person.address, purpose, amount, memo: label });
    if (answer.refusal) return answer;
    const made = await house.fund.read("payment", { number: answer.value });
    setTyped(null);
    return { ...answer, text: made.status === DONE
      ? `Transaction ${answer.value} is done${received(made, view.assets)}. ${NEAR}`
      : `${FAR} Transaction ${answer.value} waits below, and no money has moved.` };
  };
  return (
    <SignLine desk={desk} id="propose-payment" role="manager" verb={asset === undefined ? "Propose" : alone ? label : `Propose to ${label[0].toLowerCase()}${label.slice(1)}`}
      disabled={!amount || (asset !== undefined && (!price || live === null))} act={act}>
      <div class="two three">
        <label class="field">What for
          <select value={choice} onChange={(e) => { setChoice(e.currentTarget.value); setTyped(null); }}>
            {Object.entries(choices).map(([key, { label: name }]) => <option key={key} value={key}>{name}</option>)}
          </select>
        </label>
        <label class="field">How much
          <span class="with-unit">
            <input inputMode="decimal" value={text} onInput={(e) => setText(e.currentTarget.value)} />
            {unit}
          </span>
        </label>
        {asset !== undefined && (
          <label class="field">At what price
            <span class="with-unit">
              <input id="trade-price" inputMode="decimal" value={priceText} placeholder="live price…" onInput={(e) => setTyped(e.currentTarget.value)} />
              dollars for 1 {view.assets[asset].unit}
            </span>
          </label>
        )}
      </div>
      {amount ? null : <p class="problem">{AMOUNT_HINT}</p>}
      {asset === undefined
        ? <p class="forecast-line"><b>{FAR}</b> This money leaves the fund, so it always needs two people.</p>
        : <Trade view={view} tag={tag} asset={asset} live={live} known={Boolean(prices)} price={price} amount={amount} alone={alone} />}
      {amount && tag !== "Sell" && amount > view.book.cash && <p class="problem">The fund has {view.book.cash === 0n ? "no money"
        : `only ${dollars(view.book.cash)} dollars`} of its own, so it would refuse to pay this.</p>}
      {view.book.cash > 0n && <p class="small">The fund has {dollars(view.book.cash)} dollars of its own in cash.</p>}
    </SignLine>
  );
}

/** The live price, what the trade would bring, and whose signature it needs. */
function Trade({ view: { assets, terms, book, sheet }, tag, asset, live, known, price, amount, alone }) {
  const { name, unit, inText } = assets[asset];
  if (!known) return <p>Reading the live price from Reflector…</p>;
  if (!live) return <p class="problem">Reflector has no live price for {inText} that counts at the moment, so the fund would refuse this trade.</p>;
  if (!price) return <p class="problem">Write a price like 4,512.30.</p>;
  const buying = tag === "Buy";
  const away = deviation(price, live);
  const needed = (live * BigInt(buying ? 10_000 + DESK_MARGIN_BPS : 10_000 - DESK_MARGIN_BPS)) / 10_000n;
  const refused = buying ? price < needed : price > needed;
  const waits = buying && sheet.to_price > 0 && book.leaving > 0n;
  return (
    <div class="forecast" data-alone={alone}>
      <p>{name} is at <b>{feedDollars(live)} dollars</b> for 1 {unit}, live from Reflector. Your price is <b>{awayFrom(away)}</b>.</p>
      {amount && <p>{buying
        ? <>{dollars(amount)} dollars buy <b>{units((amount * FEED_UNIT) / price)} {unit}</b>.</>
        : <>{units(amount)} {unit} bring <b>{dollars((amount * price) / FEED_UNIT)} dollars</b>.</>}</p>}
      <p class={alone ? "alone" : "both"}>{alone
        ? <><b>{NEAR}</b> {Math.abs(away) > WORTH_A_LOOK && "But it is more than 0.5%, so the reviewer will be told."}</>
        : <><b>{FAR}</b> {Math.abs(away) > terms.tolerance_bps
          ? `More than ${terms.tolerance_bps / 100}% away from the live price, the manager cannot trade alone.`
          : "The live price has moved a lot since the fund last looked."}</>}</p>
      {refused && <p class="problem">The dealer keeps {DESK_MARGIN_BPS / 100}% of a trade, so it would not {buying ? "sell for less than" : "pay more than"} {feedDollars(needed)} dollars.</p>}
      {waits && <p class="problem">Investors who want to leave wait for the NAV of period {sheet.to_price}. Until it is signed, the fund can sell but not buy.</p>}
    </div>
  );
}
