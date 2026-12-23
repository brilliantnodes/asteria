// The fund's history. Each person's steps are kept under their own address. Put in order,
// they must give the seal that the fund worked out as it went along.
import { scValToNative } from "@stellar/stellar-sdk";
import { Address, hash, hex, readRaw, xdr } from "./network.js";

const PAGE = 20;

async function stepsOf(fund, address) {
  const steps = [];
  for (let first = 1; ; first += PAGE) {
    const page = await readRaw(
      fund, "trail", new Address(address).toScVal(), xdr.ScVal.scvU32(first),
    );
    const found = page.vec ?? [];
    steps.push(...found.map((raw) => ({ raw, ...scValToNative(raw) })));
    if (found.length < PAGE) return steps;
  }
}

/**
 * Reads everything that happened in a fund. Starting from the people given, it follows
 * every wallet that their steps mention.
 */
export async function readHistory(fund, people) {
  const steps = [];
  const known = new Set();
  let next = [fund, ...people];
  while (next.length > 0) {
    next.forEach((address) => known.add(address));
    const found = (await Promise.all(next.map((address) => stepsOf(fund, address)))).flat();
    steps.push(...found);
    next = [...new Set(found.map((step) => step.wallet))]
      .filter((address) => address && !known.has(address));
  }
  return steps.sort((a, b) => a.place - b.place);
}

/** Works the seal out again from the steps. One missing or changed step gives another seal. */
export const sealOf = (steps) => hex(steps.reduce((seal, { raw }) => {
  const step = raw.toXDR();
  const both = new Uint8Array(seal.length + step.length);
  both.set(seal);
  both.set(step, seal.length);
  return hash(both);
}, new Uint8Array(32)));

export const isComplete = (steps, book) =>
  steps.length === book.steps && sealOf(steps) === hex(book.seal);
