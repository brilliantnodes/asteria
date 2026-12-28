// Talking to Stellar's test network: people who sign, transactions, and reading.
import {
  Account, Address, Asset, Contract, hash, Horizon, Keypair, Networks, Operation, rpc,
  scValToNative, SorobanDataBuilder, StrKey, TransactionBuilder, xdr,
} from "@stellar/stellar-sdk";

export { Address, Asset, hash, Keypair, Operation, xdr };
export const NETWORK = Networks.TESTNET;
// A request that hangs gives up after a while, instead of keeping everybody waiting.
export const node = new rpc.Server("https://soroban-testnet.stellar.org", { timeout: 20_000 });
export const horizon = new Horizon.Server("https://horizon-testnet.stellar.org");
const FRIENDBOT = "https://friendbot.stellar.org";
const EXPLORER = "https://stellar.expert/explorer/testnet";

export const transactionPage = (id) => `${EXPLORER}/tx/${id}`;
export const contractPage = (id) => `${EXPLORER}/contract/${id}`;

/** One whole token, share or dollar. Every amount has seven decimals. */
export const UNIT = 10_000_000n;
export const isContract = (text) => StrKey.isValidContract(text);
export const isAddress = (text) => isContract(text) || StrKey.isValidEd25519PublicKey(text);
export const idOf = (asset) => asset.contractId(NETWORK);
export const fingerprint = (text) => hash(new TextEncoder().encode(text));
export const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
export const unhex = (text) => Uint8Array.from(text.match(/../g) ?? [], (pair) => parseInt(pair, 16));
export const unbase64 = (text) => Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0));
/** Several pieces of bytes, one after the other. */
export function joined(...parts) {
  const all = new Uint8Array(parts.reduce((sum, { length }) => sum + length, 0));
  let place = 0;
  for (const part of parts) {
    all.set(part, place);
    place += part.length;
  }
  return all;
}

/** A contract's address follows from who puts it on the network, and from a number of their choice. */
export const newSalt = () => Keypair.random().rawPublicKey();
export const addressMadeBy = (maker, salt) => StrKey.encodeContract(hash(xdr.HashIdPreimage.envelopeTypeContractId(
  new xdr.HashIdPreimageContractId({
    networkId: fingerprint(NETWORK),
    contractIdPreimage: xdr.ContractIdPreimage.contractIdPreimageFromAddress(
      new xdr.ContractIdPreimageFromAddress({ address: new Address(maker).toScAddress(), salt }),
    ),
  }),
).toXDR()));
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/**
 * Asks a node, and asks again if it is busy or does not answer. This is only for what may
 * safely happen twice: reading, trying out, and sending a transaction that is already signed.
 */
export async function ask(question) {
  for (let tries = 1; ; tries++) {
    try {
      return await question();
    } catch (error) {
      if (tries === 6) throw inWords(error);
      await sleep(1000 * tries);
    }
  }
}

/** Browsers and nodes each have their own words for a line that is dead. */
function inWords(error) {
  if (/fetch|network ?error|timeout|load failed/i.test(error.message)) {
    return new Error("Stellar's test network does not answer. Check the connection, and try again in a minute.", { cause: error });
  }
  // A busy node answers with a plain record, not with an error.
  return error instanceof Error ? error : new Error(error.message);
}

export const latestLedger = async () => (await ask(() => node.getLatestLedger())).sequence;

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
    const answer = await ask(() => fetch(`${FRIENDBOT}?addr=${address}`));
    if (answer.ok) return;
    if (attempt === 5) throw new Error(`The test network's faucet is busy (${answer.status}).`);
    await sleep(2000 * attempt);
  }
}

/** Whether an account is on the ledger. A node that does not answer is not a "no". */
export async function accountExists(address) {
  const accountId = Keypair.fromPublicKey(address).xdrAccountId();
  const key = xdr.LedgerKey.account(new xdr.LedgerKeyAccount({ accountId }));
  return (await ask(() => node.getLedgerEntries(key))).entries.length > 0;
}

/** The notes that an account keeps on the ledger under these names, or null if there is no such account. */
export async function notesOf(address, names) {
  const accountId = Keypair.fromPublicKey(address).xdrAccountId();
  const keys = names.map((dataName) => xdr.LedgerKey.data(new xdr.LedgerKeyData({ accountId, dataName })));
  const account = xdr.LedgerKey.account(new xdr.LedgerKeyAccount({ accountId }));
  const { entries } = await ask(() => node.getLedgerEntries(account, ...keys));
  if (entries.length === 0) return null;
  const notes = entries.filter(({ val }) => val.type === "data").map(({ val }) => val.data);
  return Object.fromEntries(notes.map(({ dataName, dataValue }) => [String(dataName), new TextDecoder().decode(dataValue.value)]));
}

// ---- Transactions ----

// Each account numbers its transactions, so one person's go one after the other.
const queues = new Map();
function inTurn(who, task) {
  const turn = (queues.get(who.address) ?? Promise.resolve()).then(task);
  queues.set(who.address, turn.catch(() => {}));
  return turn;
}

const VALID_FOR = 120; // seconds in which the ledger may still take a transaction
const builder = (account) =>
  new TransactionBuilder(account, { fee: "1000000", networkPassphrase: NETWORK }).setTimeout(VALID_FOR);

// The network's nodes are not always equally up to date, and an old account number makes a
// transaction fail. So the last number that reached the ledger is remembered here.
const lastNumbers = new Map();
let lastLedger = 0; // the newest ledger that holds a transaction sent from here
async function draft(who, operations) {
  const seen = await ask(() => node.getAccount(who.address));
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
  let sent = await ask(() => node.sendTransaction(signed));
  for (let i = 0; sent.status === "TRY_AGAIN_LATER" && i < 10; i++) {
    await sleep(2000);
    sent = await ask(() => node.sendTransaction(signed));
  }
  if (sent.status === "ERROR") {
    const why = sent.errorResult?.result.type;
    throw new Error(why === "txTooLate"
      ? "The signature came too late: a transaction is good for two minutes. Please try again."
      : `Stellar would not take the transaction: ${why ?? "it gave no reason"}.`);
  }
  // Giving up any sooner would invite a second try while the first can still go through.
  const giveUpAt = Date.now() + (VALID_FOR + 15) * 1000;
  for (let i = 0; Date.now() < giveUpAt; i++) {
    // A node can lose a transaction it accepted. Sending the same one again is harmless:
    // it has the same hash, so the ledger takes it only once.
    if (i % 12 === 11) await node.sendTransaction(signed).catch(() => {});
    // A question that got no answer is asked again: the transaction is already on its way.
    const result = await node.getTransaction(sent.hash).catch(() => ({ status: "NOT_FOUND" }));
    if (result.status !== "NOT_FOUND") {
      lastNumbers.set(who.address, BigInt(signed.sequence));
      lastLedger = Math.max(lastLedger, result.ledger);
      return { ...result, hash: sent.hash };
    }
    await sleep(700);
  }
  throw new Error(`No answer from the ledger. Before you try again, see whether it went through: ${transactionPage(sent.hash)}`);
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

/** Pays for ledger entries to stay for this many more ledgers. Anybody may do that for any entry. */
export const keepOnLedger = (who, entries, ledgers) => inTurn(who, async () => {
  const drafted = await draft(who, [Operation.extendFootprintTtl({ extendTo: ledgers })]);
  const asked = drafted.setSorobanData(new SorobanDataBuilder().setReadOnly(entries).build()).build();
  const trial = await simulate(asked);
  if (rpc.Api.isSimulationError(trial)) throw new Error(trial.error);
  const result = await send(who, rpc.assembleTransaction(asked, trial).build());
  if (result.status !== "SUCCESS") throw new Error(`Failed: ${transactionPage(result.hash)}`);
  return result;
});

/** The ledger entries of a contract itself, and of a piece of code. */
export const contractEntry = (address) => new Contract(address).getFootprint();
export const codeEntry = (codeHash) =>
  xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: unhex(codeHash) }));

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
    const trial = await ask(() => node.simulateTransaction(transaction, ...options));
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

/** The hash of the code a contract runs, as the ledger has it. Null if it has no code of its own. */
export const codeOf = (contract) => ask(() => node.getContractInstance(contract).then(
  ({ executable: { type, value } }) => (type === "contractExecutableWasm" ? hex(value.value) : null),
  (error) => {
    if (error.code === 404) return null;
    throw error;
  },
));

/** An address's balance of a Stellar asset. Zero if it does not accept the asset yet. */
export const balanceOf = (asset, address) =>
  readRaw(asset, "balance", new Address(address).toScVal()).then(scValToNative, () => 0n);

const onFeed = (symbol) => xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Other"), xdr.ScVal.scvSymbol(symbol)]);

/** The latest price from a SEP-40 feed such as Reflector, or null if it has none. */
export async function feedPrice(feed, symbol) {
  return scValToNative(await readRaw(feed, "lastprice", onFeed(symbol))) ?? null;
}

/** The price a feed had at one moment, or null. Reflector keeps the last day. */
export async function feedPriceAt(feed, symbol, seconds) {
  return scValToNative(await readRaw(feed, "price", onFeed(symbol), xdr.ScVal.scvU64(BigInt(seconds)))) ?? null;
}

/** Whether a feed's answer counts at this moment, by the same rule as in the fund. */
export const isFresh = (found, maxAge, now) =>
  Boolean(found) && found.price > 0n && Math.abs(Number(found.timestamp) - now) <= Number(maxAge);

/** A map keyed by addresses, in the byte order that Stellar insists on. */
export const byAddress = (entries) => new Map(entries.sort(([a], [b]) => {
  const [x, y] = [a, b].map((address) => hex(new Address(address).toBuffer()));
  return x < y ? -1 : 1;
}));
