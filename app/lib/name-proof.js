// Sealed names. The ledger gets a seal instead of a name, and a proof that the name is not on
// a sanctions list. The proofs are made here, on the investor's own computer, by the program
// in proof/. Nothing in this file sends anything anywhere.
import { Address, fingerprint, hash, hex, joined, unhex } from "./network.js";
import { wordsOf } from "./screening.js";

const KEY = 31; // bytes of a name, a secret number or a wallet
const NUMBER = 32;
const PROOF = 384;
const MOST_BRANCHES = 256;


/** The number that stands for a name. Order of words, capitals and accents do not matter. */
export function nameKey(name) {
  const words = wordsOf(name);
  // Otherwise "???" would be on no list, and a proof would say so.
  if (words.length === 0) throw new Error("A name needs at least one letter.");
  return fingerprint(words.join(" ")).slice(0, KEY);
}
const walletKey = (wallet) => hash(new Address(wallet).toScVal().toXDR()).slice(0, KEY);

export const newSecret = () => hex(crypto.getRandomValues(new Uint8Array(KEY)));

const nameKeys = new WeakMap();
/** Every name and other spelling on a list, as numbers in a row. */
function keysOf(list) {
  if (!nameKeys.has(list)) {
    const names = list.entries.flatMap((entry) => [entry.name, ...(entry.aliases ?? [])]);
    nameKeys.set(list, joined(...names.map(nameKey)));
  }
  return nameKeys.get(list);
}

/** Starts the program. `program` and `provingKey` are the bytes of the files in app/proof/. */
export async function startProver({ program, provingKey }) {
  const { instance: { exports: prover } } = await WebAssembly.instantiate(program);

  /** Copies bytes into the program's memory, runs it, and gives the memory back. */
  function run(inputs, answerBytes, call) {
    const taken = [];
    const room = (length) => {
      const place = prover.room(length);
      taken.push([place, length]);
      return place;
    };
    try {
      const places = inputs.map((bytes) => {
        const place = room(bytes.length);
        new Uint8Array(prover.memory.buffer).set(bytes, place);
        return place;
      });
      const answer = room(answerBytes);
      const result = call(...places, answer);
      return { result, answer: new Uint8Array(prover.memory.buffer).slice(answer, answer + answerBytes) };
    } finally {
      for (const [place, length] of taken) prover.give_back(place, length);
    }
  }
  const personOf = ({ name, secret, wallet }) =>
    joined(nameKey(name), unhex(secret), walletKey(wallet));

  return {
    /** What the ledger holds instead of the name. */
    seal: (person) => run([personOf(person)], NUMBER, prover.seal_name).answer,

    /**
     * Works out the tree of a list: its root, and the tops of its branches, which make every
     * later proof faster. About ten seconds for the longest list.
     */
    plant(list) {
      const names = keysOf(list);
      const most = MOST_BRANCHES + 1;
      const { result, answer } = run([names], most * NUMBER,
        (names_, answer_) => prover.plant(names_, names.length / KEY, answer_, most));
      if (!result) throw new Error(`The list ${list.name} has too many names`);
      return {
        root: hex(answer.slice(0, NUMBER)),
        tops: hex(answer.slice(NUMBER, result * NUMBER)),
      };
    },

    /** A proof that the person is not on the list, or null if the name is on it. */
    prove(person, list) {
      const names = keysOf(list);
      const tops = unhex(list.tree.tops);
      const seed = crypto.getRandomValues(new Uint8Array(32));
      const { result, answer } = run([provingKey, names, tops, personOf(person), seed], PROOF,
        (key_, names_, tops_, person_, seed_, answer_) => prover.prove_not_listed(key_, provingKey.length,
          names_, names.length / KEY, tops_, tops.length / NUMBER, person_, seed_, answer_));
      return result ? answer : null;
    },
  };
}
