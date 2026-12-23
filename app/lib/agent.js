// Calls made in the name of the agent account, signed by the agent's own key.
import { Operation } from "@stellar/stellar-sdk";
import { act, Address, hash, NETWORK, node, xdr } from "./network.js";
import { invocation, signedBySender } from "./contract.js";

const { ScVal } = xdr;
const field = (key, val) => new xdr.ScMapEntry({ key: ScVal.scvSymbol(key), val });

/**
 * Two approvals go with the call: the account's, which names the rule it relies on, and
 * the agent's, which covers the account's check of exactly this call. The account allows
 * the call only if its policy does.
 */
export async function callAsAgent(agent, account, rule, target, name, args) {
  const until = (await node.getLatestLedger()).sequence + 100;
  const nonce = xdr.Int64.fromString(String(Math.floor(Math.random() * 2 ** 52)));
  const func = target.operation(name, args).body.invokeHostFunctionOp.hostFunction;
  const root = invocation(func.invokeContract);
  const payload = hash(xdr.HashIdPreimage.envelopeTypeSorobanAuthorization(
    new xdr.HashIdPreimageSorobanAuthorization({
      networkId: hash(new TextEncoder().encode(NETWORK)),
      nonce,
      signatureExpirationLedger: until,
      invocation: root,
    }),
  ).toXDR());

  const rules = ScVal.scvVec([ScVal.scvU32(rule)]);
  const check = new xdr.InvokeContractArgs({
    contractAddress: new Address(account.address).toScAddress(),
    functionName: "__check_auth",
    args: [ScVal.scvMap([
      field("account", new Address(account.address).toScVal()),
      field("context_rule_ids", rules),
      field("signature_payload", ScVal.scvBytes(payload)),
    ])],
  });
  const signer = ScVal.scvVec([ScVal.scvSymbol("Delegated"), new Address(agent.address).toScVal()]);
  const signature = ScVal.scvMap([
    field("context_rule_ids", rules),
    field("signers", ScVal.scvMap([
      new xdr.ScMapEntry({ key: signer, val: ScVal.scvBytes(new Uint8Array(0)) }),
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
  const { returnValue, hash: id } = await act(agent, Operation.invokeHostFunction({ func, auth }));
  return { value: target.result(name, returnValue), hash: id };
}
