// What a fund's contract cannot say about itself. Anybody can open a fund with this code, and
// choose its terms and its share. So a reader has to look at both from outside.
import { scValToNative } from "@stellar/stellar-sdk";
import { ask, horizon, readRaw } from "./network.js";

const sameFeeds = (one = [], other = []) => JSON.stringify(one) === JSON.stringify(other);
const known = ({ token }, deployment) => deployment.assets.find((asset) => asset.token === token);

/**
 * The fund's assets with their names, by themselves and inside a sentence. One that this
 * project does not know keeps its symbol.
 */
export const assetsOf = (terms, deployment) => terms.assets.map((asset) => {
  const ours = known(asset, deployment);
  return ours
    ? { ...ours, inText: ours.name.toLowerCase() }
    : { ...asset, name: asset.symbol, unit: asset.symbol, inText: asset.symbol };
});

/** What in a fund's terms is not one of this project's own contracts, in words. */
export function doubtsAbout(terms, deployment) {
  const dollars = Object.values(deployment.dollars).map(({ token }) => token);
  const strange = terms.assets.filter((asset) => {
    const ours = known(asset, deployment);
    return !ours || ours.symbol !== asset.symbol || !sameFeeds(ours.others, asset.others);
  });
  return [
    !dollars.includes(terms.currency) && "It does not take the test dollar or Circle's test USDC, but another token.",
    terms.feed !== deployment.feed && "Its prices are not checked against Reflector, but against another contract.",
    terms.desk !== deployment.desk && "It buys and sells at a desk that this page does not know.",
    !terms.name_check && "It asks for no proof that an investor's name is on no list.",
    terms.name_check && terms.name_check !== deployment.nameCheck && "A contract that this page does not know checks its proofs about names.",
    ...strange.map(({ symbol }) => `The token it calls ${symbol}, or a price feed for it, is not the one this page knows.`),
  ].filter(Boolean);
}

const whole = (text) => BigInt(text.replace(".", "")); // Horizon always writes seven decimals
const LOOKS = 5;

/**
 * How many shares Stellar counts, whoever holds them, and whether the issuer's own key is
 * switched off for good. Shares made by hand before the fund opened are not in its books.
 */
export async function sharesOnLedger(share, inBooks) {
  const [code, issuer] = scValToNative(await readRaw(share, "name")).split(":");
  for (let look = 1; ; look++) {
    const [{ records: [asset] }, account] = await Promise.all([
      ask(() => horizon.assets().forCode(code).forIssuer(issuer).call()),
      ask(() => horizon.loadAccount(issuer)),
    ]);
    const parts = asset ? [
      ...Object.values(asset.balances),
      asset.claimable_balances_amount, asset.liquidity_pools_amount, asset.contracts_amount,
    ] : [];
    const issued = parts.reduce((sum, part) => sum + whole(part), 0n);
    // This server can be some seconds behind the ledger, so a difference is looked at again.
    if (issued === inBooks || look === LOOKS) {
      return { issued, locked: account.signers.every(({ weight }) => weight === 0) };
    }
    await new Promise((done) => setTimeout(done, 3000));
  }
}
