// Makes the proofs next to the page, not in it, so that the page stays quick meanwhile. The
// name is worked on here, on the visitor's own computer, and goes nowhere.
import provingKey from "../proof/prove.key?url";
import program from "../proof/name_proof.wasm?url";
import { loadList } from "../lib/lists.js";
import { startProver } from "../lib/name-proof.js";

const file = async (url) => {
  const answer = await fetch(url);
  if (!answer.ok) throw new Error("The program that makes the proofs could not be loaded.");
  return new Uint8Array(await answer.arrayBuffer());
};
let prover;
const ready = () => {
  prover ??= Promise.all([program, provingKey].map(file))
    .then(([wasm, key]) => startProver({ program: wasm, provingKey: key }));
  prover.catch(() => { prover = undefined; });
  return prover;
};

const tasks = {
  seal: async (person) => (await ready()).seal(person),
  prove: async (person, place) => (await ready()).prove(person, await loadList(place)),
};

addEventListener("message", async ({ data: { id, task, args } }) => {
  try {
    postMessage({ id, answer: await tasks[task](...args) });
  } catch (error) {
    postMessage({ id, error: error.message });
  }
});
