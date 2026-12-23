import { act, Operation, refusedPayment } from "../../lib/network.js";
import { Answer, SignLine } from "./signature.jsx";

const FROZEN = 3;

export function Safety({ desk, view }) {
  const { house, people, file, statement } = desk;
  const wallet = people.investor?.address;
  const frozen = file?.standing === FROZEN;
  const leak = async () => {
    await act(people.auditor, Operation.changeTrust({ asset: house.share }));
    const { name, hash } = await refusedPayment(people.investor, {
      to: people.auditor.address, asset: house.share, amount: "1",
    });
    return { refusal: { why: `Stellar itself stopped this payment: ${name}.`, hash } };
  };
  return (
    <>
      <div class="sign-form">
        <p>The shares are an ordinary Stellar asset, so you could try to send one to somebody
          nobody screened, without asking the fund.</p>
        <button type="button" disabled={Boolean(desk.busy) || !(statement?.shares >= 10_000_000n)}
          onClick={() => desk.run("leak", "investor", leak)}>
          {desk.busy === "leak" ? "Sending…" : "Send 1 share to a stranger"}
        </button>
        {statement?.shares >= 10_000_000n ? null : <p class="hint">You need a share first.</p>}
        <Answer desk={desk} id="leak" />
      </div>
      <SignLine desk={desk} id="freeze" role="officer" disabled={!file || file.standing === 0}
        verb={frozen ? "Lift the freeze" : "Freeze the investor"}
        act={(person) => (frozen
          ? house.attempt(person, "unfreeze", { officer: person.address, wallet })
          : house.attempt(person, "freeze", { officer: person.address, wallet, reason: "Practice: a list changed" }))}>
        <p>{frozen
          ? "The wallet is frozen. It cannot deal, collect or send its shares."
          : "If a list changes, the officer can freeze a wallet at once."}</p>
      </SignLine>
      <div class="sign-form">
        <p>The officer can also switch the agent off. Its key stops working in the same moment.</p>
        <button type="button" disabled={Boolean(desk.busy) || desk.agentOff}
          onClick={() => desk.run("dismiss", "officer", async () => {
            const done = await house.dismissAgent();
            desk.setAgentOff(true);
            // The agent account keeps this, not the fund.
            return { ...done, did: "Switched the agent off" };
          })}>{desk.agentOff ? "The agent is switched off" : "Switch the agent off"}</button>
        <Answer desk={desk} id="dismiss" />
      </div>
    </>
  );
}
