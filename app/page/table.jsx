import { useEffect, useMemo, useState } from "preact/hooks";
import qrcode from "qrcode-generator";
import deployment from "../deployment.json";
import { joinHouse, openHouse } from "../lib/house.js";
import { fundWithTestXlm, personWithKey } from "../lib/network.js";
import { newPasskey, openPasskeyAccount, passkeysWork } from "../lib/passkey.js";
import { announce, readTable, TABLE_SEATS, takeSeat } from "../lib/table.js";
import { NAME } from "./brand.js";
import { roleName, short } from "./format.js";
import { Scribble } from "./parts/signature.jsx";
import { FUND_NAME, PRACTICE_LISTS } from "./practice.js";
import { keep, keepPlace, ownFunds, placeAt } from "./session.js";
import { connectWallet } from "./wallet.js";

const LOOK_EVERY = 4_000;
const DOES = {
  manager: "proposes investments and payments",
  administrator: "closes the period and proposes the price",
  reviewer: "signs every price and payment as the second person",
  officer: "decides which wallets may hold shares",
  investor: "puts money in, and can leave alone",
};
const inside = (seat) => (seat === "investor" ? "the investor" : `the ${roleName(seat).toLowerCase()}`);

export function Table({ address }) {
  const [place, setPlace] = useState(() => placeAt(address));
  const [table, setTable] = useState(null);
  const [problem, setProblem] = useState(null);
  const [busy, setBusy] = useState(null); // what is going on, in words

  useEffect(() => {
    let latest = true;
    const look = () => readTable(address).then((seen) => latest && setTable(seen), () => {});
    look();
    const timer = setInterval(look, LOOK_EVERY);
    return () => { latest = false; clearInterval(timer); };
  }, [address]);

  const attempt = async (words, task) => {
    setProblem(null);
    setBusy(words);
    await task().catch((error) => setProblem(error.message));
    setBusy(null);
  };

  const sit = (seat, how) => attempt("Making your account and taking the seat…", async () => {
    const helper = personWithKey("company");
    const [person] = await Promise.all([
      how === "wallet" ? connectWallet() : personWithKey(seat),
      fundWithTestXlm(helper.address),
    ]);
    let owner = person;
    if (how === "passkey") owner = await openPasskeyAccount(deployment, await newPasskey(NAME), helper);
    else await fundWithTestXlm(person.address).catch((error) => { if (how !== "wallet") throw error; });
    await takeSeat(how === "passkey" ? helper : owner, address, seat, owner.address);
    const mine = { seat, person: owner, helper };
    keepPlace(address, mine);
    setPlace(mine);
  });

  const open = () => attempt("Opening the fund…", async () => {
    // Somebody may have sat down since the last look.
    const { seats } = await readTable(address);
    const house = await openHouse(deployment, {
      name: FUND_NAME,
      terms: { required_lists: PRACTICE_LISTS },
      seated: seats,
      report: (text) => setBusy(`${text}…`),
    });
    keep(house);
    await announce(place.host, { fund: house.fund.address, agent: house.agentKey });
    location.hash = `#/fund/${house.fund.address}`;
  });

  // Somebody else may have been faster by a second. The ledger says who came first.
  const lost = place?.seat && table?.seats[place.seat] && table.seats[place.seat] !== place.person.address;
  const fund = table?.fund;
  useEffect(() => {
    if (!fund || !place?.seat || lost || busy) return;
    attempt("The fund is open. Going there…", async () => {
      const { seat, person, helper } = place;
      if (!ownFunds().includes(fund)) keep(await joinHouse(deployment, { address: fund, seat, person, helper, agentKey: table.agent, seated: table.seats }));
      location.hash = `#/fund/${fund}`;
    });
  }, [fund, place, lost]);

  if (!table) return <main class="message"><p role="status">Reading the table from the ledger…</p></main>;
  const seated = place?.seat && !lost;
  return (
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
      {fund && !seated && <p><a href={`#/fund/${fund}`}>The fund is open. Look at it as a visitor.</a></p>}
      {place?.host && !fund && (
        <>
          <button type="button" class="big" disabled={Boolean(busy)} onClick={open}>Open the fund</button>
          <p class="small">Seats that nobody took stay with you, on practice keys. So does the screening agent, which is a program.</p>
        </>
      )}
      {busy && <p role="status" class="writing">{busy}</p>}
      {problem && <p class="problem" role="alert">{problem}</p>}
    </main>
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
            <th scope="row">{roleName(seat)}</th>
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
        {["localhost", "127.0.0.1"].includes(location.hostname) && <p class="small">This page runs on your own computer, so the
          link works only here: open it in other windows. Online it works anywhere.</p>}
      </div>
    </div>
  );
}

function Code({ text }) {
  const path = useMemo(() => {
    const code = qrcode(0, "M");
    code.addData(text);
    code.make();
    const size = code.getModuleCount();
    const dots = [];
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (code.isDark(y, x)) dots.push(`M${x} ${y}h1v1h-1z`);
    return { size, dots: dots.join("") };
  }, [text]);
  return (
    <svg class="code" viewBox={`-3 -3 ${path.size + 6} ${path.size + 6}`} role="img" aria-label="The link as a code to scan">
      <path d={path.dots} />
    </svg>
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
    </div>
  );
}
