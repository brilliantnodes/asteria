// Looks at a fund from outside, for what its own contract cannot say: which code it runs, whose
// contracts are in its terms, and whether anybody made shares that are not in its books.
import { readFileSync } from "node:fs";
import { readEverything } from "./lib/askers.js";
import { LiveContract } from "./lib/contract.js";
import { isComplete } from "./lib/history.js";
import { assetsOf, doubtsAbout, flawsOf, lookAtShare, offersLeft } from "./lib/inspect.js";
import { codeOf, isContract } from "./lib/network.js";

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url)));
const deployment = read("./deployment.json");
const address = process.argv[2] ?? read("./page/example.json").fund;
const units = (n) => (Number(n) / 1e7).toLocaleString("en", { maximumFractionDigits: 7 });
const say = (good, text) => {
  if (!good) process.exitCode = 1;
  console.log(`  ${good ? "ok " : "NO "}  ${text}`);
};

console.log(`The fund ${address}`);
if (!isContract(address)) {
  console.log("  NO   this is not the address of a contract. One has 56 characters and starts with C.");
  process.exit(1);
}
if (await codeOf(address) !== deployment.code.fund) {
  console.log("  NO   no fund with the code of app/deployment.json is at this address.");
  process.exit(1);
}
say(true, "runs the code of app/deployment.json");
const fund = await LiveContract.at(address, deployment.code.fund);
const [terms, { book, roles }, reserves] =
  await Promise.all(["terms", "factsheet", "reserves"].map((name) => fund.read(name)));

const doubts = doubtsAbout(terms, deployment);
say(doubts.length === 0, doubts.join(" ") || "uses this project's own tokens, feeds, desk and name check");
const names = ["dollars", ...assetsOf(terms, deployment).map(({ inText }) => inText)];
reserves.forEach(({ in_books: books, in_contract: held }, i) =>
  say(held >= books, `${units(held)} ${names[i]} on the ledger, ${units(books)} in the books`));
const look = await lookAtShare(fund, terms.share);
if (look) {
  say(look.issued === look.inBooks, `${units(look.issued)} shares on the ledger, ${units(look.inBooks)} in the books`);
  const flaws = flawsOf(look);
  say(flaws.length === 0, flaws.join(" ") || "only the fund can make shares, and only approved wallets can hold them");
  if (offersLeft(look)) say(true, offersLeft(look));
} else {
  say(false, "the share could not be checked: Horizon is behind the ledger. Please try again in a minute");
}
say(isComplete(await readEverything(fund, { book, terms, people: Object.values(roles) }), book), `${book.steps} steps of history, none missing or changed`);
