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

const said = (error) => (error.name === "NotAllowedError"
  ? new Error("The device did not confirm it was you, or you closed its window. Nothing was signed.")
  : error);

/** Asks the device to make a passkey. Returns its public key and the number it goes by. */
export async function newPasskey(name) {
  const credential = await navigator.credentials.create({
    publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      rp: { name },
      user: { id: crypto.getRandomValues(new Uint8Array(16)), name: `${name} investor`, displayName: `${name} investor` },
      pubKeyCredParams: [{ type: "public-key", alg: -7 }], // the curve secp256r1
      authenticatorSelection: { residentKey: "preferred", userVerification: "required" },
    },
  }).catch((error) => { throw said(error); });
  return {
    id: hex(new Uint8Array(credential.rawId)),
    key: hex(plainKey(credential.response.getPublicKey())),
  };
}

const field = (key, val) => new xdr.ScMapEntry({ key: ScVal.scvSymbol(key), val });
const bytes = (value) => ScVal.scvBytes(new Uint8Array(value));

/** What the account's contract takes as a signature. */
export const approvalFrom = (key, { signature, authenticatorData, clientDataJSON }) => ScVal.scvMap([
  field("key", bytes(unhex(key))),
  field("signed", ScVal.scvMap([
    field("authenticator_data", bytes(authenticatorData)),
    field("client_data", bytes(clientDataJSON)),
    field("signature", bytes(plainSignature(signature))),
  ])),
]);

/** Asks the device to approve something. It shows its own window and checks who is there. */
const askDevice = ({ id, key }) => async (payload) => {
  const { response } = await navigator.credentials.get({
    publicKey: {
      challenge: payload,
      allowCredentials: [{ type: "public-key", id: unhex(id) }],
      userVerification: "required",
    },
  }).catch((error) => { throw said(error); });
  return approvalFrom(key, response);
};

/**
 * The owner of a passkey account. `payer` sends the transactions and pays the fees, and can do
 * nothing else in the account's name.
 */
export const passkeyPerson = (address, passkey, payer, approve = askDevice(passkey)) =>
  ({ name: "You", address, passkey, payer, approve });

/** Opens an account for a passkey. The payer sends the transaction, but gets no say in it. */
export async function openPasskeyAccount(deployment, passkey, payer) {
  const account = await LiveContract.create(payer, deployment.code.passkeyAccount,
    { key: unhex(passkey.key) });
  return passkeyPerson(account.address, passkey, payer);
}
