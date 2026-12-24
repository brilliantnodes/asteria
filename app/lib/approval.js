// The approval of an account that is a contract. Such an account cannot send transactions, so
// somebody else sends them, and its approval travels along as an entry of its own.
import { act, Address, hash, latestLedger, NETWORK, Operation, xdr } from "./network.js";

const VALID_FOR = 100; // ledgers, about eight minutes

/**
 * Approves one exact call. `sign` gets the 32 bytes that stand for it, and returns whatever
 * the account's contract asks for as a signature.
 */
export async function approvalOf(address, call, sign) {
  const nonce = xdr.Int64.fromString(String(Math.floor(Math.random() * 2 ** 52)));
  const signatureExpirationLedger = await latestLedger() + VALID_FOR;
  const payload = hash(xdr.HashIdPreimage.envelopeTypeSorobanAuthorization(
    new xdr.HashIdPreimageSorobanAuthorization({
      networkId: hash(new TextEncoder().encode(NETWORK)),
      nonce,
      signatureExpirationLedger,
      invocation: call,
    }),
  ).toXDR());
  const signature = await sign(payload);
  return new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(new xdr.SorobanAddressCredentials({
      address: new Address(address).toScAddress(), nonce, signatureExpirationLedger, signature,
    })),
    rootInvocation: call,
  });
}

/** Sends a contract call together with approvals that were given beforehand. */
export const sendApproved = (sender, func, auth) =>
  act(sender, Operation.invokeHostFunction({ func, auth }));
