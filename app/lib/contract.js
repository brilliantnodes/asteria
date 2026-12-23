// A contract on the network together with its interface, so that calls take and return plain
// JavaScript values, and a refused call ends up on the ledger with its reason.
import { Contract, contract, nativeToScVal, Operation, xdr } from "@stellar/stellar-sdk";
import {
  act, Address, ask, hash, isRefusal, Keypair, node, sendAsIs, tryOut,
} from "./network.js";

const { Spec } = contract;
const textOf = (xdrString) => new TextDecoder().decode(xdrString.bytes);
const plain = (value) => (value?.unwrap ? value.unwrap() : value);

/** What Stellar's own asset contract means when it refuses. */
const TOKEN_REFUSALS = {
  10: "The wallet does not have that much.",
  11: "This wallet may not hold the asset at the moment.",
  13: "The wallet does not accept this asset yet.",
};

/** A call that was refused. `hash` is the failed transaction, once it is on the ledger. */
export class Refusal extends Error {
  constructor({ code, name, why, hash }) {
    super(why);
    Object.assign(this, { code, reason: name, why, hash });
  }
}

const interfaces = new Map();
/** Reads a contract's interface from its code on the network, once. */
const interfaceOf = (codeHash) => {
  if (!interfaces.has(codeHash)) {
    const bytes = Uint8Array.from(codeHash.match(/../g), (pair) => parseInt(pair, 16));
    const reading = ask(() => node.getContractWasmByHash(bytes)).then((wasm) => Spec.fromWasm(wasm));
    interfaces.set(codeHash, reading);
    reading.catch(() => interfaces.delete(codeHash)); // so that the next try can succeed
  }
  return interfaces.get(codeHash);
};

export class LiveContract {
  constructor(address, spec) {
    Object.assign(this, { address, spec, refusals: refusalsIn(spec) });
  }

  static at = async (address, codeHash) => new LiveContract(address, await interfaceOf(codeHash));

  /** Puts a new contract on the network, made from code that is already there. */
  static async create(who, codeHash, args = {}) {
    const spec = await interfaceOf(codeHash);
    const hasConstructor = spec.funcs().some((f) => textOf(f.name) === "__constructor");
    const result = await act(who, Operation.createCustomContract({
      address: new Address(who.address),
      wasmHash: Uint8Array.from(codeHash.match(/../g), (pair) => parseInt(pair, 16)),
      constructorArgs: hasConstructor ? spec.funcArgsToScVals("__constructor", args) : [],
      salt: Keypair.random().rawPublicKey(),
    }));
    return new LiveContract(Address.fromScVal(result.returnValue).toString(), spec);
  }

  operation(name, args) {
    return new Contract(this.address).call(name, ...this.spec.funcArgsToScVals(name, args));
  }

  result(name, value) {
    return plain(this.spec.funcResToNative(name, value));
  }

  /** Reads without a transaction or a signature. */
  async read(name, args = {}) {
    const trial = await tryOut(this.operation(name, args));
    if (isRefusal(trial)) throw this.explain(trial.error);
    return this.result(name, trial.result.retval);
  }

  /** Makes a call. Returns its value and transaction, or throws a Refusal. */
  async call(who, name, args = {}) {
    const operation = this.operation(name, args);
    const trial = await tryOut(operation, who.address);
    if (isRefusal(trial)) throw this.explain(trial.error);
    const { returnValue, hash: id } = await act(who, operation);
    return { value: this.result(name, returnValue), hash: id };
  }

  /**
   * Makes a call, and if it is refused, puts the refusal on the ledger.
   *
   * Wallets normally stop such a call. Here it is sent anyway, so that the network itself
   * records the failure under its own transaction hash.
   */
  async attempt(who, name, args, witness) {
    try {
      return await this.call(who, name, args);
    } catch (refusal) {
      if (!(refusal instanceof Refusal) || !refusal.code) throw refusal;
      return { refusal: await this.#putOnRecord(who, name, args, witness, refusal) };
    }
  }

  async #putOnRecord(who, name, args, witness, expected) {
    const operation = this.operation(name, args);
    const { invokeContract } = operation.body.invokeHostFunctionOp.hostFunction;
    // The witness catches the refusal, so the node lists the entries that the call touches.
    const trial = await tryOut(
      new Contract(witness).call(
        "is_refused",
        new Address(this.address).toScVal(),
        xdr.ScVal.scvSymbol(name),
        xdr.ScVal.scvVec(invokeContract.args),
      ),
      who.address,
      "record_allow_nonroot",
    );
    if (isRefusal(trial) || trial.result.retval.b !== true) throw expected;
    const { instructions, diskReadBytes } = trial.transactionData.build().resources;
    const data = trial.transactionData
      .setResources(instructions + 5_000_000, diskReadBytes + 20_000, 20_000)
      .setResourceFee(8_000_000n)
      .build();
    const call = Operation.invokeHostFunction({
      func: operation.body.invokeHostFunctionOp.hostFunction,
      auth: [signedBySender(invokeContract)],
    });
    const result = await sendAsIs(who, call, data);
    if (result.status !== "FAILED") throw new Error(`${name} went through after all.`);
    return new Refusal({ ...expected, name: expected.reason, why: expected.why, hash: result.hash });
  }

  /** Turns a simulation error into the contract's own words. */
  explain(error) {
    const own = /^HostError: Error\(Contract, #(\d+)\)/.exec(error);
    if (own) {
      const { name, why } = this.refusals[own[1]] ?? { name: "Refused", why: "The contract refused." };
      return new Refusal({ code: Number(own[1]), name, why });
    }
    const token = /Error\(Contract, #(\d+)\)/.exec(error);
    const why = token && TOKEN_REFUSALS[token[1]];
    return why ? new Refusal({ name: "Stellar", why }) : new Error(error.split("\n")[0]);
  }
}

/** The contract's own list of refusals, with the sentence written above each in its code. */
function refusalsIn(spec) {
  try {
    return Object.fromEntries(spec.errorCases().map((found) => [
      found.value,
      { name: textOf(found.name), why: textOf(found.doc).replace(/\s+/g, " ").trim() },
    ]));
  } catch {
    return {}; // a contract without refusals of its own
  }
}

export const uploadCode = async (who, wasm) => {
  await act(who, Operation.uploadContractWasm({ wasm }));
  return hash(wasm);
};

/** A call to Stellar's own asset contract. */
export const callAsset = (who, asset, name, ...args) => act(who, new Contract(asset).call(
  name,
  ...args.map((arg) => (typeof arg === "bigint"
    ? nativeToScVal(arg, { type: "i128" })
    : new Address(arg).toScVal())),
));

export const invocation = (call) => new xdr.SorobanAuthorizedInvocation({
  function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(call),
  subInvocations: [],
});

/** The sender's signature on the transaction also covers this call. */
export const signedBySender = (call) => new xdr.SorobanAuthorizationEntry({
  credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
  rootInvocation: invocation(call),
});
