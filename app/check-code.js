// Compares the contracts you built with the code that runs on the test network. A contract's
// code is known there by its SHA-256, so equal hashes mean equal code.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { readBuilds } from "./lib/builds.js";

const { code } = JSON.parse(readFileSync(new URL("./deployment.json", import.meta.url)));
for (const [name, bytes] of Object.entries(readBuilds())) {
  const hash = createHash("sha256").update(bytes).digest("hex");
  const same = hash === code[name];
  console.log(`${same ? "same     " : "DIFFERENT"}  ${name.padEnd(13)}  ${hash}`);
  if (!same) process.exitCode = 1;
}
