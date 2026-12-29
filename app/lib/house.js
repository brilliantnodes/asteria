// Opens a practice fund with everybody it needs: five seats for those who run it, investors, and a
// management company. Every key is made here, holds only free test money, and is the
// caller's to keep or forget.
import { scValToNative } from "@stellar/stellar-sdk";
import { callAsAgent } from "./agent.js";
import { LiveContract } from "./contract.js";
import { textOf } from "./lists.js";
import {
  act, Asset, fingerprint, fundWithTestXlm, idOf, latestLedger, Operation, personWithKey, readRaw, UNIT, unhex,
} from "./network.js";

/** The seats at the table. The agent's key works only through the agent account. */
export const SEATS = ["manager", "administrator", "reviewer", "officer", "agent"];
const OTHERS = ["issuer", "company", "auditor"];
/** What the test desk keeps of each trade, in hundredths of a percent. */
export const DESK_MARGIN_BPS = 5;
const DAY = 86_400n;
const LEDGERS_IN_A_DAY = 17_280;

/** The terms of every practice fund, whoever is in it. */
export const practiceTerms = (deployment) => ({
  feed: deployment.feed,
  desk: deployment.desk,
  assets: deployment.assets.map(({ token, symbol, others = [] }) => ({ token, symbol, others })),
  name_check: deployment.nameCheck,
  required_lists: ["OFAC", "UN"],
  first_price: 10n * UNIT,
  min_subscription: 10n * UNIT,
  period: 30n * DAY,
  min_period: 0n, // practice cannot wait for the end of the month; a real fund would
  tolerance_bps: 100,
  price_max_age: 900n,
  price_max_still: DAY,
  silent_move_bps: 1000,
  gate_bps: 1000,
  gate_floor: 10n * UNIT,
  gate_max_wait: 12,
  exit_after: 120n, // practice cannot wait here either: a real fund would say 90 days
  max_holding_bps: 5000,
  cost_cap_bps: 100,
  fee_bps: 100,
  max_approval: 365n * DAY,
  sign_within: 3n * DAY,
  stall: 7n * DAY,
  key_notice: 600n,
});

const OPENING = [
  "The people who run the fund get their accounts",
  "The share and the agent's account are made",
  "The registry opens the fund",
  "The share issuer locks its account for good",
  "The officer gives the agent a key that can only recommend",
];

/** What `openHouse` does, in order. An officer on another device does the last step there. */
export const openingSteps = ({ officer } = {}) => (officer ? OPENING.slice(0, -1) : OPENING);

/**
 * Opens a fund and gives the agent its limited key. `investors` are names of people to
 * make as well, and `terms` replace the practice terms above. `seated` holds the addresses of
 * people who sign somewhere else, by seat. `report` hears of each of the `openingSteps`
 * when it is done, with its transaction.
 */
export async function openHouse(deployment, {
  name, currency = "TUSD", investors = [], terms = {}, seated = {}, report = () => {},
}) {
  const builder = personWithKey("builder");
  const people = Object.fromEntries(
    [...SEATS, ...OTHERS, ...investors].filter((who) => !seated[who]).map((who) => [who, personWithKey(who)]),
  );
  const addresses = Object.fromEntries(SEATS.map((seat) => [seat, seated[seat] ?? people[seat].address]));
  const { issuer, officer, agent } = people;
  const dollar = new Asset(currency, deployment.dollars[currency].issuer);
  const share = new Asset("SHARE", issuer.address);

  await fundWithTestXlm(builder.address);
  const paid = ["company", "auditor", ...investors].map((who) => people[who]);
  const ready = await act(builder, [
    ...Object.values(people).map(({ address }) =>
      Operation.createAccount({ destination: address, startingBalance: "300" })),
    // Holders of the share need approval, and approval can be withdrawn.
    Operation.setOptions({ source: issuer.address, setFlags: 1 | 2 }),
    ...paid.map(({ address }) => Operation.changeTrust({ source: address, asset: dollar })),
  ], [issuer, ...paid]);
  const steps = openingSteps(seated).values();
  const done = ({ hash }) => report(steps.next().value, hash);
  done(ready);

  const [account, shareMade] = await Promise.all([
    LiveContract.create(people.company, deployment.code.agentAccount, {
      officer: addresses.officer, limit: deployment.recommendOnly,
    }),
    act(builder, Operation.createStellarAssetContract({ asset: share })),
  ]);
  done(shareMade);

  const registry = await LiveContract.at(deployment.registry, deployment.code.registry);
  const opened = await registry.call(issuer, "open_fund", {
    issuer: issuer.address,
    terms: {
      ...practiceTerms(deployment),
      name,
      currency: deployment.dollars[currency].token,
      share: idOf(share),
      payees: [people.auditor.address],
      fee_payee: people.company.address,
      ...terms,
    },
    roles: { ...addresses, agent: account.address },
  });
  done(opened);

  const house = new House(deployment, {
    currency,
    share: { code: share.code, issuer: issuer.address },
    fund: await LiveContract.at(opened.value, deployment.code.fund),
    account,
    people,
    agentKey: agent.address,
    seated,
  });
  const [locked, appointed] = await Promise.all([
    act(issuer, Operation.setOptions({ masterWeight: 0 })),
    officer && house.appointAgent(), // or else the officer does it, on their own device
  ]);
  done(locked);
  if (appointed) done(appointed);
  return house;
}

/**
 * The same fund for somebody who holds one seat in it. `helper` sends the transactions of an
 * account that is a contract, and those that anybody may send. `seated` are all who took a seat.
 */
export async function joinHouse(deployment, { address, seat, person, helper, agentKey, seated }) {
  const fund = await LiveContract.at(address, deployment.code.fund);
  const [terms, { roles }] = await Promise.all([fund.read("terms"), fund.read("factsheet")]);
  if (seat !== "investor" && roles[seat] !== person.address) {
    throw new Error("This fund was opened with somebody else in your seat.");
  }
  const [currency] = Object.entries(deployment.dollars).find(([, { token }]) => token === terms.currency);
  const [code, issuer] = scValToNative(await readRaw(terms.share, "name")).split(":");
  const house = new House(deployment, {
    currency,
    share: { code, issuer },
    fund,
    account: await LiveContract.at(roles.agent, deployment.code.agentAccount),
    people: { [seat]: person, company: helper },
    agentKey,
    seated,
  });
  if (seat === "investor") {
    // An account that is a contract can hold any asset. Others have to accept it first.
    if (!person.approve) await act(person, Operation.changeTrust({ asset: house.dollar }));
    await house.giveTestDollars(person);
  }
  return house;
}

/**
 * A fund together with the people who can sign here. In a practice fund that is everybody.
 * `seated` are the people who sign on devices of their own.
 */
export class House {
  constructor(deployment, { currency, share, fund, account, rule, people, agentKey, seated = {} }) {
    Object.assign(this, { deployment, currency, fund, account, rule, people, agentKey, seated });
    this.shared = Object.keys(seated).length > 0;
    this.share = new Asset(share.code, share.issuer);
    this.dollar = new Asset(currency, deployment.dollars[currency].issuer);
  }

  /** Makes a call. If the fund refuses, the refusal goes on the ledger. */
  attempt(who, name, args) {
    return this.fund.attempt(who, name, args, this.deployment.witness);
  }

  /** Makes a call through the agent account, with the agent's key. */
  async asAgent(name, args) {
    const { people, account, fund } = this;
    this.rule ??= (await account.read("appointment", { fund: fund.address }))?.rule;
    if (this.rule === undefined) throw new Error("The officer has not given the agent its key.");
    return callAsAgent(people.agent, account, this.rule, fund, name, { agent: account.address, ...args });
  }

  /** Gives a person a thousand test dollars. Anyone may ask the desk for this. */
  async giveTestDollars(who, sender = this.people.company) {
    const desk = await LiveContract.at(this.deployment.desk, this.deployment.code.desk);
    return desk.call(sender, "give_test_dollars", { to: who.address });
  }

  /** The agent publishes the fingerprint and size of a sanctions list. Returns its number. */
  postList(list) {
    return this.asAgent("post_list", {
      name: list.name,
      entries: list.entries.length,
      fingerprint: fingerprint(textOf(list)),
      root: unhex(list.tree.root),
    });
  }

  /** An investor asks to be screened. Only a seal of the name goes to the ledger. */
  askScreening(who, seal) {
    return this.fund.call(who, "ask_screening", { investor: who.address, name: seal });
  }

  /**
   * Sends proofs that a sealed name is on none of the lists, by the numbers of the lists.
   * Nobody signs for a proof, so anyone can send it.
   */
  sendProofs(wallet, proofs, sender = this.people.company) {
    return this.fund.call(sender, "prove_name", { wallet: wallet.address, proofs });
  }

  /**
   * The agent records that it screened a wallet. `file` is its private report. It holds the
   * investor's secret number, or its fingerprint would let others guess the name.
   */
  recordScreening(wallet, request, file, lists) {
    const evidence = fingerprint(file);
    return this.asAgent("recommend", { wallet: wallet.address, request, evidence, lists });
  }

  /** The officer lets the agent's key in for a day. It can recommend, and nothing else. */
  async appointAgent() {
    const { people, account, fund, agentKey } = this;
    const until = await latestLedger() + LEDGERS_IN_A_DAY;
    const appointed = await account.call(people.officer, "appoint", { fund: fund.address, agent: agentKey, until });
    this.rule = appointed.value;
    return appointed;
  }

  dismissAgent() {
    return this.account.call(this.people.officer, "dismiss", { fund: this.fund.address });
  }
}
