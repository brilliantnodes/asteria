// The price of a period: the administrator closes it and proposes the NAV, the reviewer signs it.
// Its prices are those of the moment of the close, whatever the market does later.
import { useEffect, useState } from "preact/hooks";
import { deviation } from "../../lib/books.js";
import { closingPrices } from "../../lib/feeds.js";
import { isTooOld, navOf, ordersAt } from "../../lib/nav.js";
import { dollars, feedDollars, lessCost, off, seconds, sharePrice, units, utcMoment, when } from "../format.js";
import { Reject } from "./reject.jsx";
import { Elsewhere, isFor } from "./screens.jsx";
import { Answer, Signed, SignLine } from "./signature.jsx";

const Reflector = () => <a href="https://reflector.network" target="_blank" rel="noreferrer">Reflector</a>;

export function Valuation({ desk, view }) {
  if (view.waitingNav) return <WaitingNav desk={desk} view={view} />;
  if (view.sheet.to_price > 0) {
    return isFor(desk, "administrator")
      ? <ToPropose desk={desk} view={view} />
      : <Elsewhere desk={desk} role="administrator" what={`propose the NAV of period ${view.sheet.to_price}`} />;
  }
  return <ToClose desk={desk} view={view} />;
}

function ToClose({ desk, view: { sheet, book, assets, terms } }) {
  const { house } = desk;
  const ask = async () => {
    const answer = await house.attempt(desk.people.company, "listen", {});
    const said = ({ price }, i) => {
      const { inText, unit, symbol } = assets[i];
      if (price <= 0n) return `${inText} no price`;
      return `${inText} ${feedDollars(price)} dollars${unit === symbol ? "" : ` for 1 ${unit}`}`;
    };
    return answer.refusal ? answer : { ...answer, text: `The fund read these live prices: ${answer.value.map(said).join(", ")}.` };
  };
  return (
    <>
      <SignLine desk={desk} id="close" role="administrator" verb={`Close period ${book.open_period}`}
        act={(person) => house.attempt(person, "close_period", { caller: person.address })}>
        <p>A period is usually a month. The administrator closes it at the end, for example on the last working day at 23:59 UTC.
          Here you do not have to wait.</p>
        <p>In that moment the fund writes down what it owns, and Reflector's prices. The NAV comes from them, even if it is signed
          days later. All orders of the period are dealt at that NAV.</p>
        <p class="small">Period {book.open_period + 1} opens at once. If the administrator never comes, anybody may close this period
          soon after {utcMoment(sheet.ends_at)}.</p>
      </SignLine>
      <Answer desk={desk} id="approve-nav" />
      {isFor(desk, "administrator") && <div class="sign-form">
        <p>A price feed can stop and go on repeating its last number. The fund notices only when it
          reads the feed, so between two closes anybody may make it look.</p>
        <button type="button" class="quiet" disabled={Boolean(desk.busy)} onClick={() => desk.run("listen", "company", ask)}>
          Read the live prices now
        </button>
        <Answer desk={desk} id="listen" />
      </div>}
    </>
  );
}

function ToPropose({ desk, view }) {
  const { house } = desk;
  const { closing, terms, orders, steps } = view;
  const prices = closingPrices(closing);
  const nav = navOf(closing, view, prices);
  const old = isTooOld(closing, terms, seconds());
  const silent = view.assets.filter((_, i) => closing.units[i] > 0n && closing.prices[i].price === 0n);
  const first = isFirst(nav);
  const holds = closing.units.some((held) => held > 0n);
  const rejected = lastNavStep(steps)?.what === "nav_rejected";
  return (
    <>
      {rejected && <div class="rejected" role="alert"><p><b>The reviewer rejected your NAV.</b> Reason: “{lastNavStep(steps).note}”</p></div>}
      {!old && (
        <SignLine desk={desk} id="propose-nav" role="administrator" verb={`Propose a NAV of ${sharePrice(nav.share_price)} per share`}
          act={(person) => house.attempt(person, "propose_nav", { administrator: person.address, prices })}>
          <p>{first
            ? `Period ${closing.period} is closed. The fund owns nothing yet.`
            : <>Period {closing.period} closed on {utcMoment(closing.at)}. The prices are <Reflector />'s prices of that moment.</>}</p>
          {first
            ? <FirstPeriod nav={nav} orders={orders && ordersAt(nav, orders, terms)} />
            : <Worked nav={nav} assets={view.assets} orders={orders && ordersAt(nav, orders, terms)} />}
          {silent.length > 0 && <p class="problem">Reflector had no price for {silent.map(({ inText }) => inText).join(" and ")} when the
            period closed, so the last one that the fund remembers stands in. The compliance officer has to sign this NAV too.</p>}
        </SignLine>
      )}
      {(old || rejected || silent.length > 0) && <CloseAgain desk={desk} closing={closing} old={old} terms={terms} />}
      <Answer desk={desk} id="close-again" />
      {!old && holds && silent.length === 0 && <WrongPrices desk={desk} prices={prices} />}
    </>
  );
}

const lastNavStep = (steps) => steps.findLast(({ what }) => what.startsWith("nav_") || what.startsWith("closed_") || what === "period_closed");

/** Whether nobody has put money in yet. */
const isFirst = ({ shares, nav }) => shares === 0n && nav === 0n;

/**
 * The first period, one fact in each line. The fund owns nothing yet, so the first money is divided
 * by a number from the terms.
 */
function FirstPeriod({ nav, orders, caption }) {
  const divider = units(nav.share_price);
  return (
    <>
      <table class="worked">
        {caption}
        <tbody>
          <tr><td>Net assets</td><td /><td class="n">${dollars(nav.nav)}</td></tr>
          <tr><td>NAV divider per share</td><td class="n small">fixed in the terms</td><td class="n">{divider}</td></tr>
        </tbody>
        {orders && (
          <tbody>
            <tr><td>New money comes in</td><td /><td class="n">${dollars(orders.money)}</td></tr>
            <tr class="total"><td>Net assets then</td><td /><td class="n">${dollars(orders.money)}</td></tr>
            <tr><td>New shares</td><td class="n small">${dollars(orders.money)} ÷ {divider}</td><td class="n">{units(orders.issued)}</td></tr>
            <tr class="nav-line"><td>NAV per share</td><td class="n small">{orders.issued > 0n && <>${dollars(orders.money)} ÷ {units(orders.issued)} shares</>}</td>
              <td class="n">${sharePrice(nav.share_price)}</td></tr>
          </tbody>
        )}
      </table>
      <p class="small">The divider only says into how many shares the first money is cut. Any other number would give the investors the same value.
        From the next period on, new money is divided by the NAV per share of that period.</p>
    </>
  );
}

/** From what the fund owns to the NAV per share, and on to what the orders bring. */
function Worked({ nav, assets, orders, caption }) {
  const held = nav.lines.map((line, i) => ({ ...line, ...assets[i] })).filter((line) => line.units > 0n);
  return (
    <table class="worked">
      {caption}
      <tbody>
        <tr><td>Cash</td><td /><td class="n">{dollars(nav.cash)}</td></tr>
        {held.map(({ symbol, name, unit, units: many, price, value }) => (
          <tr key={symbol}><td>{name}</td><td class="n small">{units(many)} {unit} at {feedDollars(price)}</td><td class="n">{dollars(value)}</td></tr>
        ))}
        <tr><td>Management fee owed</td><td /><td class="n">{lessCost(nav.fees_due)}</td></tr>
        <tr class="total"><td>Net assets</td><td /><td class="n">{dollars(nav.nav)}</td></tr>
        <tr class="nav-line"><td>NAV per share</td><td class="n small">{dollars(nav.nav)} ÷ {units(nav.shares)} shares</td><td class="n">{sharePrice(nav.share_price)}</td></tr>
      </tbody>
      {hasOrders(orders) && (
        <tbody>
          <tr><th colSpan={3} scope="rowgroup">After the reviewer's signature</th></tr>
          <OrderLines nav={nav} orders={orders} />
        </tbody>
      )}
    </table>
  );
}

const hasOrders = (orders) => Boolean(orders) && (orders.money > 0n || orders.leaving > 0n);

/** What the orders of a period bring at its NAV, one fact in each line. */
const OrderLines = ({ nav, orders: { money, issued, leaving, worth } }) => (
  <>
    {money > 0n && <tr><td>New money comes in</td><td /><td class="n">{dollars(money)}</td></tr>}
    {money > 0n && <tr><td>New shares</td><td class="n small">{dollars(money)} ÷ {sharePrice(nav.share_price)}</td><td class="n">{units(issued)}</td></tr>}
    {leaving > 0n && <tr><td>Shares handed in</td><td class="n small">{units(leaving)} shares, paid as far as the gate allows</td><td class="n">{dollars(worth)}</td></tr>}
    {leaving === 0n && <tr class="total"><td>Net assets then</td><td /><td class="n">{dollars(nav.nav + money)}</td></tr>}
  </>
);

/** The way out when the prices of a close cannot be used. */
const CloseAgain = ({ desk, closing, old, terms }) => (
  <SignLine desk={desk} id="close-again" role="administrator" verb={`Close period ${closing.period} again`} optional={!old}
    act={(person) => desk.house.attempt(person, "close_again", { administrator: person.address })}>
    {old
      ? <p>Period {closing.period} closed on {utcMoment(closing.at)}, and nobody signed its NAV within {Number(terms.sign_within) / 86_400} days.
        Those prices are too old now. Close the period again, at the prices of this moment.</p>
      : <p>Were the prices of the close wrong or missing? Then close the period again, at the prices of this moment. The orders stay
        as they are, and the record shows that it was done.</p>}
  </SignLine>
);

/** A try that has to fail, for whoever wants to see the fund refuse it. */
function WrongPrices({ desk, prices }) {
  const [wrong, setWrong] = useState(3);
  const bent = prices.map((price) => (price * BigInt(1000 + wrong * 10)) / 1000n);
  return (
    <div class="optional-test">
      <SignLine desk={desk} id="wrong-nav" role="administrator" optional verb="Try to propose this NAV" disabled={wrong === 0}
        act={(person) => desk.house.attempt(person, "propose_nav", { administrator: person.address, prices: bent })}>
        <h3>Optional test: a NAV with wrong prices</h3>
        <p>This is just a test. It shows what happens when the administrator proposes a NAV with prices that deviate from Reflector's
          prices of the close. The fund refuses it, however small the deviation is.</p>
        <label class="field">Prices {wrong === 0 ? "exactly right" : `${Math.abs(wrong)}% too ${wrong > 0 ? "high" : "low"}`}
          <input type="range" min="-5" max="5" step="1" value={wrong} onInput={(e) => setWrong(Number(e.currentTarget.value))} />
        </label>
      </SignLine>
    </div>
  );
}

function WaitingNav({ desk, view }) {
  const { house, people } = desk;
  const { waitingNav: nav, orders, roles, terms, closing } = view;
  const effect = orders && ordersAt(nav, orders, terms);
  const [, tick] = useState(0);
  useEffect(() => { const timer = setInterval(() => tick((n) => n + 1), 60_000); return () => clearInterval(timer); }, []);
  if (closing && isTooOld(closing, terms, seconds())) return <><CloseAgain desk={desk} closing={closing} old terms={terms} /><Answer desk={desk} id="close-again" /></>;
  return (
    <>
      <NavTable nav={nav} assets={view.assets} orders={effect} />
      {!isFirst(nav) && hasOrders(effect) && <ComingIn nav={nav} orders={effect} />}
      <Compared nav={nav} assets={view.assets} />
      <Signed role="administrator" address={roles.administrator} note={`proposed ${when(nav.proposed_at)}`} />
      {nav.feed_silent && !nav.officer_confirmed && (
        <SignLine desk={desk} id="confirm" role="officer" verb="Confirm without the feed"
          act={(person) => house.attempt(person, "confirm_without_feed", { officer: person.address, nav: nav.nav })}>
          <p>Reflector had no price when this period closed, so this NAV needs a third signature. The prices
            still have to stay within {terms.silent_move_bps / 100}% of the last ones the fund remembers.</p>
        </SignLine>
      )}
      <SignLine desk={desk} id="approve-nav" role="reviewer" verb={`Approve a NAV of ${sharePrice(nav.share_price)} per share`}
        act={(person) => house.attempt(person, "approve_nav", { reviewer: person.address, nav: nav.nav })}>
        <Effect nav={nav} orders={effect} />
      </SignLine>
      {people.reviewer && isFor(desk, "reviewer") && (
        <Reject desk={desk} id="reject" whom="administrator" start="Please check the prices again" act={(reviewer, reason) =>
          house.attempt(reviewer, "reject_nav", { reviewer: reviewer.address, reason })} />
      )}
      <Answer desk={desk} id="reject" />
    </>
  );
}

/** The administrator's prices next to those that the fund itself read when the period closed. */
function Compared({ nav, assets }) {
  const held = nav.lines.map((line, i) => ({ ...line, ...assets[i] })).filter((line) => line.units > 0n);
  if (held.length === 0) return <p>The fund owns no gold or euro yet, so there are no prices to compare with Reflector.</p>;
  const same = held.every(({ price, feed_price: feed }) => price === feed);
  return (
    <>
      <table class="compared">
        <caption>Are the prices right?</caption>
        <thead><tr><th>Asset</th><th class="n">Administrator</th><th class="n">Reflector at the close</th><th class="n">Difference</th></tr></thead>
        <tbody>
          {held.map(({ symbol, name, price, feed_price: feed }) => (
            <tr key={symbol}><td>{name}</td><td class="n">{feedDollars(price)}</td><td class="n">{feed > 0n ? feedDollars(feed) : "no price"}</td>
              <td class={`n ${price === feed ? "" : "off"}`}>{feed > 0n ? off(deviation(price, feed)) : "–"}</td></tr>
          ))}
        </tbody>
      </table>
      <p class="small"><Reflector /> is an independent service that publishes market prices on Stellar. The fund read these prices itself on{" "}
        {utcMoment(nav.closed_at)}, when the period closed. {same ? "There is no deviation." : "Where it had none, the administrator's price needs your eye."}</p>
    </>
  );
}

/** What the reviewer's signature brings into a fund that already has shares. */
const ComingIn = ({ nav, orders }) => (
  <>
    <p><b>Where are the new orders?</b> The NAV is worked out before them, so that nobody's order can change it.</p>
    <table>
      <caption>After the reviewer's signature</caption>
      <tbody><OrderLines nav={nav} orders={orders} /></tbody>
    </table>
  </>
);

/** What the reviewer agrees to, in the figures that are true a moment later. */
function Effect({ nav, orders }) {
  const { money = 0n, issued, leaving = 0n, worth } = orders ?? {};
  const [price, then] = [sharePrice(nav.share_price), dollars(nav.nav + money)];
  if (isFirst(nav)) {
    return (
      <p>By signing, the reviewer approves a NAV of {price} dollars per share. {money > 0n
        ? <>In the same moment the new money comes in, the investors get {units(issued)} shares, and the net assets
          are <b>exactly {then} dollars</b>.</>
        : "Nobody has put money in yet, so the net assets stay at zero."}</p>
    );
  }
  return (
    <p>By signing, the reviewer approves net assets of <b>exactly {dollars(nav.nav)} dollars</b> and a NAV of {price} dollars per share.
      {money > 0n && ` In the same moment ${dollars(money)} dollars of new money come in, and the investors get ${units(issued)} new shares.`}
      {leaving > 0n && ` Investors hand in ${units(leaving)} shares worth ${dollars(worth)} dollars, and are paid as far as the gate allows.`}
      {money > 0n && leaving === 0n && <> The net assets are then <b>exactly {then} dollars</b>.</>}</p>
  );
}

/** The NAV of one period. In the first one the orders belong to it, because without them there is nothing to show. */
export function NavTable({ nav, assets, orders }) {
  const caption = <caption>Net asset value of period {nav.period}, closed on {utcMoment(nav.closed_at)}</caption>;
  return isFirst(nav) ? <FirstPeriod nav={nav} orders={orders} caption={caption} /> : <Worked nav={nav} assets={assets} caption={caption} />;
}
