// Looks at a fund from outside, for what its own contract cannot say: which code it runs, whose
// contracts are in its terms, and whether anybody made shares that are not in its books.
import { readFileSync } from "node:fs";
import { LiveContract } from "./lib/contract.js";
import { isComplete, readHistory } from "./lib/history.js";
import { assetsOf, doubtsAbout, sharesOnLedger } from "./lib/inspect.js";
import { codeOf } from "./lib/network.js";

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url)));
const deployment = read("./deployment.json");
const address = process.argv[2] ?? read("./page/example.json").fund;
const units = (n) => (Number(n) / 1e7).toLocaleString("en", { maximumFractionDigits: 7 });
const say = (good, text) => {
  if (!good) process.exitCode = 1;
  console.log(`  ${good ? "ok " : "NO "}  ${text}`);
};

console.log(`The fund ${address}`);
if (await codeOf(address) !== deployment.code.fund) throw new Error("This contract does not run the fund's code.");
say(true, "runs the code of app/deployment.json");
const fund = await LiveContract.at(address, deployment.code.fund);
const [terms, { book, roles }, reserves] =
  await Promise.all(["terms", "factsheet", "reserves"].map((name) => fund.read(name)));

const doubts = doubtsAbout(terms, deployment);
say(doubts.length === 0, doubts.join(" ") || "uses this project's own tokens, feeds, desk and name check");
const names = ["dollars", ...assetsOf(terms, deployment).map(({ inText }) => inText)];
reserves.forEach(({ in_books: books, in_contract: held }, i) =>
  say(held >= books, `${units(held)} ${names[i]} on the ledger, ${units(books)} in the books`));
const { issued, locked } = await sharesOnLedger(terms.share, book.shares);
say(issued === book.shares, `${units(issued)} shares on the ledger, ${units(book.shares)} in the books`);
say(locked, "the key that issued the share is switched off for good");
say(isComplete(await readHistory(address, Object.values(roles)), book), `${book.steps} steps of history, none missing or changed`);
