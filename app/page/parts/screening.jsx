import { useEffect, useState } from "preact/hooks";
import { loadLists, textOf } from "../../lib/lists.js";
import { newSecret } from "../../lib/name-proof.js";
import { isComparable, screen } from "../../lib/screening.js";
import { fingerprint, hex } from "../../lib/network.js";
import { day, short, utcDay, when } from "../format.js";
import { sealName } from "../prover.js";
import { hasEnded, isProved } from "./next.js";
import { ReceiveNote, SendNote } from "./private-note.jsx";
import { Elsewhere, isFor } from "./screens.jsx";
import { Answer, Signed, SignLine } from "./signature.jsx";

const YEAR = 365 * 86_400;
const now = () => Math.floor(Date.now() / 1000);
const [REFUSED, FROZEN] = [2, 3];

export function Screening({ desk, view }) {
  const { people, file, house, lists, applicant } = desk;
  const person = ownerOf(file, desk.name);
  const asked = file && file.asked_at > 0n;
  const screened = asked && file.screened_at > 0n;
  const ended = hasEnded(file);
  const proved = asked && isProved(file, view.terms, lists);
  const decision = (signer, approve) => house.attempt(signer, "decide", {
    officer: signer.address,
    wallet: applicant,
    request: file.request,
    evidence: desk.report ? fingerprint(desk.report) : file.evidence,
    approve,
    valid_until: BigInt(now() + YEAR - 3600),
  });

  // A request whose name is lost cannot be checked, so a new one may take its place.
  const mayAsk = people.investor && file?.standing !== FROZEN && (asked ? !person && !screened : file?.standing !== 1 || ended);

  return (
    <>
      {!asked && ended && <p class="problem">The approval has ended. {person?.name ?? "The investor"} can still
        hand in shares, and can ask again.</p>}
      {!asked && file?.standing === 1 && !ended && (
        <p class="done">{person?.name ?? "This investor"} is approved until {day(file.valid_until)}, and may hold shares.</p>
      )}
      {!asked && file?.standing === REFUSED && <p class="problem">The officer refused this request.</p>}
      {!asked && file?.standing === FROZEN && <p class="problem">The officer has frozen this wallet.</p>}
      {person && file && isFor(desk, "investor", "agent") && <TwoViews person={person} file={file} />}
      {!screened && desk.agentOff && house.shared && people.officer && isFor(desk, "officer") && <LetTheAgentIn desk={desk} />}
      {asked && !screened && house.shared && people.investor && !people.agent && person && isFor(desk, "investor") && (
        <SendNote what={{ name: person.name, secret: person.secret }}>Now tell the screening agent your name and the secret number behind the seal, in
          private. Send this note to the person who opened the fund.</SendNote>
      )}
      {asked && !person && people.agent && house.shared && !screened && isFor(desk, "agent") && <ReceiveName desk={desk} file={file} />}
      {asked && !person && !house.shared && <p>Only the tab that asked knows the name behind this seal{screened ? "." : ", so the agent cannot check it. Ask again from here."}</p>}
      {mayAsk && <AskForm desk={desk} />}
      {asked && <SecretCheck desk={desk} proved={proved} file={file} person={person} />}
      {asked && !screened && person && people.agent && <AgentCheck desk={desk} file={file} person={person} />}
      {asked && !screened && desk.agentOff && (house.shared ? people.officer : person) && <WithoutTheAgent desk={desk} file={file} />}
      {screened && (
        <>
          <Signed role="agent" address={view.roles.agent}
            note={`checked ${when(file.screened_at)}`} />
          {isFor(desk, "agent", "officer") && <PrivateFile desk={desk} file={file} />}
          {house.shared && people.agent && !people.officer && desk.report && isFor(desk, "agent") && (
            <SendNote what={{ report: desk.report }}>Send the private file to the compliance officer.</SendNote>
          )}
          {house.shared && people.officer && !desk.report && isFor(desk, "officer") && <ReceiveReport desk={desk} file={file} />}
          <SignLine desk={desk} id="decide" role="officer" optional={!proved}
            verb={proved ? "Approve this wallet" : "Try to approve without the proof"} act={(signer) => decision(signer, true)}>
            {proved
              ? <p>The agent has only recommended. The officer decides, for one year at most, and signs
                the fingerprint of the file above.</p>
              : <p><b>Optional: see the fund refuse.</b> The investor has not passed the secret sanctions check.
                Until then the fund does not let the officer approve.</p>}
          </SignLine>
          {people.officer && isFor(desk, "officer") && <button type="button" class="quiet" disabled={Boolean(desk.busy)}
            onClick={() => desk.run("refuse", "officer", () => decision(people.officer, false))}>
            Refuse as the officer
          </button>}
          <Answer desk={desk} id="refuse" />
        </>
      )}
      {isFor(desk, "agent", "officer")
        ? <ListsUsed desk={desk} />
        : lists.length > 0 && <p class="small">The agent used {lists.length} sanctions lists. Their fingerprints are on the
          ledger, so an auditor can check later which copy was used.</p>}
    </>
  );
}

/** The person whose name is under the seal in the file, if this device knows them. */
const ownerOf = (file, person) => (person && file && person.seal === hex(file.asked_name) ? person : null);

/** The same request as the people in the room see it, and as everybody else does. */
const TwoViews = ({ person, file }) => (
  <dl class="two-views">
    <div><dt>In private</dt><dd>Name: {person.name}</dd></div>
    <div><dt>On the ledger, for everybody</dt><dd>Sealed name: <code>{short(hex(file.asked_name))}</code></dd></div>
  </dl>
);

function AskForm({ desk }) {
  const { house, people } = desk;
  const [name, setName] = useState("Ada Example");
  const ask = async (signer) => {
    const person = { name, secret: newSecret(), wallet: people.investor.address };
    const seal = await sealName(person);
    // Kept before it is sent: once the seal is on the ledger, nobody can work out the name again.
    if (signer === people.investor) desk.setName({ ...person, seal: hex(seal) });
    return house.attempt(signer, "ask_screening", { investor: signer.address, name: seal });
  };
  const readable = isComparable(name);
  return (
    <>
    <SignLine desk={desk} id="ask" role="investor" verb="Ask to be screened" disabled={!readable} act={ask}>
      <label class="field">The investor's name
        <input value={name} maxLength={60} required onInput={(e) => setName(e.currentTarget.value)} />
        <small>To see somebody fail, try <button type="button" class="as-link"
          onClick={() => setName("Orlan Vexley")}>Orlan Vexley</button>, who is on our list of made-up names.</small>
        {name.trim() && !readable && <small class="problem">Please write it in Latin letters, as in a passport.
          The sanctions lists do, and no other name could be compared with them.</small>}
      </label>
    </SignLine>
    {isFor(desk, "investor") && <SecretName />}
    </>
  );
}

/** Why the fund can check a name that it never hears. */
const SecretName = () => (
  <div class="secret-name">
    <p><b>Your name stays secret.</b> Your browser compares it with the sanctions lists. The blockchain gets only the
      result, “not on any list”, with a mathematical proof that it is true. It never gets the name.</p>
    <p>It is like a letter from your bank that says “this client has enough money” and does not show the balance. This is
      called a zero-knowledge proof.</p>
    <p class="small">Only two others hear the name, in private: the fund's screening agent and its compliance officer.</p>
  </div>
);

const OFFICIAL = {
  OFAC: "https://sanctionslist.ofac.treas.gov/Home/SdnList",
  UN: "https://scsanctions.un.org/search",
};

/** The lists behind a check: whose they are, how fresh, and whether the ledger knows the same copy. */
function ListsUsed({ desk: { lists: posted, house } }) {
  const [rows, setRows] = useState(null);
  useEffect(() => {
    let latest = true;
    Promise.all([loadLists(), Promise.all(posted.map((number) => house.fund.read("list", { number })))]).then(([known, records]) => {
      if (!latest) return;
      setRows(known.map((list) => {
        const record = records.findLast(({ name }) => name === list.name);
        return { ...list, record, same: record && hex(record.fingerprint) === hex(fingerprint(textOf(list))) };
      }));
    }, () => {});
    return () => { latest = false; };
  }, [posted.length]);
  if (!rows) return null;
  return (
    <div class="lists-used">
      <table>
        <caption>The lists that the agent checks</caption>
        <thead><tr><th>List</th><th class="n">Entries</th><th>Published</th><th>On the ledger</th></tr></thead>
        <tbody>
          {rows.map(({ name, title, entries, published, record, same }) => (
            <tr key={name}>
              <td>{OFFICIAL[name] ? <a href={OFFICIAL[name]} target="_blank" rel="noreferrer">{title}</a> : title}</td>
              <td class="n">{entries.length.toLocaleString("en-GB")}</td>
              <td class="day">{published ? `${utcDay(Date.parse(published) / 1000, true)} ${published.slice(0, 4)}` : "by us"}</td>
              <td>{!record ? "at the first check" : same ? "same copy" : "another copy"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p class="small">The agent compares the investor's name with every name and alias on them, and the wallet with the wallets
        that the US Treasury names. The fingerprint of each copy is on the ledger, so an auditor can check later which one was used.</p>
    </div>
  );
}

/** The agent posts its lists if it has not, checks the request, and records that it did. */
function AgentCheck({ desk, file, person }) {
  const { house } = desk;
  const work = async () => {
    // The investor told the agent the name and the secret number. Do they give this seal?
    if (hex(await sealName(person)) !== hex(file.asked_name)) {
      throw new Error("This name does not belong to the seal on the ledger.");
    }
    const known = await loadLists();
    const numbers = [...desk.lists];
    for (const list of known.slice(numbers.length)) numbers.push((await house.postList(list)).value);
    const paper = JSON.stringify({ ...screen(person, known), secret: person.secret });
    desk.setReport(paper);
    return house.recordScreening({ address: desk.applicant }, file.request, paper, numbers);
  };
  const label = desk.busy === "agent" ? "The agent is checking…" : "Let the agent check";
  if (!isFor(desk, "agent", "officer")) return !desk.agentOff && <Elsewhere desk={desk} role="agent" what="check the name" />;
  return (
    <div class="sign-form">
      {isFor(desk, "agent") ? <>
      <p>Now the investor gives the name, <b>{person.name}</b>, to the agent in private, with the secret number
        behind the seal. {!house.shared && "Here you are both, so it stays in this browser. "}The agent compares the
        name and the wallet with the official OFAC and UN sanctions lists. Its key opens one door: it can
        recommend, nothing else.</p>
      <button type="button" disabled={Boolean(desk.busy) || desk.agentOff}
        onClick={() => desk.run("agent", "agent", work)}>
        {desk.agentOff ? (house.shared ? "Waiting for the officer to let the agent in" : "The agent is switched off") : label}
      </button>
      <Answer desk={desk} id="agent" />
      </> : !desk.agentOff && <Elsewhere desk={desk} role="agent" what="check the name" />}
      <SignLine desk={desk} id="too-soon" role="officer" optional verb="Try to approve without a check"
        act={(signer) => house.attempt(signer, "decide", {
          officer: signer.address, wallet: desk.applicant, request: file.request,
          evidence: fingerprint("no file"), approve: true, valid_until: BigInt(now() + 86_400),
        })}>
        <p><b>Optional: see the fund refuse.</b> Here the officer signs before the agent has checked anything.</p>
      </SignLine>
    </div>
  );
}

/** The officer owns the agent's account, so only the officer can give the agent's key its one right. */
export const LetTheAgentIn = ({ desk }) => (
  <div class="sign-form">
    <p>The screening agent has a key that opens nothing yet. You can let it in for a day. It can
      then recommend, and nothing else.</p>
    <button type="button" disabled={Boolean(desk.busy)} onClick={() => desk.run("let-in", "officer", async () =>
      ({ ...await desk.house.appointAgent(), did: "Let the agent in" }))}>Let the agent in</button>
    <Answer desk={desk} id="let-in" />
  </div>
);

function ReceiveName({ desk, file }) {
  const take = async ({ name, secret }) => {
    const person = { name, secret, wallet: desk.applicant };
    const seal = name && secret ? hex(await sealName(person)) : null;
    if (seal !== hex(file.asked_name)) return "This name does not belong to the seal on the ledger.";
    desk.setName({ ...person, seal });
    return null;
  };
  return <ReceiveNote take={take}>The investor sends you the name and the secret number in private, so that the agent can check them.</ReceiveNote>;
}

function ReceiveReport({ desk, file }) {
  const take = async ({ report }) => {
    if (!report || hex(fingerprint(report)) !== hex(file.evidence)) return "This is not the file whose fingerprint the agent put on the ledger.";
    desk.setReport(report);
    return null;
  };
  return <ReceiveNote take={take}>The person who runs the agent sends you its private file. Read it before you decide.</ReceiveNote>;
}

/** The officer's other way: without an agent and without a proof, but with a reason for all to read. */
function WithoutTheAgent({ desk, file }) {
  const [reason, setReason] = useState("Passport and lists checked by hand");
  return (
    <SignLine desk={desk} id="by-hand" role="officer" verb="Approve by hand" disabled={!reason.trim()}
      act={(signer) => desk.house.attempt(signer, "decide_unscreened", {
        officer: signer.address, wallet: desk.applicant, request: file.request,
        approve: true, valid_until: BigInt(now() + YEAR - 3600), reason,
      })}>
      <label class="field">Why without the agent
        <input value={reason} maxLength={60} required onInput={(e) => setReason(e.currentTarget.value)} />
        <small>The reason goes on the ledger, where everybody can read it.</small>
      </label>
    </SignLine>
  );
}

/** Where the secret check stands. The investor's browser makes it and sends it without another signature. */
function SecretCheck({ desk, proved, file, person }) {
  const { people, busy, answers, proof } = desk;
  if (proved) {
    return <p class="done">Passed the sanctions check, name kept secret. The contract checked the proof itself: the name is on none
      of the {file.cleared.length} lists.</p>;
  }
  if (!person || !people.investor) {
    return desk.house.shared && <p class="elsewhere">The investor's own browser sends the secret sanctions check by itself, once the agent has
      posted the lists.</p>;
  }
  if (!isComparable(person.name)) {
    return <p class="problem">A check of this name would say nothing, because the lists are written in
      Latin letters. The investor should ask again with the name as a passport spells it.</p>;
  }
  if (person.listed) {
    return <p class="problem">{person.name} is on the {person.listed} list, so this name cannot pass the sanctions check.</p>;
  }
  if (answers.prove && !busy && proof.ready) {
    return (
      <div class="sign-form">
        <Answer desk={desk} id="prove" />
        <button type="button" onClick={proof.again}>Send the secret check again</button>
      </div>
    );
  }
  return <p class="writing">{proof.ready
    ? "The investor's browser is sending the secret sanctions check…"
    : "The investor's browser is preparing the secret sanctions check. It goes to the fund by itself, once the agent has posted the lists."}</p>;
}

const SHOWN = 3;
const describe = ({ list, entry, known, score, by }) => (
  <li key={list + entry}>{entry}{known && known !== entry && `, also known as ${known}`}, on the {list} list
    ({by === "wallet" ? "same wallet" : `${Math.round(score * 100)}% alike`})</li>
);

function PrivateFile({ desk, file }) {
  if (!desk.report) return null;
  const { name, comparable, findings, lists, recommendation } = JSON.parse(desk.report);
  const checked = lists.reduce((sum, { entries }) => sum + entries, 0).toLocaleString("en");
  const matches = hex(fingerprint(desk.report)) === hex(file.evidence);
  return (
    <aside class="private">
      <h4>The agent's private file</h4>
      <p>Name: <strong>{name}</strong></p>
      <p>Recommendation: <strong>{recommendation}</strong>. {findings.length === 0
        ? comparable && `No match in ${checked} entries.`
        : `${findings.length} close ${findings.length === 1 ? "match" : "matches"} in ${checked} entries.`}</p>
      {!comparable && <p>This name cannot be compared with the lists. Ask for it in Latin letters.</p>}
      {findings.length > 0 && <ul>{findings.slice(0, SHOWN).map(describe)}</ul>}
      {findings.length > SHOWN && <p>And {findings.length - SHOWN} more.</p>}
      <p class="small">{lists.filter(({ published }) => published)
        .map(({ name, published }) => `${name} list of ${published}`).join(", ")}</p>
      <p class="small">Only the agent and the officer see this. The ledger gets the file's fingerprint
        {" "}<code>{short(hex(file.evidence))}</code>{matches ? ", and it matches" : ""}. A public
        finding could warn the person who was checked. The file also holds the secret number, so
        nobody can guess the name from the fingerprint.</p>
    </aside>
  );
}
