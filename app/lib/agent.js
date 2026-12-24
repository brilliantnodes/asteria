// Calls made in the name of the agent account, signed by the agent's own key.
import { approvalOf, sendApproved } from "./approval.js";
import { invocation, signedBySender } from "./contract.js";
import { Address, xdr } from "./network.js";

const { ScVal } = xdr;
const field = (key, val) => new xdr.ScMapEntry({ key: ScVal.scvSymbol(key), val });

/**
 * Two approvals go with the call: the account's, which names the rule it relies on, and
 * the agent's, which covers the account's check of exactly this call. The account allows
 * the call only if its policy does.
 */
export async function callAsAgent(agent, account, rule, target, name, args) {
  const func = target.operation(name, args).body.invokeHostFunctionOp.hostFunction;
  const self = new Address(account.address);
  const rules = ScVal.scvVec([ScVal.scvU32(rule)]);
  const signer = ScVal.scvVec([ScVal.scvSymbol("Delegated"), new Address(agent.address).toScVal()]);
  let check;
  const byAccount = await approvalOf(account.address, invocation(func.invokeContract), (payload) => {
    check = new xdr.InvokeContractArgs({
      contractAddress: self.toScAddress(),
      functionName: "__check_auth",
      args: [ScVal.scvMap([
        field("account", self.toScVal()),
        field("context_rule_ids", rules),
        field("signature_payload", ScVal.scvBytes(payload)),
      ])],
    });
    return ScVal.scvMap([
      field("context_rule_ids", rules),
      field("signers", ScVal.scvMap([
        new xdr.ScMapEntry({ key: signer, val: ScVal.scvBytes(new Uint8Array(0)) }),
      ])),
    ]);
  });
  const { returnValue, hash } = await sendApproved(agent, func, [byAccount, signedBySender(check)]);
  return { value: target.result(name, returnValue), hash };
}
