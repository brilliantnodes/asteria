// Opens a fresh fund on Stellar's test network and runs it from the first investor to the
// last payment, with live gold and euro prices from Reflector. Every step prints its
// transaction, including the calls that are refused.
import { readFileSync } from "node:fs";
import { closingPrices, livePrices } from "./lib/feeds.js";
import { isComplete, readHistory } from "./lib/history.js";
import { openHouse, practiceTerms } from "./lib/house.js";
import { newSecret } from "./lib/name-proof.js";
import { loadLists, sizeOf } from "./lib/lists.js";
import {
  act, Asset, contractPage, fingerprint, idOf, node, Operation, refusedPayment, transactionPage, UNIT,
} from "./lib/network.js";
import { screen } from "./lib/screening.js";
import { localProver } from "./prover.js";

const deployment = JSON.parse(readFileSync(new URL("./deployment.json", import.meta.url)));
const started = Date.now();
let refusals = 0;
const units = (n) => (Number(n) / 1e7).toLocaleString("en", { maximumFractionDigits: 4 });
const feedPrice = ({ price }) => (price > 0n ? (Number(price) / 1e14).toFixed(4) : "silent");
const title = (text) => console.log(`\n${text}`);
const ok = (text, hash) => console.log(`  ok       ${text}${hash ? `\n           ${transactionPage(hash)}` : ""}`);
const refused = (text, why, hash) => {
  refusals += 1;
  console.log(`  refused  ${text}\n           ${why}${hash ? `\n           ${transactionPage(hash)}` : ""}`);
};

const ledgerTime = async () => Number((await node.getLatestLedger()).closeTime);
const prover = await localProver();

// The demo invests, so it needs live prices. Better to know now than halfway through.
await livePrices(practiceTerms(deployment));

title("Opening the fund");
const house = await openHouse(deployment, {
  name: "Lantern Practice Fund", investors: ["Ada", "Ben", "Mallory"], report: ok,
});
const { fund, people } = house;
const { manager, administrator, reviewer, officer, agent, auditor, company, Ada, Ben, Mallory } = people;
console.log(`  ${contractPage(fund.address)}`);

/** A call that must go through. */
const does = async (text, who, name, args) => {
  const { value, hash } = await fund.call(who, name, args);
  ok(typeof text === "function" ? text(value) : text, hash);
  return value;
};
/** A call that must be refused. */
const cannot = async (text, who, name, args) => {
  const { refusal } = await house.attempt(who, name, args);
  if (!refusal) throw new Error(`This went through: ${text}`);
  refused(text, `${refusal.why} (${refusal.reason}, #${refusal.code})`, refusal.hash);
};
/** A plain share payment that Stellar itself must refuse. */
const cannotSend = async (text, from, to) => {
  const { name, hash } = await refusedPayment(from, { to: to.address, asset: house.share, amount: "1" });
  refused(text, `Stellar itself: ${name}`, hash);
};

title("Screening");
await Promise.all([Ada, Ben].map(async (who) => {
  await house.giveTestDollars(who, who);
  // The name and a secret number stay with the investor, the agent and the officer.
  who.person = { name: `${who.name} Example`, secret: newSecret(), wallet: who.address };
  const { hash } = await house.askScreening(who, prover.seal(who.person));
  ok(`${who.name} asks to be screened: the ledger gets a seal instead of the name`, hash);
}));
// The demo's third list, of made-up names, is only for the web page.
const lists = (await loadLists()).filter(({ source }) => source);
const posted = [];
for (const list of lists) {
  const { value, hash } = await house.postList(list);
  posted.push(value);
  ok(`the agent posts the fingerprint of the ${list.name} list of ${list.published}`, hash);
}
const check = async (who) => {
  const { name, secret, wallet } = who.person;
  const report = screen({ name, wallet }, lists);
  who.report = JSON.stringify({ ...report, secret });
  const { hash } = await house.recordScreening(who, 1, who.report, posted);
  ok(`the agent checks ${who.name} against ${sizeOf(lists)} entries: it recommends to ${report.recommendation}`, hash);
};
const prove = async (who) => {
  const proofs = lists.map((list, i) => [posted[i], prover.prove(who.person, list)]);
  const { hash } = await house.sendProofs(who, new Map(proofs));
  ok(`${who.name} proves that the sealed name is on neither list, without saying it`, hash);
};
/** The officer signs the fingerprint of the report they read. */
const decision = (signer, wallet, report = wallet.report ?? "none") => ({
  officer: signer.address, wallet: wallet.address, request: 1, approve: true,
  evidence: fingerprint(report),
  valid_until: BigInt(Math.floor(Date.now() / 1000) + 30 * 86_400),
});
await check(Ada);
await cannot("the agent's own key tries to approve Ada", agent, "decide", decision(agent, Ada));
await cannot("Ada invests before the officer decided", Ada, "subscribe",
  { investor: Ada.address, amount: 100n * UNIT });
await cannot("the officer approves Ben, whom nobody screened", officer, "decide", decision(officer, Ben));
await check(Ben);
await cannot("the officer approves Ben before the proof is there", officer, "decide", decision(officer, Ben));
await cannot("Mallory sends a made-up proof for Ben", Mallory, "prove_name",
  { wallet: Ben.address, proofs: new Map([[posted[0], new Uint8Array(384)]]) });
await prove(Ada);
await prove(Ben);
await cannot("the officer signs another report than the agent filed", officer, "decide",
  decision(officer, Ben, "another report"));
for (const who of [Ada, Ben]) {
  await does(`the officer approves ${who.name}`, officer, "decide", decision(officer, who));
}

title("Period 1: money comes in");
const [adaOrder, benOrder] = await Promise.all([[Ada, 600n], [Ben, 400n]].map(([who, dollars]) =>
  does(`${who.name} subscribes ${dollars} dollars`, who, "subscribe",
    { investor: who.address, amount: dollars * UNIT })));

async function closeAndPrice({ tryCheating = false } = {}) {
  await does("the administrator closes the period", administrator, "close_period",
    { caller: administrator.address });
  const prices = closingPrices(await fund.read("closing"));
  const proposal = (list) => ({ administrator: administrator.address, prices: list });
  if (tryCheating) {
    await cannot("a gold price 0.1% above the one of the close", administrator, "propose_nav",
      proposal([(prices[0] * 1001n) / 1000n, prices[1]]));
  }
  const { nav } = await does((said) => (said.shares === 0n
    ? "the administrator proposes the first NAV, at the fund's first price"
    : `the administrator proposes a NAV of ${units(said.nav)} dollars`),
  administrator, "propose_nav", proposal(prices));
  if (tryCheating) {
    await cannot("the administrator approves their own NAV", administrator, "approve_nav",
      { reviewer: administrator.address, nav });
  }
  await does((said) => `the reviewer approves: ${units(said.share_price)} dollars a share`,
    reviewer, "approve_nav", { reviewer: reviewer.address, nav });
}
const collect = (who, order, caller) =>
  does((got) => `${who.name} receives ${units(got)}, though somebody else made the call`,
    caller, "collect", { investor: who.address, order });
await closeAndPrice();
await Promise.all([collect(Ada, adaOrder, company), collect(Ben, benOrder, Mallory)]);
await act(Mallory, Operation.changeTrust({ asset: house.share }));
await cannotSend("Ada sends shares to Mallory, whom nobody approved", Ada, Mallory);

title("Investing");
await does(([gold, euro]) => "anybody can make the fund ask its price feeds: "
  + `gold ${feedPrice(gold)}, euro ${feedPrice(euro)}`, company, "listen", {});
const propose = (memo, purpose, amount) => does(`the manager proposes: ${memo}`, manager,
  "propose_payment", { manager: manager.address, purpose, amount, memo });
const countersign = (payment) => does(
  ({ received }) => (received > 0n
    ? `the reviewer countersigns, and ${units(received)} arrives in exchange`
    : "the reviewer countersigns, and it is paid"),
  reviewer, "approve_payment", { reviewer: reviewer.address, payment },
);
const live = await livePrices(await fund.read("terms"), (await fund.read("factsheet")).book);
/** A trade at a price so many hundredths of a percent above or below the live one. */
const at = (asset, off) => [asset, (live[asset] * BigInt(10_000 + off)) / 10_000n];
const received = async (number) => units((await fund.read("payment", { number })).received);
const gold = await propose("buy gold for 400 dollars, 0.2% above the live price", { tag: "Buy", values: at(0, 20) }, 400n * UNIT);
console.log(`           The fund did it at once, and ${await received(gold)} ounces arrived. It needs no reviewer so near the live price.`);
const dearEuro = await propose("buy euro for 200 dollars, 1.5% above the live price", { tag: "Buy", values: at(1, 150) }, 200n * UNIT);
await cannot("the manager countersigns their own transaction", manager, "approve_payment",
  { reviewer: manager.address, payment: dearEuro });
await countersign(dearEuro);
await cannot("the manager proposes a payment to Mallory", manager, "propose_payment", {
  manager: manager.address, purpose: { tag: "Expense", values: [Mallory.address] },
  amount: 100n * UNIT, memo: "consulting",
});
await countersign(await propose("pay the auditor 5 dollars",
  { tag: "Expense", values: [auditor.address] }, 5n * UNIT));

title("Period 2: money goes out");
const out = await does("Ada hands in 30 shares", Ada, "redeem",
  { investor: Ada.address, shares: 30n * UNIT });
await closeAndPrice({ tryCheating: true });
const note = await fund.read("note", { investor: Ada.address, order: out });
console.log(`  The gate pays ${units(note.due)} dollars now; ${units(note.still_waiting)} shares wait.`);
await collect(Ada, out, company);

title("The way out that needs nobody");
const leave = { investor: Ada.address, order: out, without: [] };
const { exit_after: wait } = await fund.read("terms");
if (Number(note.order.placed_at + wait) > await ledgerTime() + 15) {
  await cannot("Ada takes the rest in kind before the time is up", Ada, "leave_in_kind", leave);
}
await act(Ada, deployment.assets.map(({ code }) => Operation.changeTrust(
  { asset: new Asset(code, deployment.dollars.TUSD.issuer) })));
while (await ledgerTime() < Number(note.order.placed_at + wait)) {
  await new Promise((done) => setTimeout(done, 3000));
}
await does(({ shares, cash, units: got }) => `Ada signs alone and gets her slice for ${units(shares)} shares: `
  + `${units(cash)} dollars, ${units(got[0])} ounces of gold and ${units(got[1])} euro`, Ada, "leave_in_kind", leave);

title("Freezing, and switching the agent off");
await does("the officer freezes Ben", officer, "freeze",
  { officer: officer.address, wallet: Ben.address, reason: "Demo: a list changed" });
await cannot("Ben hands in shares while frozen", Ben, "redeem", { investor: Ben.address, shares: UNIT });
await cannotSend("Ben sends his shares to Ada while frozen", Ben, Ada);
await does("the officer lifts the freeze", officer, "unfreeze",
  { officer: officer.address, wallet: Ben.address });
ok("the officer switches the agent off", (await house.dismissAgent()).hash);
await house.recordScreening(Ben, 1, "again", posted).then(
  () => { throw new Error("The agent still works."); },
  () => refused("the agent screens Ben again", "Its key no longer opens the agent account."),
);

title("What the ledger says now");
const { book, roles } = await fund.read("factsheet");
const names = ["dollars", ...deployment.assets.map(({ name }) => name.toLowerCase())];
const reserves = await fund.read("reserves");
reserves.forEach((line, i) => {
  if (line.in_contract < line.in_books) throw new Error(`${names[i]} are missing`);
  console.log(`  ${names[i].padEnd(8)} ${units(line.in_books)} in the books, ${units(line.in_contract)} on the ledger`);
});
console.log(`  shares   ${units(book.shares)} in issue`);
const quoted = await fund.read("lastprice", { asset: { tag: "Stellar", values: [idOf(house.share)] } });
console.log(`  price    ${units(quoted.price)} dollars a share, as any other contract can read it`);
const history = await readHistory(fund.address, Object.values(roles));
if (!isComplete(history, book)) throw new Error("The history does not match its seal.");
console.log(`  history  ${history.length} steps, complete and unchanged: the seal matches`);
console.log(`\n${refusals} calls refused. Finished in ${Math.round((Date.now() - started) / 1000)} seconds.`);
