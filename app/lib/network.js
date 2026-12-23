// Talking to Stellar's test network: people who sign, transactions, and reading.
import {
  Account, Address, Asset, Contract, hash, Horizon, Keypair, Networks, Operation, rpc,
  scValToNative, TransactionBuilder, xdr,
} from "@stellar/stellar-sdk";

export { Address, Asset, hash, Keypair, Operation, xdr };
export const NETWORK = Networks.TESTNET;
export const node = new rpc.Server("https://soroban-testnet.stellar.org");
export const horizon = new Horizon.Server("https://horizon-testnet.stellar.org");
const FRIENDBOT = "https://friendbot.stellar.org";
const EXPLORER = "https://stellar.expert/explorer/testnet";

export const transactionPage = (id) => `${EXPLORER}/tx/${id}`;
export const contractPage = (id) => `${EXPLORER}/contract/${id}`;
export const accountPage = (id) => `${EXPLORER}/account/${id}`;

/** One whole token, share or dollar. Every amount has seven decimals. */
export const UNIT = 10_000_000n;
export const idOf = (asset) => asset.contractId(NETWORK);
export const fingerprint = (text) => hash(new TextEncoder().encode(text));
export const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

// ---- People ----

/**
 * Someone who can sign. `sign` gets a transaction and returns it signed, so a key made
 * here and a wallet in the browser work the same way.
 */
export const personWithKey = (name, key = Keypair.random()) => ({
  name,
  key,
  address: key.publicKey(),
  sign: async (transaction) => {
    transaction.sign(key);
    return transaction;
  },
});

/** Asks the test network's faucet for free XLM, which pays the fees. */
export async function fundWithTestXlm(address) {
  for (let attempt = 1; ; attempt++) {
    const answer = await fetch(`${FRIENDBOT}?addr=${address}`);
    if (answer.ok) return;
    if (attempt === 5) throw new Error(`The test network's faucet is busy (${answer.status}).`);
    await sleep(2000 * attempt);
  }
}

export const accountExists = (address) => node.getAccount(address).then(() => true, () => false);

// ---- Transactions ----

// Each account numbers its transactions, so one person's go one after the other.
const queues = new Map();
function inTurn(who, task) {
  const turn = (queues.get(who.address) ?? Promise.resolve()).then(task);
  queues.set(who.address, turn.catch(() => {}));
  return turn;
}

const builder = (account) =>
  new TransactionBuilder(account, { fee: "1000000", networkPassphrase: NETWORK }).setTimeout(120);

// The network's nodes are not always equally up to date, and an old account number makes a
// transaction fail. So the last number that reached the ledger is remembered here.
const lastNumbers = new Map();
let lastLedger = 0; // the newest ledger that holds a transaction sent from here
async function draft(who, operations) {
  const seen = await node.getAccount(who.address);
  const last = lastNumbers.get(who.address) ?? 0n;
  const number = BigInt(seen.sequenceNumber()) < last ? last : seen.sequenceNumber();
  const started = builder(new Account(who.address, String(number)));
  for (const operation of operations) started.addOperation(operation);
  return started;
}

/** Signs, sends and waits. Returns the final result, whether it succeeded or failed. */
async function send(who, transaction, alsoSigning = []) {
  let signed = await who.sign(transaction);
  for (const other of alsoSigning) signed = await other.sign(signed);
  let sent = await node.sendTransaction(signed);
  for (let i = 0; sent.status === "TRY_AGAIN_LATER" && i < 10; i++) {
    await sleep(2000);
    sent = await node.sendTransaction(signed);
  }
  if (sent.status === "ERROR") {
    throw new Error(`Stellar would not take the transaction: ${sent.errorResult?.toXDR("base64")}`);
  }
  for (let i = 0; i < 90; i++) {
    const result = await node.getTransaction(sent.hash);
    if (result.status !== "NOT_FOUND") {
      lastNumbers.set(who.address, BigInt(signed.sequence));
      lastLedger = Math.max(lastLedger, result.ledger);
      return { ...result, hash: sent.hash };
    }
    await sleep(700);
  }
  throw new Error(`No answer from the ledger for transaction ${sent.hash}`);
}

const isContractCall = (operation) => operation.body.type === "invokeHostFunction";

/** Sends operations that must succeed. A contract call has to be alone in its transaction. */
export const act = (who, operations, alsoSigning) => inTurn(who, async () => {
  const list = [operations].flat();
  // Somebody else's transaction can come between the trial and the ledger. A failed one
  // changes nothing, so it is worked out afresh and sent once more.
  const first = await attempt(who, list, alsoSigning);
  const result = first.status === "SUCCESS" ? first : await attempt(who, list, alsoSigning);
  if (result.status !== "SUCCESS") throw new Error(`Failed: ${transactionPage(result.hash)}`);
  return result;
});

async function attempt(who, list, alsoSigning) {
  let transaction = (await draft(who, list)).build();
  if (isContractCall(list[0])) {
    const trial = await simulate(transaction);
    if (rpc.Api.isSimulationError(trial)) throw new Error(trial.error);
    transaction = rpc.assembleTransaction(transaction, trial).build();
  }
  return send(who, transaction, alsoSigning);
}

/** Sends an operation with resources worked out beforehand, and reports how it ended. */
export const sendAsIs = (who, operation, sorobanData) => inTurn(who, async () => {
  const drafted = await draft(who, [operation]);
  if (sorobanData) drafted.setSorobanData(sorobanData);
  return send(who, drafted.build());
});

/**
 * Sends a plain Stellar payment that has to fail, and returns Stellar's own reason. No
 * contract runs here: the network itself protects the share asset.
 */
export async function refusedPayment(who, { to, asset, amount }) {
  const result = await sendAsIs(who, Operation.payment({ destination: to, asset, amount }));
  if (result.status !== "FAILED") throw new Error("This payment should have been refused.");
  const { tr } = result.resultXdr.result.results[0];
  return { hash: result.hash, name: tr[`${tr.type}Result`].type };
}

// ---- Reading ----

/** Tries a transaction out, on a node that already knows everything sent from here. */
async function simulate(transaction, ...options) {
  for (let tries = 0; ; tries++) {
    const trial = await node.simulateTransaction(transaction, ...options);
    if (trial.latestLedger >= lastLedger || tries === 20) return trial;
    await sleep(700);
  }
}

/** Reading needs no signature, so any well-formed account will do as the sender. */
const NOBODY = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";
const asSender = (address, operation) =>
  builder(new Account(address ?? NOBODY, "0")).addOperation(operation).build();

/** Runs a call without sending it. `address` is the account that would send it. */
export const tryOut = (operation, address, mode) =>
  simulate(asSender(address, operation), undefined, mode);

export async function readRaw(contract, name, ...args) {
  const trial = await tryOut(new Contract(contract).call(name, ...args));
  if (rpc.Api.isSimulationError(trial)) throw new Error(trial.error);
  return trial.result.retval;
}

export const isRefusal = rpc.Api.isSimulationError;

/** An address's balance of a Stellar asset. Zero if it does not accept the asset yet. */
export const balanceOf = (asset, address) =>
  readRaw(asset, "balance", new Address(address).toScVal()).then(scValToNative, () => 0n);

/** The latest price from a SEP-40 feed such as Reflector, or null if it has none. */
export async function feedPrice(feed, symbol) {
  const asset = xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Other"), xdr.ScVal.scvSymbol(symbol)]);
  return scValToNative(await readRaw(feed, "lastprice", asset)) ?? null;
}

/** A map keyed by addresses, in the byte order that Stellar insists on. */
export const byAddress = (entries) => new Map(entries.sort(([a], [b]) => {
  const [x, y] = [a, b].map((address) => hex(new Address(address).toBuffer()));
  return x < y ? -1 : 1;
}));
