// Puts the shared parts on the test network, once: the code every fund runs, the registry
// that opens funds, and the test desk. Anyone can run this again after Stellar resets its
// test network. Build the contracts first (see the README).
//
// Nobody keeps a key to any of it. The registry has no owner, the desk is in charge of the
// test tokens, and the account that issued them is locked for good at the end.
import { readFileSync, writeFileSync } from "node:fs";
import { callAsset, LiveContract, uploadCode } from "./lib/contract.js";
import {
  act, Asset, byAddress, fundWithTestXlm, hex, idOf, NETWORK, node, Operation, personWithKey,
} from "./lib/network.js";

const REFLECTOR = "CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W";
const CIRCLE = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
const SPREAD_BPS = 10;

const wasm = (path) => readFileSync(new URL(`../${path}.wasm`, import.meta.url));
const code = {
  fund: wasm("target/wasm32v1-none/release/fund"),
  registry: wasm("target/wasm32v1-none/release/registry"),
  desk: wasm("target/wasm32v1-none/release/test_desk"),
  witness: wasm("target/wasm32v1-none/release/witness"),
  agentAccount: wasm("agent/target/wasm32v1-none/release/agent_account"),
  recommendOnly: wasm("agent/target/wasm32v1-none/release/recommend_only"),
};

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
  spread_bps: SPREAD_BPS,
});
for (const asset of [dollar, gold, euro]) await callAsset(mint, idOf(asset), "set_admin", desk.address);
await act(mint, Operation.setOptions({ masterWeight: 0 }));

const fundCode = Uint8Array.from(Buffer.from(hashes.fund, "hex"));
const registry = await LiveContract.create(builder, hashes.registry, { fund_code: fundCode });
const witness = await LiveContract.create(builder, hashes.witness);
const recommendOnly = await LiveContract.create(builder, hashes.recommendOnly);

const deployment = {
  network: NETWORK,
  ledger: (await node.getLatestLedger()).sequence,
  date: new Date().toISOString().slice(0, 10),
  feed: REFLECTOR,
  registry: registry.address,
  desk: desk.address,
  witness: witness.address,
  recommendOnly: recommendOnly.address,
  code: hashes,
  dollars: {
    TUSD: { issuer: mint.address, token: idOf(dollar) },
    USDC: { issuer: CIRCLE, token: idOf(usdc) },
  },
  assets: [
    { name: "Gold", unit: "oz", symbol: "XAU", token: idOf(gold) },
    { name: "Euro", unit: "EUR", symbol: "EUR", token: idOf(euro) },
  ],
};
writeFileSync(
  new URL("./deployment.json", import.meta.url),
  `${JSON.stringify(deployment, null, 2)}\n`,
);
console.log(`registry  ${registry.address}\ndesk      ${desk.address}\nwritten to app/deployment.json`);
