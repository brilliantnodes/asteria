// Compares the contracts you built with the code that the test network runs. It reads that
// code from the ledger itself, not from this repository.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { scValToNative } from "@stellar/stellar-sdk";
import { missingBuilds, readBuilds } from "./lib/builds.js";
import { ask, hex, node } from "./lib/network.js";

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url)));
const { code, registry, desk, witness, recommendOnly, nameCheck } = read("./deployment.json");
const examples = { fund: read("./page/example.json").fund, registry, desk, witness, recommendOnly, nameCheck };

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
// Every officer has an agent account of their own, and every passkey has its own account, so
// their code is looked up by hash.
const onLedger = (name) => ask(() => (examples[name]
  ? node.getContractWasmByContractId(examples[name])
  : node.getContractWasmByHash(code[name], "hex")));

const builds = readBuilds();
if (Object.keys(builds).length === 0) {
  console.error("Nothing is built yet. Run `stellar contract build --optimize` here and in accounts/ first.");
  process.exitCode = 1;
}
await Promise.all(Object.entries(builds).map(async ([name, bytes]) => {
  const [built, running] = [sha256(bytes), sha256(await onLedger(name))];
  const same = built === running;
  if (!same) process.exitCode = 1;
  console.log(`${same ? "same     " : "DIFFERENT"}  ${name.padEnd(13)}  ${built}`
    + (same ? "" : `\n${" ".repeat(26)}${running}  on the ledger`));
}));
for (const name of missingBuilds()) console.log(`not built  ${name}`);

// The code of the name check is not enough. With another key in it, it would believe other proofs.
const { storage: [{ val: stored }] } = await ask(() => node.getContractInstance(nameCheck));
const points = scValToNative(stored);
const live = ["alpha", "beta", "gamma", "delta", "start", "seal", "root", "wallet"]
  .map((point) => hex(points[point])).join("");
const sameKey = live === hex(readFileSync(new URL("../proof/keys/check.key", import.meta.url)));
if (!sameKey) process.exitCode = 1;
console.log(`${sameKey ? "same     " : "DIFFERENT"}  the key that checks the proofs, proof/keys/check.key`);
