// The secret sanctions check. An investor asks with one signature, and their browser does the rest:
// it makes the proof while the agent works, and sends it once the lists are on the ledger.
import { useEffect, useState } from "preact/hooks";
import { loadLists } from "../lib/lists.js";
import { hex } from "../lib/network.js";
import { isComparable } from "../lib/screening.js";
import { isProved } from "./parts/next.js";
import { proveName } from "./prover.js";

const made = new Map(); // from the seal of a name to its proofs

/** Proofs about every list, or the title of the list that the name is on. */
function check(person) {
  if (!made.has(person.seal)) {
    const work = loadLists().then(async (known) => {
      const proofs = await proveName(person, known.length);
      const listed = proofs.indexOf(null);
      return listed < 0 ? { proofs } : { listed: known[listed].name };
    });
    made.set(person.seal, work);
    work.catch(() => made.delete(person.seal));
  }
  return made.get(person.seal);
}

/** Works for as long as the investor's own device shows the fund. Returns how to try once more. */
export function useProof({ house, people, file, lists, name: person, view, busy, run, setName }) {
  const [tried, setTried] = useState(null);
  const ours = Boolean(view && people.investor && person && file?.asked_at > 0n && person.seal === hex(file.asked_name));
  const due = ours && isComparable(person.name) && !person.listed && !isProved(file, view.terms, lists);
  const ready = due && lists.length >= view.terms.required_lists.length;
  const turn = ready && `${person.seal}:${lists.join()}`;

  useEffect(() => {
    if (!due) return;
    check(person).then(({ listed }) => { if (listed) setName({ ...person, listed }); }, () => {});
  }, [due, person?.seal]);

  useEffect(() => {
    if (!turn || busy || tried === turn) return;
    setTried(turn);
    run("prove", "investor", async () => {
      const { proofs, listed } = await check(person);
      if (listed) return { text: `${person.name} is on the ${listed} list, so there is no proof to send.` };
      // The company sends it, so that an investor's own wallet does not ask them again.
      return house.sendProofs(people.investor, new Map(proofs.map((proof, i) => [lists[i], proof])), people.company);
    }, { alongside: true });
  }, [turn, busy, tried]);

  return { proof: { due, ready, again: () => setTried(null) } };
}
