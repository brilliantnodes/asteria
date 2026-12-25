// Checks an auditor's file. First without the network, from what is in the file. Then against the
// ledger, unless it is told to stay offline.
import { readFileSync } from "node:fs";
import { checksOf, readAuditFile, textOf } from "./lib/audit.js";
import { LiveContract } from "./lib/contract.js";
import { sealOf } from "./lib/history.js";
import { codeOf, hex } from "./lib/network.js";
import { readFund } from "./lib/snapshot.js";
import { readLedger } from "./lib/statements.js";

const [path, ...options] = process.argv.slice(2);
if (!path) {
  console.log("Which file? For example: npm run check-file -- fund.json");
  process.exit(1);
}
const say = (good, text) => {
  if (!good) process.exitCode = 1;
  console.log(`  ${good ? "ok " : "NO "}  ${text}`);
};
const file = readAuditFile(readFileSync(path, "utf8"));
console.log(`${file.name}, ${file.fund}\nThe file alone:`);
checksOf(file).forEach(([good, text]) => say(good, text));

if (!options.includes("--offline")) {
  console.log("Against the ledger:");
  const { code } = JSON.parse(readFileSync(new URL("./deployment.json", import.meta.url)));
  const known = file.code === code.fund && await codeOf(file.fund) === code.fund;
  say(known, "the fund runs the code of app/deployment.json");
  if (known) {
    const fund = await LiveContract.at(file.fund, code.fund);
    const now = await readLedger(fund, await readFund(fund));
    const { length } = file.steps;
    say(sealOf(now.steps.slice(0, length)) === hex(file.book.seal), `the first ${length} steps there are the ${length} steps in the file`);
    say(textOf(now.navs.slice(0, file.navs.length)) === textOf(file.navs), "every price is the one in the file");
    if (now.steps.length === length) {
      const all = ({ book, terms, payments, notes, balances }) => textOf({ book, terms, payments, notes, balances });
      say(all(now) === all(file), "every order, payment and balance is the one in the file");
    } else {
      console.log(`  The fund has gone on for ${now.steps.length - length} steps since. Its later orders and payments are not in the file.`);
    }
  }
}
