// Puts the shared parts on the test network, once: the code every fund runs, the registry
// that opens funds, and the test desk. Anyone can run this again after Stellar resets its
// test network. Build the contracts first (see the README).
//
// Nobody keeps a key to any of it. The registry has no owner, the desk is in charge of the
// test tokens, and the account that issued them is locked for good at the end.
import { readFileSync, writeFileSync } from "node:fs";
import { missingBuilds, readBuilds } from "./lib/builds.js";
import { callAsset, LiveContract, uploadCode } from "./lib/contract.js";
import { DESK_MARGIN_BPS } from "./lib/house.js";
import {
  act, Asset, byAddress, fundWithTestXlm, hex, idOf, latestLedger, NETWORK, Operation, personWithKey,
} from "./lib/network.js";

const REFLECTOR = "CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W";
// Reflector's other feed follows crypto exchanges. It knows the euro as Circle's EURC.
const REFLECTOR_EXCHANGES = "CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63";
const CIRCLE = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";

const missing = missingBuilds();
if (missing.length > 0) throw new Error(`Build the contracts first (see the README). Missing: ${missing.join(", ")}.`);
const code = readBuilds();

const builder = personWithKey("builder");
const mint = personWithKey("mint");
await Promise.all([builder, mint].map((who) => fundWithTestXlm(who.address)));

// Each upload has its own sender, so that all of them can go at the same time.
const hashes = Object.fromEntries(await Promise.all(
  Object.entries(code).map(async ([name, bytes]) => {
    const sender = personWithKey(name);
    await fundWithTestXlm(sender.address);
    return [name, hex(await uploadCode(sender, bytes))];
  }),
));
for (const [name, hash] of Object.entries(hashes)) console.log(`code      ${name} ${hash}`);

const [dollar, gold, euro] = ["TUSD", "TGOLD", "TEURO"].map((symbol) => new Asset(symbol, mint.address));
const usdc = new Asset("USDC", CIRCLE);
for (const asset of [dollar, gold, euro]) {
  await act(mint, Operation.createStellarAssetContract({ asset }));
}
const desk = await LiveContract.create(builder, hashes.desk, {
  feed: REFLECTOR,
  dollars: [idOf(dollar), idOf(usdc)],
  assets: byAddress([[idOf(gold), "XAU"], [idOf(euro), "EUR"]]),
  margin_bps: DESK_MARGIN_BPS,
});
for (const asset of [dollar, gold, euro]) await callAsset(mint, idOf(asset), "set_admin", desk.address);
await act(mint, Operation.setOptions({ masterWeight: 0 }));

const fundCode = Uint8Array.from(Buffer.from(hashes.fund, "hex"));
const registry = await LiveContract.create(builder, hashes.registry, { fund_code: fundCode });
const witness = await LiveContract.create(builder, hashes.witness);
const recommendOnly = await LiveContract.create(builder, hashes.recommendOnly);
const nameCheck = await LiveContract.create(builder, hashes.nameCheck, {
  key: readFileSync(new URL("../proof/keys/check.key", import.meta.url)),
});

const deployment = {
  network: NETWORK,
  ledger: await latestLedger(),
  date: new Date().toISOString().slice(0, 10),
  feed: REFLECTOR,
  registry: registry.address,
  desk: desk.address,
  witness: witness.address,
  recommendOnly: recommendOnly.address,
  nameCheck: nameCheck.address,
  code: hashes,
  dollars: {
    TUSD: { issuer: mint.address, token: idOf(dollar) },
    USDC: { issuer: CIRCLE, token: idOf(usdc) },
  },
  assets: [
    { name: "Gold", unit: "oz", symbol: "XAU", code: gold.code, token: idOf(gold) },
    {
      name: "Euro", unit: "EUR", symbol: "EUR", code: euro.code, token: idOf(euro),
      others: [{ feed: REFLECTOR_EXCHANGES, symbol: "EURC" }],
    },
  ],
};
writeFileSync(
  new URL("./deployment.json", import.meta.url),
  `${JSON.stringify(deployment, null, 2)}\n`,
);
console.log(`registry  ${registry.address}\ndesk      ${desk.address}\nwritten to app/deployment.json`);
