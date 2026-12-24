// Opens a practice fund with everybody it needs: five people who run it, investors, and a
// management company. Every key is made here, holds only free test money, and is the
// caller's to keep or forget.
import { callAsAgent } from "./agent.js";
import { LiveContract } from "./contract.js";
import { textOf } from "./lists.js";
import {
  act, Asset, fingerprint, fundWithTestXlm, idOf, latestLedger, Operation, personWithKey, UNIT, unhex,
} from "./network.js";

/** The seats at the table. The agent's key works only through the agent account. */
export const SEATS = ["manager", "administrator", "reviewer", "officer", "agent"];
const OTHERS = ["issuer", "company", "auditor"];
const DAY = 86_400n;
/** A feed price older than this many seconds does not count. */
export const PRICE_MAX_AGE = 900n;
const LEDGERS_IN_A_DAY = 17_280;

const termsFor = (deployment, { name, currency, share, people, terms }) => ({
  name,
  currency: deployment.dollars[currency].token,
  share: idOf(share),
  feed: deployment.feed,
  desk: deployment.desk,
  assets: deployment.assets.map(({ token, symbol, others = [] }) => ({ token, symbol, others })),
  name_check: deployment.nameCheck,
  payees: [people.auditor.address],
  fee_payee: people.company.address,
  required_lists: ["OFAC", "UN"],
  first_price: 10n * UNIT,
  min_subscription: 10n * UNIT,
  period: 600n,
  min_period: 0n, // practice cannot wait; a real fund would
  tolerance_bps: 100,
  price_max_age: PRICE_MAX_AGE,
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
  stall: 7n * DAY,
  key_notice: 600n,
  ...terms,
});

/**
 * Opens a fund and gives the agent its limited key. `investors` are names of people to
 * make as well, and `terms` replace the practice terms above. `report` hears about each
 * step and, where there is one, its transaction.
 */
export async function openHouse(deployment, {
  name, currency = "TUSD", investors = [], terms = {}, report = () => {},
}) {
  const builder = personWithKey("builder");
  const people = Object.fromEntries(
    [...SEATS, ...OTHERS, ...investors].map((who) => [who, personWithKey(who)]),
  );
  const { issuer, officer, agent } = people;
  const dollar = new Asset(currency, deployment.dollars[currency].issuer);
  const share = new Asset("SHARE", issuer.address);

  report("Making the people who run the fund");
  await fundWithTestXlm(builder.address);
  const paid = ["company", "auditor", ...investors].map((who) => people[who]);
  await act(builder, [
    ...Object.values(people).map(({ address }) =>
      Operation.createAccount({ destination: address, startingBalance: "300" })),
    // Holders of the share need approval, and approval can be withdrawn.
    Operation.setOptions({ source: issuer.address, setFlags: 1 | 2 }),
    ...paid.map(({ address }) => Operation.changeTrust({ source: address, asset: dollar })),
  ], [issuer, ...paid]);

  report("Creating the share and the agent's account");
  const [account] = await Promise.all([
    LiveContract.create(officer, deployment.code.agentAccount, {
      officer: officer.address, limit: deployment.recommendOnly,
    }),
    act(builder, Operation.createStellarAssetContract({ asset: share })),
  ]);

  const registry = await LiveContract.at(deployment.registry, deployment.code.registry);
  const roles = Object.fromEntries(SEATS.map((seat) => [seat, people[seat].address]));
  const opened = await registry.call(issuer, "open_fund", {
    issuer: issuer.address,
    terms: termsFor(deployment, { name, currency, share, people, terms }),
    roles: { ...roles, agent: account.address },
  });
  report("The registry opens the fund", opened.hash);

  const until = await latestLedger() + LEDGERS_IN_A_DAY;
  const [locked, appointed] = await Promise.all([
    act(issuer, Operation.setOptions({ masterWeight: 0 })),
    account.call(officer, "appoint", { fund: opened.value, agent: agent.address, until }),
  ]);
  report("The share issuer locks its account for good", locked.hash);
  report("The officer gives the agent a key that can only recommend", appointed.hash);

  return new House(deployment, {
    currency,
    share: { code: share.code, issuer: issuer.address },
    fund: await LiveContract.at(opened.value, deployment.code.fund),
    account,
    rule: appointed.value,
    people,
  });
}

/** A fund together with the keys of the people who run it. */
export class House {
  constructor(deployment, { currency, share, fund, account, rule, people }) {
    Object.assign(this, { deployment, currency, fund, account, rule, people });
    this.share = new Asset(share.code, share.issuer);
    this.dollar = new Asset(currency, deployment.dollars[currency].issuer);
  }

  /** Makes a call. If the fund refuses, the refusal goes on the ledger. */
  attempt(who, name, args) {
    return this.fund.attempt(who, name, args, this.deployment.witness);
  }

  /** Makes a call through the agent account, with the agent's key. */
  asAgent(name, args) {
    const { people, account, rule, fund } = this;
    return callAsAgent(people.agent, account, rule, fund, name, { agent: account.address, ...args });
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

  dismissAgent() {
    return this.account.call(this.people.officer, "dismiss", { fund: this.fund.address });
  }
}
