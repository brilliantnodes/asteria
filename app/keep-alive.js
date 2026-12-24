// Ledger entries on Stellar run out unless somebody pays for more time. This pays, with free
// test money, for the shared contracts and their code to stay for almost half a year.
import { readFileSync } from "node:fs";
import { codeEntry, contractEntry, fundWithTestXlm, keepOnLedger, personWithKey, transactionPage } from "./lib/network.js";

const LEDGERS = 3_000_000; // of about five seconds; the network allows little more
const { registry, desk, witness, recommendOnly, nameCheck, code, dollars, assets } =
  JSON.parse(readFileSync(new URL("./deployment.json", import.meta.url)));

const contracts = [registry, desk, witness, recommendOnly, nameCheck, dollars.TUSD.token, ...assets.map(({ token }) => token)];
const payer = personWithKey("payer");
await fundWithTestXlm(payer.address);
const { hash } = await keepOnLedger(payer, contracts.map(contractEntry), LEDGERS);
console.log(`${contracts.length} contracts stay  ${transactionPage(hash)}`);
for (const [name, codeHash] of Object.entries(code)) {
  const kept = await keepOnLedger(payer, [codeEntry(codeHash)], LEDGERS);
  console.log(`code of ${name} stays  ${transactionPage(kept.hash)}`);
}
