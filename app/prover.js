// The program that makes the proofs, read from this folder. The web page fetches the same files.
import { readFileSync } from "node:fs";
import { startProver } from "./lib/name-proof.js";

const read = (file) => readFileSync(new URL(`./proof/${file}`, import.meta.url));

export const localProver = () =>
  startProver({ program: read("name_proof.wasm"), provingKey: read("prove.key") });
