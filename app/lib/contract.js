// A contract on the network together with its interface, so that calls take and return plain
// JavaScript values, and a refused call ends up on the ledger with its reason.
import { Contract, contract, nativeToScVal, Operation, xdr } from "@stellar/stellar-sdk";
import { approvalOf, sendApproved } from "./approval.js";
import {
  act, Address, ask, hash, hex, isRefusal, Keypair, node, sendAsIs, tryOut, unhex,
} from "./network.js";

const { Spec } = contract;
const textOf = (xdrString) => new TextDecoder().decode(xdrString.bytes);
const plain = (value) => (value?.unwrap ? value.unwrap() : value);

/**
 * What Stellar's own asset contract means when it refuses. The fund uses 14 and 15 as well, but
 * only while it is being opened, so from an open fund they are always Stellar's.
 */
const TOKEN_REFUSALS = {
  10: "The wallet does not have that much.",
  11: "This wallet may not hold the asset at the moment.",
  13: "The wallet does not accept this asset yet.",
  14: "The wallet has too little XLM to accept a new asset.",
  15: "The wallet holds too many assets to accept another one.",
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
    const reading = ask(() => node.getContractWasmByHash(unhex(codeHash))).then((wasm) => Spec.fromWasm(wasm));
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
      wasmHash: unhex(codeHash),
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
    // An account that is a contract cannot send, so its payer does, with its approval.
    const sender = who.approve ? who.payer : who;
    const trial = await tryOut(operation, sender.address);
    if (isRefusal(trial)) throw this.explain(trial.error);
    const { returnValue, hash: id } = who.approve
      ? await this.#callApproved(who, operation, trial.result.auth)
      : await act(who, operation);
    return { value: this.result(name, returnValue), hash: id };
  }

  /** Has the account approve what the trial says it must, and sends the call. */
  async #callApproved(who, operation, needed) {
    const { hostFunction } = operation.body.invokeHostFunctionOp;
    const wanted = hex(invocation(hostFunction.invokeContract).function.toXDR());
    const auth = [];
    for (const { credentials, rootInvocation } of needed) {
      // A node may name the account in an older or a newer form. Both hold the same address.
      const account = credentials.value?.address;
      const asked = account && Address.fromScAddress(account).toString();
      if (asked !== who.address) throw new Error("This call needs somebody else's approval.");
      // The node says what to approve. It has to be the call that was asked for.
      if (hex(rootInvocation.function.toXDR()) !== wanted) {
        throw new Error("The node asks for approval of another call.");
      }
      auth.push(await approvalOf(who.address, rootInvocation, who.approve));
    }
    return sendApproved(who.payer, hostFunction, auth);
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
      // A device is not asked to approve something that is bound to fail.
      if (who.approve) return { refusal };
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
    const code = Number(/Error\(Contract, #(\d+)\)/.exec(error)?.[1]);
    if (TOKEN_REFUSALS[code]) return new Refusal({ code, name: "Stellar", why: TOKEN_REFUSALS[code] });
    if (!error.startsWith(`HostError: Error(Contract, #${code})`)) return new Error(error.split("\n")[0]);
    const { name, why } = this.refusals[code] ?? { name: "Refused", why: "The contract refused." };
    return new Refusal({ code, name, why });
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

/** Tries to send an asset by its contract, as accounts that are contracts do. Returns the refusal. */
export async function refusedTransfer(from, to, asset, amount) {
  const operation = new Contract(asset).call("transfer",
    ...[from, to].map((address) => new Address(address).toScVal()), nativeToScVal(amount, { type: "i128" }));
  const trial = await tryOut(operation);
  if (!isRefusal(trial)) throw new Error("This payment should have been refused.");
  const code = /Error\(Contract, #(\d+)\)/.exec(trial.error)?.[1];
  return new Refusal({ name: "Stellar", why: TOKEN_REFUSALS[code] ?? "Stellar does not allow this payment." });
}

export const invocation = (call) => new xdr.SorobanAuthorizedInvocation({
  function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(call),
  subInvocations: [],
});

/** The sender's signature on the transaction also covers this call. */
export const signedBySender = (call) => new xdr.SorobanAuthorizationEntry({
  credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
  rootInvocation: invocation(call),
});
