// Asks the workers for seals and proofs. Each list has a worker of its own, so that all the
// proofs are made at the same time.
const workers = new Map();
const waiting = new Map();
let asked = 0;

function workerFor(place) {
  if (!workers.has(place)) {
    const worker = new Worker(new URL("./prover.worker.js", import.meta.url), { type: "module" });
    worker.addEventListener("message", ({ data: { id, answer, error } }) => {
      const { resolve, reject } = waiting.get(id);
      waiting.delete(id);
      if (error) reject(new Error(error));
      else resolve(answer);
    });
    workers.set(place, worker);
  }
  return workers.get(place);
}

const askWorker = (place, task, ...args) => new Promise((resolve, reject) => {
  asked += 1;
  waiting.set(asked, { resolve, reject });
  workerFor(place).postMessage({ id: asked, task, args });
});

/** What the ledger gets instead of the name. */
export const sealName = (person) => askWorker(0, "seal", person);

/** Proofs for the first `count` lists. Null stands for a list that the name is on. */
export const proveName = (person, count) => Promise.all(
  Array.from({ length: count }, (_, place) => askWorker(place, "prove", person, place)),
);
