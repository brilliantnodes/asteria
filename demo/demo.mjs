// Opens a fresh fund on Stellar's testnet and runs it from the first investor to the last
// payment, with live gold and euro prices from Reflector. Every step prints its
// transaction, including the calls the fund refuses.
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import {
  act, Asset, balanceOf, byAddress, callAsAgent, checkHistory, Deployed, explorer, feedPrice, mintTo,
  NETWORK, node, Operation, person, refusedByStellar,
} from "./stellar.mjs";

const UNIT = 10_000_000n;
const REFLECTOR = "CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W";
const code = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url));
const built = (name) => code(`target/wasm32v1-none/release/${name}.wasm`);
const builtAgent = (name) => code(`agent/target/wasm32v1-none/release/${name}.wasm`);
const sha256 = (text) => createHash("sha256").update(text).digest();
const units = (n) => (Number(n) / 1e7).toLocaleString("en", { maximumFractionDigits: 4 });

const started = Date.now();
let refusals = 0;
const title = (text) => console.log(`\n${text}`);
const did = (text, { hash }) => console.log(`  ok       ${text}\n           ${explorer(hash)}`);
const said = (text, { why, hash }) => {
  refusals += 1;
  console.log(`  refused  ${text}\n           ${why}  ${explorer(hash)}`);
};

title("People and test money");
const names = ["issuer", "mint", "operator", "manager", "administrator", "reviewer", "officer",
  "agent", "Ada", "Ben", "Mallory", "auditor", "management company"];
const [issuer, mint, operator, manager, administrator, reviewer, officer, agent, ada, ben,
  mallory, auditor, company] = await Promise.all(names.map(person));
const asset = (symbol) => new Asset(symbol, mint.address);
const [dollar, gold, euro] = ["TUSD", "TGOLD", "TEURO"].map(asset);
const share = new Asset("DEMO", issuer.address);
const idOf = (a) => a.contractId(NETWORK);
const investors = [ada, ben, mallory];
await Promise.all([
  // Holders of the share need approval, and approval can be withdrawn.
  act(issuer, Operation.setOptions({ setFlags: 1 | 2 })),
  ...[...investors, auditor, company].map((who) =>
    act(who, Operation.changeTrust({ asset: dollar }))),
]);
await act(mint, ...investors.map((who) =>
  Operation.payment({ destination: who.address, asset: dollar, amount: "1000" })));
console.log(`  ${names.length} people, a test dollar, test gold and a test euro`);

title("Contracts");
// Different people send these, so that they can go at the same time.
const [fundCode, registryCode, deskCode, witnessCode, accountCode, limitCode] = await Promise.all([
  Deployed.upload(operator, built("fund")),
  Deployed.upload(manager, built("registry")),
  Deployed.upload(administrator, built("test_desk")),
  Deployed.upload(reviewer, built("witness")),
  Deployed.upload(officer, builtAgent("agent_account")),
  Deployed.upload(auditor, builtAgent("recommend_only")),
  act(issuer, Operation.createStellarAssetContract({ asset: share })),
  (async () => {
    for (const a of [dollar, gold, euro]) {
      await act(mint, Operation.createStellarAssetContract({ asset: a }));
    }
  })(),
]);
const [registry, desk, witness, limit] = await Promise.all([
  Deployed.create(operator, registryCode, { fund_code: fundCode.hash }),
  Deployed.create(administrator, deskCode, {
    feed: REFLECTOR,
    dollar: idOf(dollar),
    assets: byAddress([[idOf(gold), "XAU"], [idOf(euro), "EUR"]]),
    spread_bps: 10,
  }),
  Deployed.create(reviewer, witnessCode),
  Deployed.create(manager, limitCode),
]);
const stock = (async () => {
  for (const a of [dollar, gold, euro]) await mintTo(mint, idOf(a), desk.address, 100_000n * UNIT);
})();
const account = await Deployed.create(officer, accountCode, {
  officer: officer.address,
  limit: limit.address,
});
console.log(`  registry ${registry.address}\n  desk     ${desk.address}\n  agent    ${account.address}`);

title("Opening the fund");
const opened = await registry.call(issuer, "open_fund", {
  issuer: issuer.address,
  terms: {
    name: "Demo Fund",
    currency: idOf(dollar),
    share: idOf(share),
    feed: REFLECTOR,
    desk: desk.address,
    assets: [{ token: idOf(gold), symbol: "XAU" }, { token: idOf(euro), symbol: "EUR" }],
    payees: [auditor.address],
    fee_payee: company.address,
    required_lists: ["OFAC", "UN"],
    first_price: 10n * UNIT,
    min_subscription: 10n * UNIT,
    period: 600n,
    min_period: 0n, // the demo cannot wait; a real fund would
    tolerance_bps: 100,
    price_max_age: 900n,
    gate_bps: 1000,
    gate_floor: 10n * UNIT,
    gate_max_wait: 12,
    max_holding_bps: 5000,
    cost_cap_bps: 100,
    fee_bps: 100,
    max_approval: 31_536_000n,
    stall: 604_800n,
    key_notice: 600n,
  },
  roles: {
    manager: manager.address,
    administrator: administrator.address,
    reviewer: reviewer.address,
    officer: officer.address,
    agent: account.address,
  },
});
const fund = new Deployed(opened.value, fundCode.spec);
did(`the registry opens the fund: ${fund.address}`, opened);
did("the share issuer locks its account for good",
  await act(issuer, Operation.setOptions({ masterWeight: 0 })));
const until = (await node.getLatestLedger()).sequence + 17_280;
const appointed = await account.call(officer, "appoint", {
  fund: fund.address, agent: agent.address, until,
});
did("the officer gives the agent a key that can only recommend, for one day", appointed);
const byAgent = (name, args) =>
  callAsAgent(agent, account, appointed.value, fund, name, { agent: account.address, ...args });

title("Screening");
await Promise.all([ada, ben].map(async (who) => {
  did(`${who.name} asks to be screened`, await fund.call(who, "ask_screening", {
    investor: who.address, name: `${who.name} Example`,
  }));
}));
const lists = [];
for (const name of ["OFAC", "UN"]) {
  const posted = await byAgent("post_list", {
    name, entries: 1000, fingerprint: sha256(`sample ${name} list`),
  });
  lists.push(posted.value);
  did(`the agent posts the fingerprint of its ${name} list (a sample in this demo)`, posted);
}
const screened = (who) => byAgent("recommend", {
  wallet: who.address, request: 1, evidence: sha256(`file on ${who.address}`), lists,
});
did("the agent records that it screened Ada", await screened(ada));
const decision = (who, wallet) => ({
  officer: who.address, wallet: wallet.address, request: 1, approve: true,
  valid_until: BigInt(Math.floor(Date.now() / 1000) + 30 * 86_400),
});
said("the agent's own key tries to approve Ada",
  await fund.refused(agent, "decide", decision(agent, ada), witness));
said("Ada invests before the officer decided", await fund.refused(ada, "subscribe",
  { investor: ada.address, amount: 100n * UNIT }, witness));
said("the officer approves Ben, whom nobody screened",
  await fund.refused(officer, "decide", decision(officer, ben), witness));
did("the agent records that it screened Ben", await screened(ben));
for (const who of [ada, ben]) {
  did(`the officer approves ${who.name}`, await fund.call(officer, "decide", decision(officer, who)));
}

title("Period 1: money comes in");
const invest = async (who, dollars) => {
  const order = await fund.call(who, "subscribe",
    { investor: who.address, amount: BigInt(dollars) * UNIT });
  did(`${who.name} subscribes ${dollars} dollars`, order);
  return order.value;
};
const orders = await Promise.all([invest(ada, 600), invest(ben, 400)]);
await stock; // the desk needs its test gold and euro before the fund can buy
const collect = async (who, order, caller = operator) => {
  const got = await fund.call(caller, "collect", { investor: who.address, order });
  did(`${who.name} receives ${units(got.value)}, though somebody else made the call`, got);
};

async function pricePeriod({ tryBadPrice = false } = {}) {
  did("the administrator closes the period",
    await fund.call(administrator, "close_period", { caller: administrator.address }));
  const prices = [];
  for (const symbol of ["XAU", "EUR"]) prices.push(await feedPrice(operator, REFLECTOR, symbol));
  const proposal = (who, list) => ({ administrator: who.address, prices: list });
  if (tryBadPrice) {
    said("a gold price 5% above Reflector", await fund.refused(administrator, "propose_nav",
      proposal(administrator, [(prices[0] * 105n) / 100n, prices[1]]), witness));
  }
  const nav = await fund.call(administrator, "propose_nav", proposal(administrator, prices));
  did(nav.value.shares === 0n
    ? "the administrator proposes the first NAV, at the fund's first price"
    : `the administrator proposes a NAV of ${units(nav.value.nav)} dollars`, nav);
  if (tryBadPrice) {
    said("the administrator approves their own NAV", await fund.refused(administrator,
      "approve_nav", { reviewer: administrator.address, nav: nav.value.nav }, witness));
  }
  const approved = await fund.call(reviewer, "approve_nav",
    { reviewer: reviewer.address, nav: nav.value.nav });
  did(`the reviewer approves: ${units(approved.value.share_price)} dollars a share`, approved);
}
await pricePeriod();
await Promise.all([collect(ada, orders[0]), collect(ben, orders[1], mallory)]);
said("Ada sends shares to Mallory, whom nobody approved", await sendShares());

async function sendShares() {
  await act(mallory, Operation.changeTrust({ asset: share }));
  return refusedByStellar(ada, Operation.payment({
    destination: mallory.address, asset: share, amount: "1",
  }));
}

title("Investing");
const propose = async (text, purpose, amount) => {
  const proposed = await fund.call(manager, "propose_payment",
    { manager: manager.address, purpose, amount, memo: text });
  did(`the manager proposes: ${text}`, proposed);
  return proposed.value;
};
const countersign = async (payment) => {
  const paid = await fund.call(reviewer, "approve_payment",
    { reviewer: reviewer.address, payment });
  did(`the reviewer countersigns, and ${units(paid.value.received)} arrives in exchange`, paid);
};
const buyGold = await propose("buy gold for 400 dollars", { tag: "Buy", values: [0] }, 400n * UNIT);
said("the manager countersigns their own payment", await fund.refused(manager,
  "approve_payment", { reviewer: manager.address, payment: buyGold }, witness));
await countersign(buyGold);
await countersign(await propose("buy euro for 200 dollars", { tag: "Buy", values: [1] }, 200n * UNIT));
said("the manager proposes a payment to Mallory", await fund.refused(manager, "propose_payment", {
  manager: manager.address,
  purpose: { tag: "Expense", values: [mallory.address] },
  amount: 100n * UNIT,
  memo: "consulting",
}, witness));

title("Period 2: money goes out");
const out = await fund.call(ada, "redeem", { investor: ada.address, shares: 30n * UNIT });
did("Ada hands in 30 shares", out);
await pricePeriod({ tryBadPrice: true });
const note = await fund.read(operator, "note", { investor: ada.address, order: out.value });
console.log(`  The gate pays ${units(note.due)} dollars now; ${units(note.still_waiting)} shares wait.`);
await collect(ada, out.value);

title("Freezing, and switching the agent off");
did("the officer freezes Ben", await fund.call(officer, "freeze",
  { officer: officer.address, wallet: ben.address, reason: "Demo: a list changed" }));
said("Ben hands in shares while frozen", await fund.refused(ben, "redeem",
  { investor: ben.address, shares: UNIT }, witness));
said("Ben sends his shares to Ada while frozen", await refusedByStellar(ben,
  Operation.payment({ destination: ada.address, asset: share, amount: "1" })));
did("the officer lifts the freeze", await fund.call(officer, "unfreeze",
  { officer: officer.address, wallet: ben.address }));
did("the officer switches the agent off",
  await account.call(officer, "dismiss", { fund: fund.address }));
await screened(ben).then(
  () => { throw new Error("the agent still works"); },
  () => console.log("  refused  the agent's key no longer opens the account"),
);

title("What the ledger says now");
const sheet = await fund.read(operator, "factsheet");
const held = (a) => balanceOf(operator, idOf(a), fund.address);
const { cash, waiting, owed, units: holdings, shares } = sheet.book;
console.log(`  books    ${units(cash + waiting + owed)} dollars, ${units(holdings[0])} gold, ${units(holdings[1])} euro`);
console.log(`  ledger   ${units(await held(dollar))} dollars, ${units(await held(gold))} gold, ${units(await held(euro))} euro`);
console.log(`  shares   ${units(shares)} in issue`);
const everyone = [fund, account, administrator, reviewer, officer, manager, ada, ben];
const history = await checkHistory(operator, fund.address, everyone.map((who) => who.address));
const complete = history.seal === Buffer.from(sheet.book.seal).toString("hex");
if (!complete) throw new Error("the history does not match its seal");
console.log(`  history  ${history.count} steps, complete and unchanged: the seal matches`);
console.log(`\n${refusals + 1} refusals shown. Finished in ${Math.round((Date.now() - started) / 1000)} seconds.`);
