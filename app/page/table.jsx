import { useEffect, useState } from "preact/hooks";
import deployment from "../deployment.json";
import { joinHouse, openHouse } from "../lib/house.js";
import { accountExists, fundWithTestXlm, newSalt, personWithKey } from "../lib/network.js";
import { newPasskey, NO_READER, openPasskeyAccount, passkeysWork } from "../lib/passkey.js";
import { announce, readTable, TABLE_SEATS, takeSeat } from "../lib/table.js";
import { NAME } from "./brand.js";
import { roleName, short } from "./format.js";
import { Code, isLocal } from "./parts/code.jsx";
import { Opening } from "./parts/opening.jsx";
import { Masthead } from "./parts/masthead.jsx";
import { keepLooking } from "./patience.js";
import { Scribble } from "./parts/signature.jsx";
import { FUND_NAME, PRACTICE_LISTS } from "./practice.js";
import { keep, keepPlace, ownFunds, placeAt } from "./session.js";
import { connectWallet, NEW_TO_VARIAL } from "./wallet.js";

const LOOKS = { soon: 4_000, late: 15_000 };
const DOES = {
  manager: "buys and sells near the live price, and proposes everything else",
  administrator: "closes the period and proposes the NAV",
  reviewer: "signs every NAV, every bill and every trade away from the live price, as the second person",
  officer: "decides which wallets may hold shares",
  investor: "puts money in, and can leave alone",
};
const inside = (seat) => (seat === "investor" ? "the investor" : `the ${roleName(seat).toLowerCase()}`);

export function Table({ address }) {
  const [place, setPlace] = useState(() => placeAt(address));
  const [table, setTable] = useState(null);
  const [problem, setProblem] = useState(null);
  const [unread, setUnread] = useState(null); // why the table cannot be read
  const [busy, setBusy] = useState(null); // what is going on, in words
  const [opening, setOpening] = useState(null); // transactions of the steps that are done, while the fund opens

  useEffect(() => {
    let latest = true;
    let before;
    const look = async () => {
      const seen = await readTable(address).catch((error) => { if (latest) setUnread(error.message); });
      if (!latest || !seen) return false;
      setTable(seen);
      setUnread(null);
      const now = JSON.stringify(seen);
      const news = now !== before;
      before = now;
      return news;
    };
    look();
    const stop = keepLooking(look, LOOKS);
    return () => { latest = false; stop(); };
  }, [address]);

  const attempt = async (words, task) => {
    setProblem(null);
    setBusy(words);
    await task().catch((error) => setProblem(error.message));
    setBusy(null);
  };

  const sit = (seat, how) => attempt("Making your account and taking the seat…", async () => {
    const helper = personWithKey("company");
    // The device asks first: some browsers let it do so only right after a click.
    const passkey = how === "passkey" && await newPasskey(NAME);
    const person = how === "wallet" ? await connectWallet() : personWithKey(seat);
    const needsXlm = passkey ? [helper] : [helper, ...(await accountExists(person.address) ? [] : [person])];
    await Promise.all(needsXlm.map((one) => fundWithTestXlm(one.address)));
    if (how === "wallet" && needsXlm.includes(person)) setBusy(`Sign in Varial to take the seat. ${NEW_TO_VARIAL}`);
    const salt = passkey ? newSalt() : undefined;
    const owner = passkey ? await openPasskeyAccount(deployment, passkey, helper, salt) : person;
    const mine = { seat, person: owner, helper };
    // Kept before the ledger knows, so that a reload in between does not lose the key to the seat.
    keepPlace(address, mine);
    await takeSeat(passkey ? helper : owner, address, seat, salt);
    setPlace({ ...mine, taken: true });
  });

  const open = () => attempt("Looking who has a seat…", async () => {
    // Somebody may have sat down since the last look. The host should see who, and then decide.
    const fresh = await readTable(address);
    const { seats } = fresh;
    if (JSON.stringify(seats) !== JSON.stringify(table.seats)) {
      setTable(fresh);
      throw new Error("Somebody has just sat down. Look at the seats again, and then open the fund.");
    }
    setOpening([]);
    const house = await openHouse(deployment, {
      name: FUND_NAME,
      terms: { required_lists: PRACTICE_LISTS },
      seated: seats,
      report: (text, hash) => setOpening((before) => [...before, hash]),
    }).catch((error) => {
      setOpening(null);
      throw error;
    });
    keep(house);
    await announce(place.host, { fund: house.fund.address, agent: house.agentKey });
    location.hash = `#/fund/${house.fund.address}`;
  });

  // Somebody else may have been faster by a second. The ledger says who came first.
  const holder = place?.seat && table?.seats[place.seat];
  const lost = holder && holder !== place.person.address;
  const seated = place?.seat && !lost && (place.taken || holder);
  const fund = table?.fund;
  const goToFund = () => attempt("The fund is open. Going there…", async () => {
    const { seat, person, helper } = place;
    if (!ownFunds().includes(fund)) keep(await joinHouse(deployment, { address: fund, seat, person, helper, agentKey: table.agent, seated: table.seats }));
    location.hash = `#/fund/${fund}`;
  });
  useEffect(() => {
    if (fund && seated && !busy) goToFund();
  }, [fund, Boolean(seated)]);

  if (!table) return <><Masthead /><main class="message"><p role="status">{unread ?? "Reading the table from the ledger…"}</p>{unread && <p><a href="#/">Back to the start</a></p>}</main></>;
  return (
    <>
      <Masthead title={<p class="fund-name">A fund that people run together</p>} />
      <main class="table-page">
        <h1>{place?.host ? "Ask others to take a seat" : seated ? `You are ${inside(place.seat)}` : "Take a seat"}</h1>
        {place?.host && <Invite address={address} />}
        {!place?.host && !seated && <p class="lead">This fund is run by people who each sign on their own device. Nobody can sign
          for you, and you cannot sign for anybody else. Everything is on a test network, with money that is worth nothing.</p>}
        {seated && <p class="lead">You sign on this device, and nobody else can. {fund
          ? "" : "Wait for the person who sent you the link to open the fund. This page goes there by itself."}</p>}
        {lost && !fund && <p class="problem">Somebody else took that seat a moment before you. Please choose another one.</p>}
        <Seats table={table} place={seated ? place : null} />
        {!place?.host && !seated && !fund && <Choose taken={table.seats} busy={Boolean(busy)} sit={sit} />}
        {fund && seated && !busy && <p><button type="button" onClick={goToFund}>Go to the fund</button></p>}
        {fund && place?.host && ownFunds().includes(fund) && <p><a href={`#/fund/${fund}`}>The fund is open. Go there.</a></p>}
        {fund && !(place?.host && ownFunds().includes(fund)) && (!seated || problem) && <p><a href={`#/fund/${fund}`}>The fund is open. Look at it as a visitor.</a></p>}
        {place?.host && !fund && !opening && (
          <>
            <button type="button" class="big" disabled={Boolean(busy)} onClick={open}>Open the fund</button>
            <p class="small">Seats that nobody took stay with you, on practice keys. So does the screening agent, which is a program. This
              browser keeps them, so come back to it if you close the page.</p>
          </>
        )}
        {opening && !fund && <Opening hashes={opening} seated={table.seats} />}
        {busy && !opening && <p role="status" class="writing">{busy}</p>}
        {problem && <p class="problem" role="alert">{problem}</p>}
      </main>
    </>
  );
}

const Seats = ({ table, place }) => (
  <table class="seats">
    <thead><tr><th>Seat</th><th>Does</th><th>Who</th></tr></thead>
    <tbody>
      {TABLE_SEATS.map((seat) => {
        const address = table.seats[seat];
        return (
          <tr key={seat}>
            <th scope="row"><i class="seat-dot" data-seat={seat} />{roleName(seat)}</th>
            <td>{DOES[seat]}</td>
            <td>{address
              ? <span class="ink-small"><Scribble address={address} /> {place?.person.address === address ? "you" : short(address)}</span>
              : <span class="small">free</span>}</td>
          </tr>
        );
      })}
    </tbody>
  </table>
);

/** The link, to send or to scan. It gives nobody a key: it only shows where the table is. */
function Invite({ address }) {
  const link = `${location.href.split("#")[0]}#/table/${address}`;
  const [copied, setCopied] = useState(false);
  const copy = () => navigator.clipboard.writeText(link).then(() => setCopied(true), () => {});
  return (
    <div class="invite">
      <Code text={link} />
      <div>
        <p class="lead">Send them this link, or let them scan it. Each one takes a seat, and signs with a fingerprint, a face or a wallet
          on their own phone or computer.</p>
        <p><code>{link}</code></p>
        <button type="button" class="quiet" onClick={copy}>{copied ? "Copied" : "Copy the link"}</button>
        {isLocal() && <p class="small">This page runs on your own computer, so the
          link works only here. Open it in another browser or in a private window: each of them can take one seat. Online it works anywhere.</p>}
      </div>
    </div>
  );
}

function Choose({ taken, busy, sit }) {
  const free = TABLE_SEATS.filter((seat) => !taken[seat]);
  const [chosen, setChosen] = useState(null);
  const seat = free.includes(chosen) ? chosen : free[0];
  if (!seat) return <p>Every seat is taken. You can watch the fund once it is open.</p>;
  return (
    <div class="sign-form">
      <label class="field">Your seat
        <select value={seat} onChange={(e) => setChosen(e.currentTarget.value)}>
          {free.map((name) => <option key={name} value={name}>{roleName(name)}</option>)}
        </select>
      </label>
      <p>How do you want to sign?</p>
      <p class="choices">
        {passkeysWork() && <button type="button" disabled={busy} onClick={() => sit(seat, "passkey")}>My fingerprint or face</button>}
        <button type="button" class={passkeysWork() ? "quiet" : ""} disabled={busy} onClick={() => sit(seat, "key")}>A key made on this device</button>
        <button type="button" class="quiet" disabled={busy} onClick={() => sit(seat, "wallet")}>My Varial wallet</button>
      </p>
      {passkeysWork() && <p class="small">{NO_READER}</p>}
    </div>
  );
}
