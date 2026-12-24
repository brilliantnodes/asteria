// Compares the lists that an agent posted in a fund with the lists in this repository. The
// agent could post a false list. Then its fingerprint or its tree would differ, and this shows it.
import { readFileSync } from "node:fs";
import { LiveContract } from "./lib/contract.js";
import { loadLists, textOf } from "./lib/lists.js";
import { fingerprint, hex } from "./lib/network.js";
import { localProver } from "./prover.js";

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url)));
const address = process.argv[2] ?? read("./page/example.json").fund;
const fund = await LiveContract.at(address, read("./deployment.json").code.fund);
const prover = await localProver();
const known = Object.fromEntries((await loadLists()).map((list) => [list.name, list]));

console.log(`Lists in the fund ${address}`);
const { book } = await fund.read("factsheet");
for (let number = 1; number <= book.lists; number++) {
  const posted = await fund.read("list", { number });
  const list = known[posted.name];
  // The tree is worked out from the names, not read from the file.
  const same = list && hex(posted.fingerprint) === hex(fingerprint(textOf(list)))
    && hex(posted.root) === prover.plant(list).root;
  if (!same) process.exitCode = 1;
  console.log(`${same ? "same     " : "DIFFERENT"}  ${number}  ${posted.name}, ${posted.entries} entries`
    + (list?.published ? `, ours is of ${list.published}` : ""));
}
if (book.lists === 0) console.log("none yet");
