// Makes a fund ask its price feeds, so that it notices when one has stopped moving. Somebody
// should do this every day between two NAVs. Anybody can, and it needs no key to the fund.
import { readFileSync } from "node:fs";
import { LiveContract } from "./lib/contract.js";
import { codeOf, fundWithTestXlm, personWithKey, transactionPage } from "./lib/network.js";

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url)));
const deployment = read("./deployment.json");
const address = process.argv[2] ?? read("./page/example.json").fund;
if (await codeOf(address) !== deployment.code.fund) throw new Error("This contract does not run the fund's code.");

const fund = await LiveContract.at(address, deployment.code.fund);
const { assets } = await fund.read("terms");
const caller = personWithKey("caller");
await fundWithTestXlm(caller.address);
const { value, hash } = await fund.call(caller, "listen");
const dollars = (price) => (price > 0n ? (Number(price) / 1e14).toFixed(4) : "silent");
value.forEach(({ price, answers }, i) =>
  console.log(`${assets[i].symbol}  counts as ${dollars(price)}  (feeds: ${answers.map(dollars).join(", ")})`));
console.log(transactionPage(hash));
