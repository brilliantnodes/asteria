import { useState } from "preact/hooks";
import { loadLists } from "../../lib/lists.js";
import { screen } from "../../lib/screening.js";
import { fingerprint, hex } from "../../lib/network.js";
import { day, short, when } from "../format.js";
import { Answer, Signed, SignLine } from "./signature.jsx";

const YEAR = 365 * 86_400;
const now = () => Math.floor(Date.now() / 1000);

export function Screening({ desk, view }) {
  const { people, file, house, lists } = desk;
  const [name, setName] = useState("Ada Example");
  const asked = file && file.asked_at > 0n;
  const screened = asked && file.screened_at > 0n;
  const decision = (person, approve) => house.attempt(person, "decide", {
    officer: person.address,
    wallet: people.investor.address,
    request: file?.request ?? 1,
    approve,
    valid_until: BigInt(now() + YEAR - 3600),
  });

  return (
    <>
      {!asked && file?.standing === 1 && (
        <p class="done">{file.name} is approved until {day(file.valid_until)}, and may hold shares.</p>
      )}
      {!asked && file?.standing === 2 && <p class="problem">The officer refused this request.</p>}
      {!asked && file?.standing !== 1 && file?.standing !== 3 && (
        <SignLine desk={desk} id="ask" role="investor" verb="Ask to be screened" act={(person) =>
          house.attempt(person, "ask_screening", { investor: person.address, name })}>
          <label class="field">Name on the request
            <input value={name} maxLength={60} required onInput={(e) => setName(e.currentTarget.value)} />
            <small>This is public. Use a made-up name. Try <button type="button" class="as-link"
              onClick={() => setName("Orlan Vexley")}>Orlan Vexley</button>, who is on our list of made-up names.</small>
          </label>
        </SignLine>
      )}
      {asked && !screened && <AgentCheck desk={desk} file={file} />}
      {screened && (
        <>
          <Signed role="agent" address={view.roles.agent}
            note={`checked ${when(file.screened_at)}`} />
          <PrivateFile desk={desk} file={file} />
          <SignLine desk={desk} id="decide" role="officer" verb="Approve this wallet"
            act={(person) => decision(person, true)}>
            <p>The agent has only recommended. The officer decides, for one year at most.</p>
          </SignLine>
          <button type="button" class="quiet" disabled={Boolean(desk.busy)}
            onClick={() => desk.run("refuse", "officer", () => decision(people.officer, false))}>
            Refuse as the officer
          </button>
          <Answer desk={desk} id="refuse" />
        </>
      )}
      {!asked && file?.standing === 3 && <p class="problem">The officer has frozen this wallet.</p>}
      {lists.length > 0 && <p class="small">Lists posted by the agent: {lists.length}. Their
        fingerprints are on the ledger, so anyone can check later which copy was used.</p>}
    </>
  );
}

/** The agent posts its lists if it has not, checks the request, and records that it did. */
function AgentCheck({ desk, file }) {
  const { house, people } = desk;
  const work = async () => {
    const known = await loadLists();
    const numbers = [...desk.lists];
    for (const list of known.slice(numbers.length)) {
      numbers.push((await house.postList(list)).value);
      desk.setLists([...numbers]);
    }
    const report = screen({ name: file.asked_name, wallet: people.investor.address }, known);
    const paper = JSON.stringify(report);
    const recorded = await house.recordScreening(people.investor, file.request, paper, numbers);
    desk.setReport(paper);
    return recorded;
  };
  return (
    <div class="sign-form">
      <p>{file.asked_name} asked on {when(file.asked_at)}. The agent now compares the name and the
        wallet with the official OFAC and UN sanctions lists. Its key opens one door: it can recommend, nothing else.</p>
      <button type="button" disabled={Boolean(desk.busy)}
        onClick={() => desk.run("agent", "agent", work)}>
        {desk.busy === "agent" ? "The agent is checking…" : "Let the agent check"}
      </button>
      <Answer desk={desk} id="agent" />
      <SignLine desk={desk} id="too-soon" role="officer" verb="Approve without a check"
        act={(person) => house.attempt(person, "decide", {
          officer: person.address, wallet: people.investor.address, request: file.request,
          approve: true, valid_until: BigInt(now() + 86_400),
        })}>
        <p>Or see what happens when the officer signs too soon.</p>
      </SignLine>
    </div>
  );
}

const SHOWN = 3;
const describe = ({ list, entry, known, score, by }) => (
  <li key={list + entry}>{entry}{known && known !== entry && `, also known as ${known}`}, on the {list} list
    ({by === "wallet" ? "same wallet" : `${Math.round(score * 100)}% alike`})</li>
);

function PrivateFile({ desk, file }) {
  if (!desk.report) return null;
  const { comparable, findings, lists, recommendation } = JSON.parse(desk.report);
  const checked = lists.reduce((sum, { entries }) => sum + entries, 0).toLocaleString("en");
  const matches = hex(fingerprint(desk.report)) === hex(file.evidence);
  return (
    <aside class="private">
      <h4>The agent's private file</h4>
      <p>Recommendation: <strong>{recommendation}</strong>. {findings.length === 0
        ? comparable && `No match in ${checked} entries.`
        : `${findings.length} close ${findings.length === 1 ? "match" : "matches"} in ${checked} entries.`}</p>
      {!comparable && <p>This name cannot be compared with the lists. Ask for it in Latin letters.</p>}
      {findings.length > 0 && <ul>{findings.slice(0, SHOWN).map(describe)}</ul>}
      {findings.length > SHOWN && <p>And {findings.length - SHOWN} more.</p>}
      <p class="small">{lists.filter(({ published }) => published)
        .map(({ name, published }) => `${name} list of ${published}`).join(", ")}</p>
      <p class="small">Only the officer sees this. The ledger gets the file's fingerprint
        {" "}<code>{short(hex(file.evidence))}</code>{matches ? ", and it matches" : ""}. A public
        finding could warn the person who was checked.</p>
    </aside>
  );
}
