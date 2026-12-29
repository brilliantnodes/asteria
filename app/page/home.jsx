import { useState } from "preact/hooks";
import deployment from "../deployment.json";
import { openHouse } from "../lib/house.js";
import { contractPage } from "../lib/network.js";
import { NAME } from "./brand.js";
import example from "./example.json";
import { roleName, short } from "./format.js";
import { Masthead } from "./parts/masthead.jsx";
import { Opening } from "./parts/opening.jsx";
import { OnLedger, Scribble } from "./parts/signature.jsx";
import { setTable } from "../lib/table.js";
import { FUND_NAME, PRACTICE_LISTS } from "./practice.js";
import { keep, keepPlace, ownFunds } from "./session.js";

const SEATS = [
  ["manager", "buys and sells near the live price, and proposes everything else", "pay anyone alone"],
  ["administrator", "closes the period and proposes the NAV", "approve that NAV"],
  ["reviewer", "signs every NAV, every bill and every trade away from the live price, as the second person", "start one"],
  ["officer", "decides which wallets may hold shares", "touch money"],
  ["agent", "checks each request against sanctions lists", "approve anybody"],
];

export function Home() {
  return (
    <>
      <Masthead title={<p class="fund-name">An investment fund whose rules are code</p>}>
        <div class="opening">
          <div>
            <h1>No one can take the money alone.</h1>
            <p class="lead">In a small fund, the same person can often set the price, approve it and send the
              money. Investors find out later. {NAME} is a fund whose rules are a Stellar contract. Every NAV and
              every bill needs two people. The manager trades alone only near the live market price. The ledger refuses
              everything else.</p>
            <OpenFund />
          </div>
          <Example />
        </div>
      </Masthead>
      <main class="home">
        <section aria-labelledby="seats-title">
          <h2 id="seats-title">Take every seat</h2>
          <p>Your practice fund comes with the keys of all five people. Each signature belongs to one
            of them. Choose "Everybody" at the top and press "Try as somebody else" to sign from the wrong seat: the fund refuses. This page sends the call anyway, so that the
            ledger keeps the failed attempt.</p>
          <table class="seats">
            <thead><tr><th>Seat</th><th>Does</th><th>Can never</th></tr></thead>
            <tbody>{SEATS.map(([seat, does, never]) => <tr key={seat}><th scope="row"><i class="seat-dot" data-seat={seat} />{roleName(seat)}</th><td>{does}</td><td>{never}</td></tr>)}</tbody>
          </table>
        </section>

        <section aria-labelledby="new-title">
          <h2 id="new-title">Better for the investor than paper rules</h2>
          <dl class="promises">
            <div><dt>A way out that needs nobody</dt><dd>If the people vanish or the price feed dies, you hand your shares in,
              wait out the time in the terms, sign alone, and take your exact slice of the cash, gold and euro.</dd></div>
            <div><dt>Your name stays secret</dt><dd>The ledger gets only the result, “not on any list”, with a mathematical proof
              that your browser makes. It never gets the name.</dd></div>
            <div><dt>No wallet needed</dt><dd>Your fingerprint, face or screen lock can open an account and sign for it.</dd></div>
            <div><dt>Nobody can bend the NAV</dt><dd>The fund itself writes down the market prices at the moment when a period closes. A NAV with any
              other price is refused, however small the difference is.</dd></div>
            <div><dt>Prices are checked twice</dt><dd>The euro has two Reflector feeds with different sources, and they
              must agree. A price that stands still for a day no longer counts.</dd></div>
            <div><dt>Papers that prove themselves</dt><dd>Statements, factsheets and tax figures are worked out from the ledger. The code
              on each paper opens the same figures again.</dd></div>
          </dl>
        </section>

        <section aria-labelledby="check-title">
          <h2 id="check-title">Check it yourself</h2>
          <dl class="checks">
            <div><dt>Registry that opens the funds</dt><dd><a href={contractPage(deployment.registry)} target="_blank" rel="noreferrer">{short(deployment.registry)}</a>, with no owner</dd></div>
            <div><dt>Code every fund runs</dt><dd><code>{deployment.code.fund}</code></dd></div>
            <div><dt>A fund with eight periods behind it</dt><dd><a href={`#/fund/${example.history}`}>{short(example.history)}</a>, open to read</dd></div>
            <div><dt>Live prices</dt><dd><a href={contractPage(deployment.feed)} target="_blank" rel="noreferrer">Reflector</a>, gold and euro</dd></div>
          </dl>
          <p class="small">Everything here runs on a test network with money that is worth nothing. It is not an
            offer to invest. {NAME} has no link to Asteria
            Investment Managers, Asteria Vision Fund or any other firm with that name.</p>
        </section>
      </main>
    </>
  );
}

/** A transaction from a real run, with the refused signature between the two good ones. */
const Example = () => (
  <figure class="slip example">
    <figcaption>{example.payment}</figcaption>
    <div class="sign-line signed">
      <span class="sign-role">Manager</span><span class="ink"><Scribble address={example.manager.address} /></span>
      <OnLedger hash={example.manager.proposed}>proposed</OnLedger>
    </div>
    <div class="sign-line crossed">
      <span class="sign-role">Reviewer</span><span class="ink"><Scribble address={example.manager.address} /></span>
      <OnLedger hash={example.manager.refused}>refused</OnLedger>
    </div>
    <div class="stamp"><strong>Refused</strong><p>The manager signed for the reviewer. The ledger kept the attempt.</p></div>
    <div class="sign-line signed">
      <span class="sign-role">Reviewer</span><span class="ink"><Scribble address={example.reviewer.address} /></span>
      <OnLedger hash={example.reviewer.paid}>traded</OnLedger>
    </div>
    <p class="small">From a <a href={`#/fund/${example.fund}`}>fund that already ran</a>. Each link opens the transaction.</p>
  </figure>
);

function OpenFund() {
  const [currency, setCurrency] = useState("TUSD");
  const [hashes, setHashes] = useState(null); // of the steps that are done, while a fund opens
  const [problem, setProblem] = useState(null);
  const [inviting, setInviting] = useState(false);
  const mine = ownFunds();
  const open = async (event) => {
    event.preventDefault();
    setProblem(null);
    setHashes([]);
    try {
      const house = await openHouse(deployment, {
        name: FUND_NAME,
        currency,
        terms: { required_lists: PRACTICE_LISTS },
        report: (text, hash) => setHashes((before) => [...before, hash]),
      });
      keep(house);
      location.hash = `#/fund/${house.fund.address}`;
    } catch (error) {
      setProblem(error.message);
      setHashes(null);
    }
  };
  const invite = async () => {
    setProblem(null);
    setInviting(true);
    try {
      const host = await setTable();
      keepPlace(host.address, { host });
      location.hash = `#/table/${host.address}`;
    } catch (error) {
      setProblem(error.message);
      setInviting(false);
    }
  };
  if (hashes) return <Opening hashes={hashes} />;
  return (
    <form class="open-fund" onSubmit={open}>
      <button type="submit" class="big">Open a practice fund</button>
      <button type="button" class="quiet" disabled={inviting} onClick={invite}>{inviting ? "Setting the table…" : "Run one with other people"}</button>
      <label class="field">Investors pay in
        <select value={currency} onChange={(e) => setCurrency(e.currentTarget.value)}>
          <option value="TUSD">Test dollars, given to you</option>
          <option value="USDC">Circle's test USDC, from Varial</option>
        </select>
        {currency === "USDC" && <small>You need the Varial wallet, and dollars from <a href="https://faucet.circle.com" target="_blank" rel="noreferrer">faucet.circle.com</a>.</small>}
      </label>
      <p class="small">No wallet or sign-up needed. The practice keys are made in this tab and gone when you close it. A fund with other people stays on this device.</p>
      {mine.length > 0 && <p class="small">Your funds here: {mine.map((fund) => <a key={fund} href={`#/fund/${fund}`}>{short(fund)}</a>)}</p>}
      {problem && <p class="problem" role="alert">{problem}</p>}
    </form>
  );
}
