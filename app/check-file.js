// Checks an auditor's file. First without the network, from what is in the file. Then against the
// ledger, unless it is told to stay offline.
import { readFileSync } from "node:fs";
import { checksOf, comparedWith, readAuditFile } from "./lib/audit.js";
import { LiveContract } from "./lib/contract.js";
import { codeOf } from "./lib/network.js";
import { readLedger } from "./lib/statements.js";

const options = process.argv.slice(2);
const path = options.find((option) => !option.startsWith("--"));

/** A file can hold anything, even signs that would move the cursor and write over an answer. */
const plain = (text) => String(text).replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, " ");
const say = ([good, text]) => {
  if (good === false) process.exitCode = 1;
  console.log(good === undefined ? `       ${text}` : `  ${good ? "ok " : "NO "}  ${text}`);
};

async function check() {
  const file = readAuditFile(readFileSync(path, "utf8"));
  console.log(`${plain(file.name)}, ${plain(file.fund)}\nThe file alone:`);
  checksOf(file).forEach(say);
  if (options.includes("--offline")) {
    say([undefined, "Only the ledger can show that a file is genuine. Without --offline this command asks it."]);
    return;
  }
  console.log("Against the ledger:");
  const { code } = JSON.parse(readFileSync(new URL("./deployment.json", import.meta.url)));
  const known = file.code === code.fund && await codeOf(file.fund) === code.fund;
  say([known, "the fund runs the code of app/deployment.json"]);
  if (known) comparedWith(file, await readLedger(await LiveContract.at(file.fund, code.fund))).forEach(say);
}

if (!path) {
  console.log("Which file? For example: npm run check-file -- fund.json");
  process.exitCode = 1;
} else {
  await check().catch((error) => {
    process.exitCode = 1;
    console.log(`  NO   this file could not be checked. ${plain(error.message)}`);
  });
}
