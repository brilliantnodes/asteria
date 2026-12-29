// Runs one fund through eight dealing periods with live prices, so that there is a real
// history to read on the web page. Every period stays open for a few minutes, so this takes
// about half an hour. The keys are gone when it ends.
import { readFileSync } from "node:fs";
import { closingPrices, livePrices } from "./lib/feeds.js";
import { openHouse } from "./lib/house.js";
import { loadLists } from "./lib/lists.js";
import { newSecret } from "./lib/name-proof.js";
import { act, Asset, contractPage, fingerprint, Operation, UNIT } from "./lib/network.js";
import { screen } from "./lib/screening.js";
import { localProver } from "./prover.js";

const MINUTE = 60_000;
const OPEN = 3 * MINUTE; // for each period, so that the prices move a little
const [GOLD, EURO] = [0, 1];
const WAITING = 0; // a transaction that needs the reviewer

const deployment = JSON.parse(readFileSync(new URL("./deployment.json", import.meta.url)));
const units = (n) => (Number(n) / 1e7).toLocaleString("en", { maximumFractionDigits: 4 });
const say = (text) => console.log(`${new Date().toISOString().slice(11, 19)}  ${text}`);

const house = await openHouse(deployment, {
  name: "Lantern Eight Period Fund",
  investors: ["Ada", "Ben", "Cleo"],
  report: say,
});
const { fund, people } = house;
const { manager, administrator, reviewer, officer, auditor, company } = people;
say(contractPage(fund.address));

const does = async (text, who, name, args) => {
  const { value } = await fund.call(who, name, args);
  say(text);
  return value;
};

const lists = (await loadLists()).filter(({ source }) => source);
const posted = [];
for (const list of lists) posted.push((await house.postList(list)).value);

const prover = await localProver();

/** An investor gets test dollars, asks, is checked, proves the name is clear, and is approved. */
async function admit(who) {
  const person = { name: `${who.name} Example`, secret: newSecret(), wallet: who.address };
  await house.giveTestDollars(who, who);
  const { value: request } = await house.askScreening(who, prover.seal(person));
  say(`${who.name} asks to be screened, with a sealed name`);
  const report = JSON.stringify({ ...screen(person, lists), secret: person.secret });
  await house.recordScreening(who, request, report, posted);
  await house.sendProofs(who, new Map(lists.map((list, i) => [posted[i], prover.prove(person, list)])));
  say(`${who.name} proves that the name is on neither list`);
  await does(`the officer approves ${who.name}`, officer, "decide", {
    officer: officer.address, wallet: who.address, request, approve: true, evidence: fingerprint(report),
    valid_until: BigInt(Math.floor(Date.now() / 1000) + 300 * 86_400),
  });
}

const orders = [];
const placed = async (who, name, args) => {
  const order = await does(`${who.name}: ${name} ${units(Object.values(args)[0])}`, who, name,
    { investor: who.address, ...args });
  orders.push({ investor: who.address, order });
};
const subscribe = (who, dollars) => placed(who, "subscribe", { amount: dollars * UNIT });
const redeem = (who, shares) => placed(who, "redeem", { shares: shares * UNIT });

const countersign = (payment) => does("the reviewer countersigns", reviewer, "approve_payment",
  { reviewer: reviewer.address, payment });
const propose = (memo, tag, values, amount) => does(`the manager proposes: ${memo}`, manager, "propose_payment",
  { manager: manager.address, purpose: { tag, values }, amount, memo });

/** A trade at a price this many hundredths of a percent worse than the live one. Far off, it needs the reviewer. */
async function trade(memo, tag, asset, amount, off = 10) {
  const { book } = await fund.read("factsheet");
  const live = (await livePrices(await fund.read("terms"), book))[asset];
  const price = (live * BigInt(tag === "Buy" ? 10_000 + off : 10_000 - off)) / 10_000n;
  const number = await propose(memo, tag, [asset, price], amount);
  const { status } = await fund.read("payment", { number });
  if (status === WAITING) await countersign(number);
  else say("the fund does it at once");
}

async function closeAndPrice() {
  await does("anybody makes the fund ask its price feeds", company, "listen", {});
  await does("the administrator closes the period", administrator, "close_period",
    { caller: administrator.address });
  const prices = closingPrices(await fund.read("closing"));
  const { nav } = await does("the administrator proposes the NAV", administrator, "propose_nav",
    { administrator: administrator.address, prices });
  const { share_price: price } = await does("the reviewer approves it", reviewer, "approve_nav",
    { reviewer: reviewer.address, nav });
  say(`a share is worth ${units(price)} dollars`);
}

/** Pays out whatever is ready, whoever it belongs to. Anyone may ask for this. */
async function collectAll() {
  for (const { investor, order } of orders) {
    const note = await fund.read("note", { investor, order });
    if (note.to_collect > 0n) await fund.call(company, "collect", { investor, order });
  }
}

/**
 * An investor hands shares in and takes a slice of everything, before anybody has priced it.
 * The gold stays behind at first, as if it could not be sent.
 */
async function leaveInKind(who, shares) {
  const gold = deployment.assets[GOLD].token;
  await redeem(who, shares);
  await act(who, deployment.assets.map(({ code }) => Operation.changeTrust(
    { asset: new Asset(code, deployment.dollars.TUSD.issuer) })));
  const { exit_after: wait } = await fund.read("terms");
  await new Promise((done) => setTimeout(done, (Number(wait) + 20) * 1000));
  await does(`${who.name} leaves with a slice of the cash, gold and euro`, who, "leave_in_kind",
    { ...orders.at(-1), without: [gold] });
  await does(`somebody else sends ${who.name} the gold that was left behind`, company, "collect_left",
    { ...orders.at(-1), token: gold });
}

// What happens in each period after its first moment. The next period starts when it closes.
const periods = [
  async () => { await admit(people.Ada); await admit(people.Ben); await subscribe(people.Ada, 600n); await subscribe(people.Ben, 400n); },
  async () => { await trade("buy gold", "Buy", GOLD, 400n * UNIT); await trade("buy euro", "Buy", EURO, 200n * UNIT); },
  async () => { await admit(people.Cleo); await subscribe(people.Cleo, 900n); },
  async () => {
    await trade("buy gold with the new money, in a hurry", "Buy", GOLD, 400n * UNIT, 120);
    await countersign(await propose("pay the auditor", "Expense", [auditor.address], 3n * UNIT));
  },
  async () => { await redeem(people.Ada, 15n); await redeem(people.Ben, 10n); },
  async () => { await trade("buy more euro", "Buy", EURO, 250n * UNIT, 70); await redeem(people.Cleo, 20n); },
  async () => { await trade("sell some gold", "Sell", GOLD, UNIT / 20n); await leaveInKind(people.Ben, 10n); },
  async () => { await subscribe(people.Ada, 200n); },
];
for (const [i, period] of periods.entries()) {
  say(`-- period ${i + 1}`);
  const opened = Date.now();
  await period();
  await new Promise((done) => setTimeout(done, opened + OPEN - Date.now()));
  await closeAndPrice();
  await collectAll();
}
say(`done: ${contractPage(fund.address)}`);
