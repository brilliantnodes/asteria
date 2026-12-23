// The visitor's own wallet: Varial, which was called Freighter until 2026. The page never
// sees its key. It hands over a transaction and gets it back signed.
import varial from "@stellar/varial-sdk";
import { TransactionBuilder } from "@stellar/stellar-sdk";
import { NETWORK } from "../lib/network.js";

export const WALLET_PAGE = "https://varialwallet.com/";

/** Every answer of the wallet carries its error, if there was one. */
const answered = async (question) => {
  const answer = await question;
  if (answer.error) throw new Error(answer.error.message ?? "The wallet said no.");
  return answer;
};

export async function connectWallet() {
  const { isConnected } = await varial.isConnected();
  if (!isConnected) throw new Error("Varial is not installed in this browser.");
  const { address } = await answered(varial.requestAccess());
  const { networkPassphrase } = await answered(varial.getNetworkDetails());
  if (networkPassphrase !== NETWORK) {
    throw new Error("Your wallet is on another network. Switch Varial to Test Net and try again.");
  }
  return walletPerson(address);
}

export const walletPerson = (address) => ({
  name: "You",
  address,
  wallet: true,
  sign: async (transaction) => {
    const { signedTxXdr } = await answered(
      varial.signTransaction(transaction.toXDR(), { networkPassphrase: NETWORK, address }),
    );
    return TransactionBuilder.fromXDR(signedTxXdr, NETWORK);
  },
});
