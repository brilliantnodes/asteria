// Talking to Stellar's testnet: people, contracts, calls, and refused calls on the record.
//
// Every key here is made in memory for one run, holds only free test money, and is never
// printed or saved.
import { readFileSync } from "node:fs";
import {
  Address, Asset, Contract, contract, hash, Keypair, nativeToScVal, Networks, Operation, rpc,
  scValToNative, TransactionBuilder, xdr,
} from "@stellar/stellar-sdk";

export { Asset, Operation };
export const NETWORK = Networks.TESTNET;
export const explorer = (id) => `https://stellar.expert/explorer/testnet/tx/${id}`;
export const node = new rpc.Server("https://soroban-testnet.stellar.org");
const FRIENDBOT = "https://friendbot.stellar.org";
const { Spec } = contract;

const textOf = (xdrString) => new TextDecoder().decode(xdrString.bytes);
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/** Makes a person with free test XLM for fees. */
export async function person(name) {
  const key = Keypair.random();
  for (let attempt = 1; ; attempt++) {
    const answer = await fetch(`${FRIENDBOT}?addr=${key.publicKey()}`);
    if (answer.ok) return { name, key, address: key.publicKey() };
    if (attempt === 5) throw new Error(`friendbot said ${answer.status} for ${name}`);
    await sleep(2000 * attempt);
  }
}

async function draft(who, ...operations) {
  const account = await node.getAccount(who.address);
  const builder = new TransactionBuilder(account, { fee: "10000000", networkPassphrase: NETWORK });
  for (const operation of operations) builder.addOperation(operation);
  return builder.setTimeout(120);
}

/** Signs, sends and waits. Returns the final result, whether it succeeded or failed. */
async function send(who, transaction) {
  transaction.sign(who.key);
  let sent = await node.sendTransaction(transaction);
  for (let i = 0; sent.status === "TRY_AGAIN_LATER" && i < 10; i++) {
    await sleep(2000);
    sent = await node.sendTransaction(transaction);
  }
  if (sent.status === "ERROR") {
    throw new Error(`rejected before a ledger: ${sent.errorResult?.toXDR("base64")}`);
  }
  for (let i = 0; i < 60; i++) {
    const result = await node.getTransaction(sent.hash);
    if (result.status !== "NOT_FOUND") return { ...result, hash: sent.hash };
    await sleep(1000);
  }
  throw new Error(`no answer for ${sent.hash}`);
}

/** Sends operations that must succeed. A contract call has to be alone in its transaction. */
export async function act(who, ...operations) {
  let transaction = (await draft(who, ...operations)).build();
  if (operations[0].body.type === "invokeHostFunction") {
    transaction = await prepare(transaction);
  }
  const result = await send(who, transaction);
  if (result.status !== "SUCCESS") {
    throw new Error(`failed: ${explorer(result.hash)}`);
  }
  return result;
}

/** Sends a classic operation that must fail on the ledger. */
export async function refusedByStellar(who, operation) {
  const result = await send(who, (await draft(who, operation)).build());
  if (result.status !== "FAILED") throw new Error("this should have been refused");
  const { tr } = result.resultXdr.result.results[0];
  return { why: tr[`${tr.type}Result`].type, hash: result.hash };
}

async function prepare(transaction) {
  const trial = await node.simulateTransaction(transaction);
  if (rpc.Api.isSimulationError(trial)) throw new Error(trial.error);
  return rpc.assembleTransaction(transaction, trial).build();
}

async function readRaw(who, address, name, ...args) {
  const operation = new Contract(address).call(name, ...args);
  const trial = await node.simulateTransaction((await draft(who, operation)).build());
  if (rpc.Api.isSimulationError(trial)) throw new Error(trial.error);
  return trial.result.retval;
}

/**
 * Reads what each of these addresses did, puts it in order, and works out the seal on the
 * history again. It matches the fund's own seal only if no step is missing or changed.
 */
export async function checkHistory(who, fund, addresses) {
  const steps = [];
  for (const address of addresses) {
    for (let first = 1; ; first += 20) {
      const page = (await readRaw(who, fund, "trail",
        new Address(address).toScVal(), xdr.ScVal.scvU32(first))).vec ?? [];
      steps.push(...page.map((value) => ({ value, place: scValToNative(value).place })));
      if (page.length < 20) break;
    }
  }
  steps.sort((a, b) => a.place - b.place);
  const seal = steps.reduce(
    (before, { value }) => hash(Buffer.concat([before, value.toXDR()])),
    Buffer.alloc(32),
  );
  return { count: steps.length, seal: Buffer.from(seal).toString("hex") };
}

/** An address's balance of a Stellar asset. */
export const balanceOf = async (who, asset, address) =>
  scValToNative(await readRaw(who, asset, "balance", new Address(address).toScVal()));

/** The latest price from a SEP-40 feed such as Reflector. */
export async function feedPrice(who, feed, symbol) {
  const asset = xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Other"), xdr.ScVal.scvSymbol(symbol)]);
  const found = scValToNative(await readRaw(who, feed, "lastprice", asset));
  if (!found) throw new Error(`the feed has no price for ${symbol}`);
  return found.price;
}

/** A map keyed by addresses, in the byte order that Stellar insists on. */
export const byAddress = (entries) => new Map(entries.sort(([a], [b]) =>
  Buffer.compare(new Address(a).toBuffer(), new Address(b).toBuffer())));

/** Creates test money. Only the asset's issuer can do this. */
export const mintTo = (issuer, asset, address, amount) => act(issuer, new Contract(asset).call(
  "mint", new Address(address).toScVal(), nativeToScVal(amount, { type: "i128" }),
));

/** A contract together with its interface, so calls can use plain JavaScript values. */
export class Deployed {
  constructor(address, spec) {
    Object.assign(this, { address, spec, errors: errorNames(spec) });
  }

  static async upload(who, file) {
    const wasm = readFileSync(file);
    await act(who, Operation.uploadContractWasm({ wasm }));
    return { hash: hash(wasm), spec: await Spec.fromWasm(wasm) };
  }

  static async create(who, code, args = {}) {
    const constructorArgs = code.spec
      .funcs().some((f) => textOf(f.name) === "__constructor")
      ? code.spec.funcArgsToScVals("__constructor", args)
      : [];
    const result = await act(who, Operation.createCustomContract({
      address: new Address(who.address),
      wasmHash: code.hash,
      constructorArgs,
      salt: Keypair.random().rawPublicKey(),
    }));
    return new Deployed(Address.fromScVal(result.returnValue).toString(), code.spec);
  }

  args(name, args) {
    return this.spec.funcArgsToScVals(name, args);
  }

  operation(name, args) {
    return new Contract(this.address).call(name, ...this.args(name, args));
  }

  /** Makes a call that must succeed. Returns its value and transaction hash. */
  async call(who, name, args = {}) {
    try {
      const result = await act(who, this.operation(name, args));
      const value = this.spec.funcResToNative(name, result.returnValue);
      return { value: value?.unwrap ? value.unwrap() : value, hash: result.hash };
    } catch (error) {
      throw new Error(`${who.name} calling ${name}: ${this.explain(error.message)}`);
    }
  }

  /** Reads without a transaction. */
  async read(who, name, args = {}) {
    const trial = await node.simulateTransaction(
      (await draft(who, this.operation(name, args))).build(),
    );
    if (rpc.Api.isSimulationError(trial)) throw new Error(this.explain(trial.error));
    const value = this.spec.funcResToNative(name, trial.result.retval);
    return value?.unwrap ? value.unwrap() : value;
  }

  /**
   * Makes a call that must be refused, and puts the refusal on the ledger.
   *
   * Wallets normally stop such a call. Here it is sent anyway, so that the network itself
   * records the failure under its own transaction hash.
   */
  async refused(who, name, args, witness) {
    const operation = this.operation(name, args);
    const direct = await node.simulateTransaction((await draft(who, operation)).build());
    if (!rpc.Api.isSimulationError(direct)) throw new Error(`${name} was not refused`);

    const trial = await node.simulateTransaction(
      (await draft(who, new Contract(witness.address).call(
        "is_refused",
        new Address(this.address).toScVal(),
        xdr.ScVal.scvSymbol(name),
        xdr.ScVal.scvVec(this.args(name, args)),
      ))).build(),
      undefined,
      "record_allow_nonroot",
    );
    if (rpc.Api.isSimulationError(trial)) throw new Error(trial.error);
    if (trial.result.retval.b !== true) throw new Error("the witness saw no refusal");

    const call = operation.body.invokeHostFunctionOp.hostFunction;
    const resources = trial.transactionData.build().resources;
    const data = trial.transactionData
      .setResources(resources.instructions + 5_000_000, resources.diskReadBytes + 20_000, 20_000)
      .setResourceFee(8_000_000n)
      .build();
    const transaction = (await draft(
      who,
      Operation.invokeHostFunction({ func: call, auth: [signedBySender(call.invokeContract)] }),
    )).setSorobanData(data).build();
    const result = await send(who, transaction);
    if (result.status !== "FAILED") throw new Error(`${name} went through`);
    return { why: this.reason(result), hash: result.hash };
  }

  /** The reason recorded with a failed transaction, by name if it is one of ours. */
  reason(result) {
    for (const event of result.diagnosticEventsXdr ?? []) {
      const failed = event.event.body.v0.topics.find((topic) => topic.type === "scvError");
      if (failed) return this.nameOf(failed.error);
    }
    return "unknown";
  }

  nameOf(error) {
    if (error.type !== "sceContract") return `${error.type} ${error.code?.name}`;
    const number = error.contractCode;
    return `${this.errors[number] ?? "error"} (#${number})`;
  }

  explain(message) {
    return message.replace(/Error\(Contract, #(\d+)\)/, (found, n) =>
      this.errors[n] ? `${this.errors[n]} (#${n})` : found);
  }
}

function errorNames(spec) {
  try {
    return Object.fromEntries(spec.errorCases().map((c) => [c.value, textOf(c.name)]));
  } catch {
    return {};
  }
}

const invocation = (call) => new xdr.SorobanAuthorizedInvocation({
  function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(call),
  subInvocations: [],
});

/** The sender's signature on the transaction also covers this call. */
const signedBySender = (call) => new xdr.SorobanAuthorizationEntry({
  credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
  rootInvocation: invocation(call),
});

const field = (key, val) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(key), val });

/**
 * Makes a call in the name of the agent account, signed by the agent's own key.
 *
 * Two approvals go with it: the account's, which names the rule it relies on, and the
 * agent's, which covers the account's check of exactly this call.
 */
export async function callAsAgent(agent, account, rule, target, name, args) {
  const until = (await node.getLatestLedger()).sequence + 100;
  const nonce = xdr.Int64.fromString(String(Math.floor(Math.random() * 2 ** 52)));
  const operation = target.operation(name, args);
  const func = operation.body.invokeHostFunctionOp.hostFunction;
  const root = invocation(func.invokeContract);

  const payload = hash(xdr.HashIdPreimage.envelopeTypeSorobanAuthorization(
    new xdr.HashIdPreimageSorobanAuthorization({
      networkId: hash(Buffer.from(NETWORK)),
      nonce,
      signatureExpirationLedger: until,
      invocation: root,
    }),
  ).toXDR());
  const rules = xdr.ScVal.scvVec([xdr.ScVal.scvU32(rule)]);
  const check = new xdr.InvokeContractArgs({
    contractAddress: new Address(account.address).toScAddress(),
    functionName: "__check_auth",
    args: [xdr.ScVal.scvMap([
      field("account", new Address(account.address).toScVal()),
      field("context_rule_ids", rules),
      field("signature_payload", xdr.ScVal.scvBytes(payload)),
    ])],
  });
  const signer = xdr.ScVal.scvVec([
    xdr.ScVal.scvSymbol("Delegated"),
    new Address(agent.address).toScVal(),
  ]);
  const signature = xdr.ScVal.scvMap([
    field("context_rule_ids", rules),
    field("signers", xdr.ScVal.scvMap([
      new xdr.ScMapEntry({ key: signer, val: xdr.ScVal.scvBytes(Buffer.alloc(0)) }),
    ])),
  ]);
  const byAccount = new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(
      new xdr.SorobanAddressCredentials({
        address: new Address(account.address).toScAddress(),
        nonce,
        signatureExpirationLedger: until,
        signature,
      }),
    ),
    rootInvocation: root,
  });
  const auth = [byAccount, signedBySender(check)];
  const result = await act(agent, Operation.invokeHostFunction({ func, auth }));
  const value = target.spec.funcResToNative(name, result.returnValue);
  return { value: value?.unwrap ? value.unwrap() : value, hash: result.hash };
}
