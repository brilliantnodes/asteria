// What a fund's contract cannot say about itself. Anybody can open a fund with this code, and
// choose its terms and its share. So a reader has to look at both from outside.
import { scValToNative } from "@stellar/stellar-sdk";
import { readHistory } from "./history.js";
import { ask, Asset, horizon, isContract, latestLedger, readRaw } from "./network.js";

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

/** The short name of the money a fund takes. */
export const currencyOf = ({ currency }, deployment) =>
  Object.entries(deployment.dollars).find(([, { token }]) => token === currency)?.[0] ?? "dollars";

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
const LOOKS = 8;
const APPROVED = 1; // the contract's number for a wallet that the officer approved

/**
 * The fund's share as Stellar keeps it: how many there are, who may hold them, and whether the
 * lock on them has a hole. A fund checks its share when it opens, but its issuer can have made
 * shares or let wallets in before that, and none of it is in the fund's books.
 */
export async function lookAtShare(fund, share) {
  const asset = await shareOf(share);
  for (let look = 1; ; look++) {
    const found = await lookOnce(fund, asset);
    // The books can change while this looks, so a flaw only counts if it stays.
    const sound = found && found.issued === found.inBooks && flawsOf(found).length === 0;
    if (sound || look === LOOKS) return found;
    await new Promise((done) => setTimeout(done, 3000));
  }
}

/** The share as Stellar names it, from the address of its contract. */
export const shareOf = async (share) => new Asset(...scValToNative(await readRaw(share, "name")).split(":"));

/** One look, or null if Stellar's other server does not know the latest ledger yet. */
async function lookOnce(fund, asset) {
  const { book } = await fund.read("factsheet");
  const now = await latestLedger();
  const { history_latest_ledger: known } = await ask(() => horizon.root());
  if (known < now) return null;
  const [{ records: [record] }, account, holders] = await Promise.all([
    ask(() => horizon.assets().forCode(asset.code).forIssuer(asset.issuer).call()),
    ask(() => horizon.loadAccount(asset.issuer)),
    holdersOf(asset),
  ]);
  const standings = await Promise.all(holders.map(async (holder) =>
    ({ ...holder, approved: (await fund.read("wallet", { wallet: holder.address }))?.standing === APPROVED })));
  return {
    inBooks: book.shares,
    issued: record ? issuedIn(record) : 0n,
    locked: account.signers.every(({ weight }) => weight === 0),
    closed: [account.flags, record?.flags ?? account.flags].every((flags) => flags.auth_required && flags.auth_revocable),
    strangers: standings.filter(({ open, approved }) => open && !approved).length,
    offering: standings.filter(({ open, offers }) => offers && !open).length,
    contracts: Math.max(0, (record?.num_contracts ?? 0) - await contractsKnown(fund)),
  };
}

const issuedIn = (record) => [
  ...Object.values(record.balances),
  record.claimable_balances_amount, record.liquidity_pools_amount, record.contracts_amount,
].reduce((sum, part) => sum + whole(part), 0n);

/** Every account that accepts the share: whether it may hold it now, and whether it has open offers. */
export async function holdersOf(asset) {
  const holders = [];
  let page = await ask(() => horizon.accounts().forAsset(asset).limit(200).call());
  while (page.records.length > 0) {
    for (const { account_id: address, balances } of page.records) {
      const line = balances.find(({ asset_code: code, asset_issuer: issuer }) => code === asset.code && issuer === asset.issuer);
      const offers = whole(line.selling_liabilities) + whole(line.buying_liabilities) > 0n;
      holders.push({ address, open: line.is_authorized, offers });
    }
    const before = page;
    page = await ask(() => before.next());
  }
  return holders;
}

/** How many contracts may have a balance of the share: the fund, and the accounts that are contracts. */
async function contractsKnown(fund) {
  const { roles } = await fund.read("factsheet");
  const steps = await readHistory(fund.address, Object.values(roles));
  const approved = steps.filter(({ what, wallet }) => what === "wallet_approved" && isContract(wallet));
  return 1 + new Set(approved.map(({ wallet }) => wallet)).size;
}

const some = (count, one, many) => (count === 1 ? `One ${one}` : `${count} ${many}`);

/** What is wrong with a share, in words. */
export const flawsOf = ({ inBooks, issued, locked, closed, strangers, contracts }) => [
  issued > inBooks && "Stellar counts more shares than the fund made. Somebody made the others by hand before it opened, and could hand them in.",
  !locked && "The key that issued the share still works, so somebody could make shares by hand.",
  !closed && "The share is not set to need an approval, so wallets that the officer never approved can hold it.",
  strangers > 0 && `${some(strangers, "wallet", "wallets")} that the officer did not approve can hold the share.`,
  contracts > 0 && `${some(contracts, "contract", "contracts")} that the officer did not approve can hold the share.`,
].filter(Boolean);

/** What a reader should know about a sound share as well. */
export const offersLeft = ({ offering }) => (offering > 0
  ? `${some(offering, "locked wallet", "locked wallets")} still ${offering === 1 ? "has" : "have"} an open offer on Stellar's exchange, and it can be filled.`
  : null);
