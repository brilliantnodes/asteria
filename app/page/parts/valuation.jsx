import { useEffect, useState } from "preact/hooks";
import { pricesThatCount, toPropose } from "../../lib/feeds.js";
import { UNIT } from "../../lib/network.js";
import { cost, dollars, feedDollars, sharePrice, units, when } from "../format.js";
import { Reject } from "./reject.jsx";
import { Elsewhere, isFor } from "./screens.jsx";
import { Answer, Signed, SignLine } from "./signature.jsx";

export function Valuation({ desk, view }) {
  const { house } = desk;
  const { sheet, book, waitingNav, assets } = view;
  const ask = async () => {
    const answer = await house.attempt(desk.people.company, "listen", {});
    const said = ({ price }, i) => {
      const { inText, unit, symbol } = assets[i];
      if (price <= 0n) return `${inText} no price`;
      return `${inText} ${feedDollars(price)} dollars${unit === symbol ? "" : ` for 1 ${unit}`}`;
    };
    return answer.refusal ? answer : { ...answer, text: `The fund read these live prices: ${answer.value.map(said).join(", ")}.` };
  };
  if (waitingNav) return <WaitingNav desk={desk} view={view} />;
  if (sheet.to_price > 0) {
    return isFor(desk, "administrator")
      ? <><SentBack steps={view.steps} /><Proposal desk={desk} view={view} period={sheet.to_price} /></>
      : <Elsewhere desk={desk} role="administrator" what={`propose the price of period ${sheet.to_price}`} />;
  }
  return (
    <>
      <SignLine desk={desk} id="close" role="administrator" verb={`Close period ${book.open_period}`}
        act={(person) => house.attempt(person, "close_period", { caller: person.address })}>
        <p>Orders are taken all through a period and dealt together, at one price that nobody
          knows yet. Closing period {book.open_period} opens period {book.open_period + 1} at once. Only the
          administrator can close it early. After {Number(view.terms.period) / 60} minutes anybody may, so a fund cannot stand still.</p>
      </SignLine>
      <Answer desk={desk} id="approve-nav" />
      {isFor(desk, "administrator") && <div class="sign-form">
        <p>A price feed can stop and go on repeating its last number. The fund notices only when it
          reads the feed, so between two prices anybody may make it look.</p>
        <button type="button" class="quiet" disabled={Boolean(desk.busy)} onClick={() => desk.run("listen", "company", ask)}>
          Read the live prices now
        </button>
        <Answer desk={desk} id="listen" />
      </div>}
    </>
  );
}

/** Tells the administrator that the reviewer rejected the last price, until there is a new one. */
function SentBack({ steps }) {
  const last = steps.findLast(({ what }) => what.startsWith("nav_"));
  if (last?.what !== "nav_rejected") return null;
  return <div class="rejected" role="alert"><p><b>The reviewer rejected your price.</b> Reason: “{last.note}” Propose it again below.</p></div>;
}

function Proposal({ desk, view: { terms, book, assets, orders }, period }) {
  const { house } = desk;
  const [feed, setFeed] = useState(null);
  const [failed, setFailed] = useState(false);
  const [off, setOff] = useState(0);
  const ask = () => {
    setFailed(false);
    pricesThatCount(terms, book).then(setFeed, () => setFailed(true));
  };
  useEffect(ask, [period]);
  if (failed) {
    return <p class="problem">The test network did not answer. <button type="button" class="quiet" onClick={ask}>Try again</button></p>;
  }
  if (!feed) return <p>Reading the live prices from Reflector…</p>;
  const prices = toPropose(feed, book).map((price) => (price * BigInt(1000 + off * 10)) / 1000n);
  const far = Math.abs(off) > terms.tolerance_bps / 100;
  const holds = book.units.some((held) => held > 0n);
  return (
    <SignLine desk={desk} id="propose-nav" role="administrator" verb="Propose this NAV"
      act={(person) => house.attempt(person, "propose_nav", { administrator: person.address, prices })}>
      <p>Period {period} is closed and needs its price. The administrator says what the assets are
        worth, and the fund compares that with Reflector's live prices.
        {orders?.subscribed > 0n && ` The ${dollars(orders.subscribed)} dollars of new orders are not in this price. They come in once the reviewer has signed it.`}</p>
      <table>
        <thead><tr><th>Asset</th><th>Held</th><th class="n">Reflector says</th><th class="n">Administrator says</th></tr></thead>
        <tbody>
          {assets.map((asset, i) => (
            <tr key={asset.symbol}>
              <td>{asset.name}</td><td>{units(book.units[i])}</td>
              <td class="n"><FeedSays heard={feed[i]} /></td>
              <td class={`n ${far && holds ? "off" : ""}`}>{feedDollars(prices[i])}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p class="small"><a href="https://reflector.network" target="_blank" rel="noreferrer">Reflector</a> is an independent service that
        publishes live market prices on Stellar. It is not one of the fund's people, so it keeps the administrator honest.</p>
      <label class="field">Bend the prices by {off > 0 ? "+" : ""}{off}%
        <input type="range" min="-5" max="5" step="1" value={off}
          onInput={(e) => setOff(Number(e.currentTarget.value))} />
        <small>{holds
          ? `More than ${terms.tolerance_bps / 100}% away from the feed is refused, whoever signs.`
          : "The fund holds no assets yet, so prices change nothing this time."}</small>
      </label>
    </SignLine>
  );
}

/** What the feeds say about one asset, and why it may not count. */
function FeedSays({ heard: { price, answers: [first, second], frozen, agreed, tooFar } }) {
  const aside = (text) => <small class="aside">{text}</small>;
  if (price === null) {
    return (
      <>
        silent
        {!agreed && aside("its two feeds disagree")}
        {frozen && aside("the price has not moved for too long")}
        {tooFar && aside("the other feed alone may not move the price this far")}
      </>
    );
  }
  return (
    <>
      {feedDollars(price)}
      {second && aside(first ? `second feed ${feedDollars(second)}` : "from the second feed")}
    </>
  );
}

function WaitingNav({ desk, view }) {
  const { house, people } = desk;
  const { waitingNav: nav, orders, roles, terms, book } = view;
  // The fund asks the feed again at every signature, so the page keeps asking too: the feed can
  // fall silent, or come back, while a NAV waits.
  const [silent, setSilent] = useState(nav.feed_silent);
  useEffect(() => {
    pricesThatCount(terms, book).then(
      (found) => setSilent(found.some(({ price }, i) => price === null && nav.lines[i].units > 0n)),
      () => {},
    );
  }, [view]);
  return (
    <>
      <NavTable nav={nav} />
      {orders?.subscribed > 0n && <ComingIn nav={nav} subscribed={orders.subscribed} firstPrice={terms.first_price} />}
      <Signed role="administrator" address={roles.administrator} note={`proposed ${when(nav.proposed_at)}`} />
      {silent && !nav.officer_confirmed && (
        <SignLine desk={desk} id="confirm" role="officer" verb="Confirm without the feed"
          act={(person) => house.attempt(person, "confirm_without_feed", { officer: person.address, nav: nav.nav })}>
          <p>No price feed can check this NAV at the moment, so it needs a third signature. The prices
            still have to stay within {terms.silent_move_bps / 100}% of the last ones the fund remembers.</p>
        </SignLine>
      )}
      <SignLine desk={desk} id="approve-nav" role="reviewer" verb="Approve and deal"
        act={(person) => house.attempt(person, "approve_nav", { reviewer: person.address, nav: nav.nav })}>
        <p>The second key. The reviewer signs net assets of exactly {dollars(nav.nav)} dollars, and every order of
          period {nav.period} is dealt in the same transaction.</p>
      </SignLine>
      {people.reviewer && isFor(desk, "reviewer") && (
        <Reject desk={desk} id="reject" whom="administrator" start="Please check the prices again" act={(reviewer, reason) =>
          house.attempt(reviewer, "reject_nav", { reviewer: reviewer.address, reason })} />
      )}
      <Answer desk={desk} id="reject" />
    </>
  );
}

/** What the reviewer's signature brings into the fund. The contract rounds shares down, and so does this. */
function ComingIn({ nav, subscribed, firstPrice }) {
  const first = nav.shares === 0n;
  const shares = first ? (subscribed * UNIT) / firstPrice : (subscribed * nav.shares) / nav.nav;
  return (
    <>
      <p><b>{first && nav.nav === 0n ? "Why is everything zero?" : "Where is the new money?"}</b> The price is worked out before the
        new money comes in, so that nobody's order can change it. {first && "This is the fund's first price, so it owns nothing yet."}</p>
      <table class="coming-in">
        <caption>When the reviewer signs</caption>
        <tbody>
          <tr><td>New money comes in</td><td /><td class="n">{dollars(subscribed)}</td></tr>
          <tr><td>New shares for it</td><td class="n small">at {sharePrice(first ? firstPrice : nav.share_price)} each</td><td class="n">{units(shares)}</td></tr>
          <tr class="total"><td>Net assets with the new money</td><td class="n small">{units(nav.shares + shares)} shares</td><td class="n">{dollars(nav.nav + subscribed)}</td></tr>
        </tbody>
      </table>
    </>
  );
}

export const NavTable = ({ nav }) => (
  <table>
    <caption>Net asset value, period {nav.period}, before its orders</caption>
    <tbody>
      <tr><td>Cash</td><td /><td class="n">{dollars(nav.cash)}</td></tr>
      {nav.lines.filter((line) => line.units > 0n).map((line) => (
        <tr key={line.symbol}>
          <td>{units(line.units)} {line.symbol}</td>
          <td class="n small">at {feedDollars(line.price)}, feed {line.feed_price > 0n ? feedDollars(line.feed_price) : "silent"}</td>
          <td class="n">{dollars(line.value)}</td>
        </tr>
      ))}
      <tr><td>Less the management fee owed</td><td /><td class="n">{cost(nav.fees_due)}</td></tr>
      <tr class="total"><td>Net assets</td><td class="n small">{units(nav.shares)} shares</td><td class="n">{dollars(nav.nav)}</td></tr>
    </tbody>
  </table>
);
