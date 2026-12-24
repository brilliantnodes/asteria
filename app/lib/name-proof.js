// Sealed names. The ledger gets a seal instead of a name, and a proof that the name is not on
// a sanctions list. The proofs are made here, on the investor's own computer, by the program
// in proof/. Nothing in this file sends anything anywhere.
import { Address, hash } from "@stellar/stellar-sdk";
import { wordsOf } from "./screening.js";

const KEY = 31; // bytes of a name, a secret number or a wallet
const NUMBER = 32;
const PROOF = 384;
const MOST_BRANCHES = 256;

const short = (bytes) => hash(bytes).subarray(0, KEY);

/** The number that stands for a name. Order of words, capitals and accents do not matter. */
export const nameKey = (name) => short(Buffer.from(wordsOf(name).join(" "), "utf8"));
const walletKey = (wallet) => short(Address.fromString(wallet).toScVal().toXDR());

export const newSecret = () => Buffer.from(crypto.getRandomValues(new Uint8Array(KEY))).toString("hex");

const nameKeys = new WeakMap();
/** Every name and other spelling on a list, as numbers in a row. */
function keysOf(list) {
  if (!nameKeys.has(list)) {
    const names = list.entries.flatMap((entry) => [entry.name, ...(entry.aliases ?? [])]);
    nameKeys.set(list, Buffer.concat(names.map(nameKey)));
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
      return { result, answer: Buffer.from(new Uint8Array(prover.memory.buffer, answer, answerBytes)) };
    } finally {
      for (const [place, length] of taken) prover.give_back(place, length);
    }
  }
  const personOf = ({ name, secret, wallet }) =>
    Buffer.concat([nameKey(name), Buffer.from(secret, "hex"), walletKey(wallet)]);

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
        root: answer.toString("hex", 0, NUMBER),
        tops: answer.toString("hex", NUMBER, result * NUMBER),
      };
    },

    /** A proof that the person is not on the list, or null if the name is on it. */
    prove(person, list) {
      const names = keysOf(list);
      const tops = Buffer.from(list.tree.tops, "hex");
      const seed = crypto.getRandomValues(new Uint8Array(32));
      const { result, answer } = run([provingKey, names, tops, personOf(person), seed], PROOF,
        (key_, names_, tops_, person_, seed_, answer_) => prover.prove_not_listed(key_, provingKey.length,
          names_, names.length / KEY, tops_, tops.length / NUMBER, person_, seed_, answer_));
      return result ? answer : null;
    },
  };
}
