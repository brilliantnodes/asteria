// Signature lines, the heart of the page. Everything that needs a person has a line, and
// it belongs to one person. Somebody else who tries it gets a real refusal.
import { useState } from "preact/hooks";
import { transactionPage } from "../../lib/network.js";
import { SEATS } from "../../lib/house.js";
import { inSentence, roleName, short } from "../format.js";
import { Elsewhere, EVERYBODY, isFor } from "./screens.jsx";

/** A signature drawn from an address: the same person always signs the same way. */
export function Scribble({ address }) {
  const heights = [...address.slice(2, 13)].map((c) => (c.charCodeAt(0) * 7) % 24);
  const path = heights.reduce(
    (drawn, height, i) => `${drawn} S${i * 12 + 4} ${30 - height} ${i * 12 + 12} ${8 + height * 0.8}`,
    "M2 20",
  );
  return (
    <svg class="scribble" viewBox="0 0 150 34" aria-hidden="true">
      <path d={path} pathLength="1" />
    </svg>
  );
}

export const OnLedger = ({ hash, children = "on the ledger" }) => hash && (
  <a class="ledger-link" href={transactionPage(hash)} target="_blank" rel="noreferrer">{children}</a>
);

/** What the fund answered to a signature it did not accept. */
export const Stamp = ({ refusal }) => (
  <div class="stamp" role="status">
    <strong>Refused</strong>
    <p>
      {refusal.why}{" "}
      {refusal.code ? <span class="code">{refusal.reason} #{refusal.code}</span> : null}{" "}
      <OnLedger hash={refusal.hash}>See the refusal on the ledger</OnLedger>
    </p>
  </div>
);

/** A line that is already signed. */
export const Signed = ({ role, address, note }) => (
  <div class="sign-line signed">
    <span class="sign-role">{roleName(role)}</span>
    <span class="ink"><Scribble address={address} /></span>
    <span class="sign-note">{note ?? short(address)}</span>
  </div>
);

const investorName = ({ wallet, passkeys }) => {
  if (wallet) return "You, with your wallet";
  return passkeys ? "You, with your passkey" : roleName("investor");
};

/** Who signs here, for a visitor who may be playing every person in the fund. */
const playing = (role, person, house) =>
  (person.wallet || person.passkeys ? investorName(person) : house.shared ? "You" : `You play the ${roleName(role).toLowerCase()}`);

/**
 * A line waiting for a signature. `act` gets the person who signs and makes the call. It is the
 * place of one person, and only their screen has it. On the screen with everybody, others who work
 * for the fund can be put there on purpose, to see them refused. An investor never can: only `role`
 * "investor" is theirs. If the right person signs on another device, this one shows no form. An
 * `optional` line is not on the way to the next step.
 */
export function SignLine({ desk, role, verb, act, id, disabled, optional, children }) {
  const { house, people, busy, run } = desk;
  const others = SEATS.filter((name) => people[name] && name !== role && !(role === "investor" && name === "agent"));
  const here = Boolean(people[role]);
  const [wanted, setWanted] = useState(false);
  // Only the screen with everybody lets others try, so what was chosen there does not follow to a person's own screen.
  const trying = wanted && desk.screen === EVERYBODY;
  const [chosen, setChosen] = useState(others[0]);
  const working = busy === id;
  const title = roleName(role).toLowerCase();
  const seats = here ? [role, ...others] : others;
  const seat = trying ? (seats.includes(chosen) ? chosen : seats[0]) : role;
  const signer = people[seat];
  const wrong = seat !== role;
  if (!isFor(desk, role)) return optional ? null : <Elsewhere desk={desk} role={role} what={inSentence(verb)} />;
  const submit = (event) => {
    event.preventDefault();
    run(id, seat, () => act(signer));
  };
  const change = desk.screen === EVERYBODY && others.length > 0 && (
    <button type="button" class="as-link small" disabled={Boolean(busy)} onClick={() => setWanted(!trying)}>
      {trying ? `Back to the ${title}` : "Try as somebody else"}</button>
  );
  if (!here && !trying) {
    return (
      <div class="sign-form" id={`${id}-seat`} data-seat="">
        <p class="elsewhere">Waiting for the {title}, who signs on another device. {change}</p>
        <Answer desk={desk} id={id} />
      </div>
    );
  }
  return (
    <form class="sign-form" onSubmit={submit}>
      {children}
      <div class="sign-line">
        <label class="sign-role" for={trying ? `${id}-seat` : undefined}>{roleName(role)}</label>
        <span class="ink empty">{working ? <span class="writing">Waiting for the ledger…</span> : null}</span>
        <span class="sign-as">
          {trying ? (
            <select id={`${id}-seat`} value={seat} onChange={(e) => setChosen(e.currentTarget.value)}
              title="Who signs" aria-label={`Who signs as ${roleName(role)}`}>
              {seats.map((name) => <option key={name} value={name}>{name === "investor" ? investorName(people.investor) : roleName(name)}</option>)}
            </select>
          ) : <span class="seat-now" id={`${id}-seat`} data-seat={role}>{playing(role, signer, house)}</span>}
          <button type="submit" disabled={disabled || Boolean(busy)}
            class={wrong ? "wrong-seat" : optional ? "quiet" : ""}>{verb}</button>
        </span>
      </div>
      {wrong && !working && <p class="hint">The {roleName(seat).toLowerCase()} should not be able to do this. Try it.</p>}
      {change && <p class="try-other">{change}</p>}
      <Answer desk={desk} id={id} />
    </form>
  );
}

/** What came of the last try on this line. */
export function Answer({ desk, id }) {
  const answer = desk.answers[id];
  if (!answer) return null;
  if (answer.refusal) return <Stamp refusal={answer.refusal} />;
  if (answer.error) return <p class="problem" role="alert">{answer.error}</p>;
  return <p class="done" role="status">{answer.text ?? "Signed."} <OnLedger hash={answer.hash} /></p>;
}
