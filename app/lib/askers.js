// Finds the wallets that asked to be screened and have no answer yet. The fund keeps their step
// under their own address, and nobody else's step mentions them. So its history looks as if
// something were missing until they are found from outside: anybody may ask, and stop there.
import { nativeToScVal, scValToNative } from "@stellar/stellar-sdk";
import { isComplete, readHistory } from "./history.js";
import { holdersOf, shareOf } from "./inspect.js";
import { ask, node } from "./network.js";

const known = new Map(); // by fund: the wallets found so far, and when they were looked for
const LOOK_AGAIN = 30_000; // the nodes can be a few seconds behind, and a look is a dozen questions

/** The fund's whole history, with the steps of wallets that wait for their first answer. */
export async function readEverything(fund, { book, terms, people }) {
  const before = known.get(fund.address) ?? { wallets: [], at: 0 };
  let steps = await readHistory(fund.address, [...people, ...before.wallets]);
  // More steps than the books say means only that the fund went on in the meantime.
  const missing = () => steps.length <= book.steps && !isComplete(steps, book);
  if (!missing() || Date.now() - before.at < LOOK_AGAIN) return steps;
  let { wallets } = before;
  for (const find of [acceptingTheShare, askingLately]) {
    const found = await find(fund, terms).catch(() => []);
    wallets = [...new Set([...wallets, ...found])];
    steps = await readHistory(fund.address, [...people, ...wallets]);
    if (!missing()) break;
  }
  known.set(fund.address, { wallets, at: Date.now() });
  return steps;
}

/** Asking opens a wallet to the share, so an ordinary account shows up among those that accept it. */
const acceptingTheShare = async (fund, { share }) => (await holdersOf(await shareOf(share))).map(({ address }) => address);

const PAGE = 10_000; // ledgers that a node looks through at a time

/** An account that is a contract does not. But the fund announces each step, and nodes remember that for a week. */
async function askingLately(fund) {
  const topics = [["recorded", "screening_asked"].map((word) => nativeToScVal(word, { type: "symbol" }).toXDR("base64")).concat("*")];
  const { oldestLedger, latestLedger } = await ask(() => node.getHealth());
  const starts = [];
  for (let start = oldestLedger + 100; start <= latestLedger; start += PAGE) starts.push(start);
  const pages = await Promise.all(starts.map((startLedger) => ask(() => node.getEvents({
    startLedger, endLedger: Math.min(startLedger + PAGE, latestLedger), limit: 1000,
    filters: [{ type: "contract", contractIds: [fund.address], topics }],
  }))));
  return pages.flatMap(({ events }) => events.map(({ topic }) => scValToNative(topic[2])));
}
