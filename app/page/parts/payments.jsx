import { useEffect, useState } from "preact/hooks";
import { pricesThatCount, toPropose } from "../../lib/feeds.js";
import { AMOUNT_HINT, dollars, feedDollars, short, toUnits, units } from "../format.js";
import { Elsewhere, EVERYBODY, isFor } from "./screens.jsx";
import { Answer, Signed, SignLine } from "./signature.jsx";

const PROPOSED = 0;
export const STATUS = ["Waiting for the reviewer", "Paid", "Declined", "Withdrawn"];

export function describe(payment, assets) {
  const { tag, values } = payment.purpose;
  if (tag === "Buy") return `Buy ${assets[values[0]].inText} for ${dollars(payment.amount)} dollars`;
  if (tag === "Sell") return `Sell ${units(payment.amount)} ${assets[values[0]].unit} of ${assets[values[0]].inText}`;
  if (tag === "Fee") return `Management fee, ${dollars(payment.amount)}`;
  return `Pay ${dollars(payment.amount)} dollars to ${short(values[0])}`;
}

const LONGEST_REASON = 60; // letters of any alphabet still fit in what the fund allows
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

/** What a trade would bring at the live price, and whether the fund could pay for it today. */
function Forecast({ purpose, amount, view: { assets, book }, prices }) {
  const { tag, values: [i] = [] } = purpose;
  const trades = tag === "Buy" || tag === "Sell";
  const costs = tag === "Sell" ? 0n : amount;
  const { name, unit, inText } = (trades && assets[i]) || {};
  const price = prices?.[i];
  return (
    <>
      {trades && !prices && <p>Reading the live price from Reflector…</p>}
      {trades && prices && price === null && <p class="problem">Reflector has no live price for {inText} that counts at the
        moment, so the fund would refuse this trade.</p>}
      {trades && price > 0n && (
        <div class="forecast">
          <p>{name} is at <b>{feedDollars(price)} dollars</b> for 1 {unit}, live from Reflector.</p>
          <p>{tag === "Buy"
            ? <>{dollars(amount)} dollars buy about <b>{units((amount * FEED_UNIT) / price)} {unit}</b>.</>
            : <>{units(amount)} {unit} bring about <b>{dollars((amount * price) / FEED_UNIT)} dollars</b>.</>}</p>
          <p class="small">The trade happens in the moment the reviewer signs, at the price of that moment, less the
            dealer's small margin. If the fund gets too little for its money, it undoes everything.</p>
        </div>
      )}
      {costs > book.cash && <p class="problem">The fund has {book.cash === 0n ? "no money" : `only ${dollars(book.cash)} dollars`} of its own, so it would refuse to pay
        this.</p>}
    </>
  );
}

/**
 * New money belongs to its investors until it is dealt. Whoever holds both seats here can go
 * through the three signatures at once, instead of one by one further up.
 */
function DealFirst({ desk, view }) {
  const { house, people } = desk;
  const { book, sheet, terms, statement, waitingNav } = view;
  const comes = (statement?.notes ?? [])
    .filter(({ order, priced }) => order.kind === 0 && order.status === 0 && !priced)
    .reduce((sum, { order }) => sum + order.amount, 0n);
  if (book.cash > 0n) return null;
  if (comes === 0n) return <p>The fund has no money yet. First an investor has to be approved and put some in.</p>;
  const work = async () => {
    const steps = [
      !waitingNav && !sheet.to_price && (() => house.attempt(people.administrator, "close_period", { caller: people.administrator.address })),
      !waitingNav && (async () => house.attempt(people.administrator, "propose_nav",
        { administrator: people.administrator.address, prices: toPropose(await pricesThatCount(terms, book), book) })),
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
        period and proposes the price, and the reviewer signs it. So everybody in a period gets the same price.</p>
      {desk.screen !== EVERYBODY && <Elsewhere desk={desk} role={waitingNav ? "reviewer" : "administrator"}
        what={waitingNav ? "approve the price" : sheet.to_price ? "propose the price" : `close period ${book.open_period}`} />}
      {desk.screen === EVERYBODY && people.administrator && people.reviewer && (
        <button type="button" disabled={Boolean(desk.busy)} onClick={() => desk.run("deal", "reviewer", work)}>
          {desk.busy === "deal" ? "Three signatures, about 20 seconds…" : "Sign all three now"}
        </button>
      )}
    </div>
  );
}

/** The reviewer says no, and why. The manager gets the reason as a warning. */
function Decline({ desk, number }) {
  const { house, people: { reviewer } } = desk;
  const [reason, setReason] = useState("Too much in one asset");
  return (
    <div class="decline">
      <label class="field">Or reject it, and tell the manager why
        <input maxLength={LONGEST_REASON} value={reason} onInput={(e) => setReason(e.currentTarget.value)} />
      </label>
      <button type="button" class="quiet" disabled={Boolean(desk.busy) || !reason.trim()} onClick={() =>
        desk.run("decline", "reviewer", () => house.attempt(reviewer, "decline_payment", { reviewer: reviewer.address, payment: number, reason: reason.trim() }))}>
        Reject as the reviewer
      </button>
    </div>
  );
}

/** What came back for a payment, with the price that this makes. */
function received({ purpose: { tag, values }, amount, received }, assets) {
  if (!received) return "";
  if (tag === "Sell") return `, for ${dollars(received)} dollars`;
  const { unit } = assets[values[0]];
  return `, got ${units(received)} ${unit} at ${dollars((amount * 10_000_000n) / received)} dollars for 1 ${unit}`;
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
      {!isFor(desk, "manager") && waiting.length === 0 && <Elsewhere desk={desk} role="manager" what="propose a payment" />}
      {waiting.map((payment) => (
        <div class="slip" key={payment.number}>
          <h4>Payment {payment.number}: {describe(payment, view.assets)}</h4>
          <Signed role="manager" address={view.roles.manager} />
          <Forecast purpose={payment.purpose} amount={payment.amount} view={view} prices={prices} />
          <SignLine desk={desk} id={`pay-${payment.number}`} role="reviewer" verb="Countersign and pay"
            act={(person) => house.attempt(person, "approve_payment",
              { reviewer: person.address, payment: payment.number })} />
          {people.reviewer && isFor(desk, "reviewer") && <Decline desk={desk} number={payment.number} />}
        </div>
      ))}
      <Answer desk={desk} id="decline" />
      {view.payments.length > waiting.length && (
        <PaymentTable title="Earlier payments" assets={view.assets}
          payments={view.payments.filter(({ status }) => status !== PROPOSED)} />
      )}
    </>
  );
}

/** Payments, newest first. */
export const PaymentTable = ({ title, payments, assets }) => (
  <table>
    <caption>{title}</caption>
    <tbody>
      {payments.toReversed().map((payment) => (
        <tr key={payment.number}>
          <td>{payment.number}</td><td>{describe(payment, assets)}</td>
          <td>{STATUS[payment.status]}{received(payment, assets)}</td>
        </tr>
      ))}
    </tbody>
  </table>
);

function Propose({ desk, view, prices }) {
  const { house } = desk;
  const choices = {
    ...Object.fromEntries(view.assets.flatMap(({ inText, unit }, i) => [
      [`buy-${i}`, { label: `Buy ${inText}`, unit: "dollars", purpose: { tag: "Buy", values: [i] } }],
      [`sell-${i}`, { label: `Sell ${inText}`, unit, purpose: { tag: "Sell", values: [i] } }],
    ])),
    auditor: { label: "Pay the auditor", unit: "dollars", purpose: { tag: "Expense", values: [view.terms.payees[0]] } },
    fee: { label: "Pay the management fee", unit: "dollars", purpose: { tag: "Fee" } },
    friend: { label: "Pay the manager's friend", unit: "dollars", purpose: { tag: "Expense", values: [house.share.issuer] } },
  };
  const [choice, setChoice] = useState("buy-0");
  const [text, setText] = useState("100");
  const amount = toUnits(text);
  const { label, unit, purpose } = choices[choice];
  return (
    <SignLine desk={desk} id="propose-payment" role="manager" verb="Propose" disabled={!amount}
      act={async (person) => {
        const answer = await house.attempt(person, "propose_payment", { manager: person.address, purpose, amount, memo: label });
        return answer.refusal ? answer : { ...answer, text: `Payment ${answer.value} is proposed. No money has moved: the reviewer signs next, below.` };
      }}>
      <div class="two">
        <label class="field">What for
          <select value={choice} onChange={(e) => setChoice(e.currentTarget.value)}>
            {Object.entries(choices).map(([key, { label }]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
        <label class="field">How much
          <span class="with-unit">
            <input inputMode="decimal" value={text} onInput={(e) => setText(e.currentTarget.value)} />
            {unit}
          </span>
        </label>
      </div>
      {amount ? null : <p class="problem">{AMOUNT_HINT}</p>}
      {amount && <Forecast purpose={purpose} amount={amount} view={view} prices={prices} />}
      {view.book.cash > 0n && <p class="small">The fund has {dollars(view.book.cash)} dollars of its own in cash. A proposal moves nothing.</p>}
    </SignLine>
  );
}
