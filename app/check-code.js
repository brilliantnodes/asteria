// Compares the contracts you built with the code that the test network runs. It reads that
// code from the ledger itself, not from this repository.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { missingBuilds, readBuilds } from "./lib/builds.js";
import { ask, node } from "./lib/network.js";

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url)));
const { code, registry, desk, witness, recommendOnly, nameCheck } = read("./deployment.json");
const running = { fund: read("./page/example.json").fund, registry, desk, witness, recommendOnly, nameCheck };

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
// Every officer has an agent account of their own, and every passkey has its own account, so
// their code is looked up by hash.
const onLedger = (name) => ask(() => (running[name]
  ? node.getContractWasmByContractId(running[name])
  : node.getContractWasmByHash(code[name], "hex")));

const builds = readBuilds();
if (Object.keys(builds).length === 0) {
  console.error("Nothing is built yet. Run `stellar contract build --optimize` here and in accounts/ first.");
  process.exitCode = 1;
}
await Promise.all(Object.entries(builds).map(async ([name, bytes]) => {
  const [built, live] = [sha256(bytes), sha256(await onLedger(name))];
  const same = built === live;
  if (!same) process.exitCode = 1;
  console.log(`${same ? "same     " : "DIFFERENT"}  ${name.padEnd(13)}  ${built}`
    + (same ? "" : `\n${" ".repeat(26)}${live}  on the ledger`));
}));
for (const name of missingBuilds()) console.log(`not built  ${name}`);
