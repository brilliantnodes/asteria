// Investor accounts that open with a fingerprint or a face. The browser and the device do the
// signing. This file only asks them, and brings their answer into the form that the account's
// contract reads.
import { LiveContract } from "./contract.js";
import { hex, joined, unhex, xdr } from "./network.js";

const { ScVal } = xdr;
const CURVE_ORDER = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;
const NUMBER = 32;

const toNumber = (bytes) => BigInt(`0x${hex(bytes) || "0"}`);
const toBytes = (number) => unhex(number.toString(16).padStart(2 * NUMBER, "0"));

/** A device writes a signature as two numbers of any length. Stellar wants 32 bytes for each. */
export function plainSignature(der) {
  const bytes = new Uint8Array(der);
  const numberAt = (place) => {
    if (bytes[place] !== 0x02) throw new Error("The device gave a signature of an unknown kind.");
    const start = place + 2;
    const end = start + bytes[place + 1];
    return { value: toNumber(bytes.subarray(start, end)), end };
  };
  const r = numberAt(2);
  const s = numberAt(r.end);
  // Every signature has a twin that is just as valid. Stellar takes only the lower one.
  const low = s.value > CURVE_ORDER / 2n ? CURVE_ORDER - s.value : s.value;
  return joined(toBytes(r.value), toBytes(low));
}

/** The last 65 bytes of the usual wrapping are the key itself. */
export const plainKey = (wrapped) => new Uint8Array(wrapped).slice(-65);

export const passkeysWork = () => Boolean(globalThis.PublicKeyCredential && navigator.credentials);

/** Windows can keep a passkey of the kind that Stellar checks on many PCs, but not on all of them. */
export const NO_READER = "Some Windows PCs offer only a phone or a security key here. Then scan the code with your phone, or take one of the other choices.";

const SAID = {
  NotAllowedError: "The device did not confirm it was you, or you closed its window. Nothing was signed.",
  NotSupportedError: "This device cannot make the kind of key that Stellar checks. Use your phone, or take one of the other choices.",
  InvalidStateError: "This device already opens the account. Choose another phone, tablet or security key.",
};
const said = (error) => (SAID[error.name] ? new Error(SAID[error.name]) : error);

const listed = ({ id }) => ({ type: "public-key", id: unhex(id) });

/**
 * Asks a device to make a passkey. Returns its public key and the number it goes by. A device
 * that holds one of the `known` passkeys is turned away, because a second key on it saves nothing.
 */
export async function newPasskey(name, known = []) {
  const credential = await navigator.credentials.create({
    publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      rp: { name },
      user: { id: crypto.getRandomValues(new Uint8Array(16)), name: `${name} investor`, displayName: `${name} investor` },
      pubKeyCredParams: [{ type: "public-key", alg: -7 }], // the curve secp256r1
      authenticatorSelection: { residentKey: "preferred", userVerification: "required" },
      excludeCredentials: known.map(listed),
    },
  }).catch((error) => { throw said(error); });
  return {
    id: hex(new Uint8Array(credential.rawId)),
    key: hex(plainKey(credential.response.getPublicKey())),
    kind: kindOf(credential),
  };
}

/** What sort of thing holds a passkey, as far as the browser tells. */
function kindOf({ authenticatorAttachment, response }) {
  if (authenticatorAttachment === "platform") return "This device";
  const ways = response.getTransports?.() ?? [];
  if (ways.includes("hybrid")) return "Phone or tablet";
  return ways.some((way) => ["usb", "nfc", "ble"].includes(way)) ? "Security key" : "Device";
}

/** A name for each passkey of an account. Two of the same kind get a number. */
export function deviceNames(passkeys) {
  const kinds = passkeys.map(({ kind }) => kind ?? "Device");
  const same = (i) => kinds.slice(0, i + 1).filter((kind) => kind === kinds[i]).length;
  return kinds.map((kind, i) => (kinds.filter((other) => other === kind).length > 1 ? `${kind} ${same(i)}` : kind));
}

const field = (key, val) => new xdr.ScMapEntry({ key: ScVal.scvSymbol(key), val });

/** What the account's contract takes as an approval. */
const approvalFrom = (key, { signature, authenticatorData, clientDataJSON }) => ({
  key: unhex(key),
  signed: {
    authenticator_data: new Uint8Array(authenticatorData),
    client_data: new Uint8Array(clientDataJSON),
    signature: plainSignature(signature),
  },
});

/** The same as the ledger writes it, for a signature that travels with a call. */
const onLedger = ({ key, signed }) => ScVal.scvMap([
  field("key", ScVal.scvBytes(key)),
  field("signed", ScVal.scvMap(Object.entries(signed).map(([name, value]) => field(name, ScVal.scvBytes(value))))),
]);

/** Asks one of the devices to approve something. It shows its own window and checks who is there. */
async function askDevice(passkeys, payload) {
  const { response, rawId } = await navigator.credentials.get({
    publicKey: {
      challenge: payload,
      allowCredentials: passkeys.map(listed),
      userVerification: "required",
    },
  }).catch((error) => { throw said(error); });
  const used = passkeys.find(({ id }) => id === hex(new Uint8Array(rawId)));
  return approvalFrom(used.key, response);
}

/**
 * The owner of a passkey account, who can sign with any of its devices. `payer` sends the transactions and pays the fees, and can do
 * nothing else in the account's name.
 */
export const passkeyPerson = (address, passkeys, payer, approve = async (payload) => onLedger(await askDevice(passkeys, payload))) =>
  ({ name: "You", address, passkeys, payer, approve });

/** Opens an account for a passkey. The payer sends the transaction, but gets no say in it. */
export async function openPasskeyAccount(deployment, passkey, payer, salt) {
  const account = await LiveContract.create(payer, deployment.code.passkeyAccount,
    { key: unhex(passkey.key) }, salt);
  return passkeyPerson(account.address, [passkey], payer);
}

const accountOf = (deployment, { address }) => LiveContract.at(address, deployment.code.passkeyAccount);

/** The new device's part: it makes a passkey and signs the account's invitation with it. */
export async function askToJoin(deployment, person, name) {
  const account = await accountOf(deployment, person);
  const invitation = await account.read("invitation");
  const passkey = await newPasskey(name, person.passkeys);
  return { passkey, joining: await askDevice([passkey], invitation) };
}

/** The other part: a device that opens the account already lets the new one in. */
export async function letIn(deployment, person, { passkey, joining }) {
  const account = await accountOf(deployment, person);
  const { hash } = await account.call(person, "add_passkey", { joining });
  return { hash, person: passkeyPerson(person.address, [...person.passkeys, passkey], person.payer) };
}

/** Removes a device. One that stays has to approve it, which also shows that it works. */
export async function removeDevice(deployment, person, lost) {
  const rest = person.passkeys.filter(({ id }) => id !== lost.id);
  const left = passkeyPerson(person.address, rest, person.payer);
  const account = await accountOf(deployment, person);
  const { hash } = await account.call(left, "remove_passkey", { key: unhex(lost.key) });
  return { hash, person: left };
}
