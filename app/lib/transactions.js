// The transactions behind a fund's history, for anybody who reads it. The contract keeps every
// step that worked. What it refused is only in Stellar's own records, as failed transactions.
import { scValToNative } from "@stellar/stellar-sdk";
import { Address, ask, Asset, horizon, idOf, isContract, node, xdr } from "./network.js";

const PAGE = 200;

/**
 * Finds the transaction of each step, and every call that the fund or the share refused to the
 * people of this fund. `view` is what `readFund` gives.
 */
export async function readTransactions(fund, view) {
  const { steps, roles, terms } = view;
  const people = [
    ...Object.values(roles), terms.fee_payee, ...terms.payees,
    ...steps.flatMap(({ who, wallet }) => [who, wallet]),
  ];
  const opened = Math.min(...steps.map(({ at }) => Number(at)));
  const theirs = await sentByAll(people, opened);
  // The agent's own key is named only where the officer gives it to the agent account.
  const keys = theirs.map(({ call }) => call)
    .filter(({ contract, name }) => contract === roles.agent && name === "appoint")
    .map(({ args }) => Address.fromScVal(args[1]).toString());
  const byAgent = await sentByAll(keys.filter((key) => !people.includes(key)), opened);
  const own = [...theirs, ...byAgent.map((sent) => ({ ...sent, who: roles.agent }))];
  const isOurs = ({ call }) => call.contract === fund.address || call.token === terms.share;
  const refused = own.filter((sent) => !sent.worked && isOurs(sent));
  const refusals = await Promise.all(refused.map((sent) => reasonOf(fund, sent)));
  return {
    links: linksOf(steps, own.filter(({ worked, call }) => worked && call.contract === fund.address)),
    refusals: refusals.filter(Boolean),
  };
}

async function sentByAll(people, since) {
  // An account that is a contract sends nothing itself.
  const senders = [...new Set(people)].filter((address) => address && !isContract(address));
  return (await Promise.all(senders.map((address) => sentBy(address, since)))).flat();
}

async function sentBy(address, since) {
  const sent = [];
  let page = await ask(() => horizon.transactions().forAccount(address).includeFailed(true).order("desc").limit(PAGE).call());
  for (;;) {
    for (const one of page.records) {
      const at = Date.parse(one.created_at) / 1000;
      // The account is also in transactions that others sent.
      if (at >= since && one.source_account === address) {
        sent.push({ at, who: address, hash: one.hash, worked: one.successful, call: callIn(one.envelope_xdr), result: one.result_xdr });
      }
    }
    const last = page.records.at(-1);
    if (page.records.length < PAGE || Date.parse(last.created_at) / 1000 < since) return sent;
    const before = page;
    page = await ask(() => before.next());
  }
}

/** What a transaction asks for: a call to a contract, or a payment of some asset. */
export function callIn(envelope) {
  const { tx } = xdr.TransactionEnvelope.fromXDR(envelope, "base64").value;
  const body = tx.operations?.[0]?.body;
  if (body?.type === "invokeHostFunction") {
    const { hostFunction } = body.invokeHostFunctionOp;
    if (hostFunction.type !== "hostFunctionTypeInvokeContract") return {};
    const { contractAddress, functionName, args } = hostFunction.invokeContract;
    return { contract: Address.fromScAddress(contractAddress).toString(), name: String(functionName), args };
  }
  return body?.type === "payment" ? { token: idOf(Asset.fromOperation(body.paymentOp.asset)) } : {};
}

/** Joins steps and transactions of the same second, but only where there is no doubt. */
export function linksOf(steps, calls) {
  const links = new Map();
  for (const { place, at, who } of steps) {
    const then = calls.filter((call) => call.at === Number(at));
    const theirs = then.length > 1 ? then.filter((call) => call.who === who) : then;
    if (theirs.length === 1) links.set(place, theirs[0].hash);
  }
  return links;
}

/** The refusal in the contract's own words, or null if the call failed for another reason. */
async function reasonOf(fund, { at, who, hash, call, result }) {
  if (call.token) {
    const { value: [operation] } = xdr.TransactionResult.fromXDR(result, "base64").result;
    const name = operation?.tr?.paymentResult?.type;
    return name ? { at, who, hash, why: `Stellar itself stopped this transfer of a share: ${name}.` } : null;
  }
  const { status, diagnosticEventsXdr: events = [] } = await ask(() => node.getTransaction(hash));
  if (status === "NOT_FOUND" || events.length === 0) {
    return { at, who, hash, why: `The call ${call.name} was refused. Stellar's nodes keep the reason for seven days, and those are over.` };
  }
  const error = events.flatMap(({ event }) => event.body.value.topics).find(({ type }) => type === "scvError")?.error;
  if (error?.type !== "sceContract") return null;
  const { code, reason, why } = fund.explain(`HostError: Error(Contract, #${error.contractCode})`);
  return { at, who, hash, code, reason, why };
}
