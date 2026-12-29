import { refusedTransfer } from "../../lib/contract.js";
import { act, idOf, Operation, refusedPayment, UNIT } from "../../lib/network.js";
import { jump } from "../jump.js";
import { hasEnded } from "./next.js";
import { isFor } from "./screens.jsx";
import { Answer, SignLine } from "./signature.jsx";

const APPROVED = 1;
const FROZEN = 3;

export function Safety({ desk, view }) {
  const { house, people, file, statement } = desk;
  const wallet = desk.applicant;
  const stranger = people.auditor ?? people.company; // any account that the officer never approved
  const frozen = file?.standing === FROZEN;
  const leak = async () => {
    await act(stranger, Operation.changeTrust({ asset: house.share }));
    if (people.investor.passkeys) {
      return { refusal: await refusedTransfer(wallet, stranger.address, idOf(house.share), UNIT) };
    }
    const { name, hash } = await refusedPayment(people.investor, {
      to: stranger.address, asset: house.share, amount: "1",
    });
    return { refusal: { why: `Stellar itself stopped this transfer: ${name}.`, hash } };
  };
  return (
    <>
      {people.investor && isFor(desk, "investor") && <div class="sign-form">
        <p>The shares are an ordinary Stellar asset, so you could try to send one to somebody
          nobody screened, without asking the fund.</p>
        <button type="button" disabled={Boolean(desk.busy) || !(statement?.shares >= 10_000_000n)}
          onClick={() => desk.run("leak", "investor", leak)}>
          {desk.busy === "leak" ? "Sending…" : "Send 1 share to a stranger"}
        </button>
        {statement?.shares >= 10_000_000n ? null : <p class="hint">You need a share first.</p>}
        <Answer desk={desk} id="leak" />
      </div>}
      <SignLine desk={desk} id="freeze" role="officer" optional={!frozen} disabled={!file || file.standing === 0}
        verb={frozen ? "Lift the freeze" : "Freeze the investor"}
        act={(person) => (frozen
          ? house.attempt(person, "unfreeze", { officer: person.address, wallet })
          : house.attempt(person, "freeze", { officer: person.address, wallet, reason: "Practice: a list changed" }))}>
        <p>{frozen
          ? "The wallet is frozen. It cannot deal, collect or send its shares."
          : "If a list changes, the officer can freeze a wallet at once."}</p>
      </SignLine>
      {file?.standing === APPROVED && !hasEnded(file) && (
        <SignLine desk={desk} id="end" role="officer" optional verb="End the approval"
          act={(person) => house.attempt(person, "end_approval", { caller: person.address, wallet })}>
          <p>A freeze stops everything. Ending an approval is milder: the investor can receive no more
            shares and put no more money in, but can still leave.</p>
        </SignLine>
      )}
      {people.officer && isFor(desk, "officer") && <div class="sign-form">
        <p>The officer can also switch the agent off. Its key stops working in the same moment.</p>
        <button type="button" disabled={Boolean(desk.busy) || desk.agentOff}
          onClick={() => desk.run("dismiss", "officer", async () => {
            const done = await house.dismissAgent();
            desk.setAgentOff(true);
            // The agent account keeps this, not the fund.
            return { ...done, did: "Switched the agent off" };
          })}>{desk.agentOff ? "The agent is switched off" : "Switch the agent off"}</button>
        <Answer desk={desk} id="dismiss" />
      </div>}
      {isFor(desk, "investor") && <Vanished terms={view.terms} statement={statement} />}
    </>
  );
}

/** What is left when nobody who runs the fund signs any more. */
const Vanished = ({ terms, statement }) => (
  <div class="sign-form">
    <h3>What if everybody disappears?</h3>
    <p>Suppose all five people lose their keys, the price feed stops and nobody trades. Your money is
      not locked in. Hand your shares in, wait {Number(terms.exit_after) / 60} minutes, and take your slice of
      everything the fund holds. The contract needs your signature and nobody else's.</p>
    <p><a href="#dealing" onClick={(event) => jump(event, "dealing")}>{statement?.shares > 0n ? "Hand shares in and try it" : "It starts under Dealing"}</a></p>
  </div>
);
