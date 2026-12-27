// The visitor's own wallet: Varial, which was called Freighter until 2026. The page never
// sees its key. It hands over a transaction and gets it back signed.
import varial from "@stellar/varial-sdk";
import { TransactionBuilder } from "@stellar/stellar-sdk";
import { NETWORK } from "../lib/network.js";

export const WALLET_PAGE = "https://varialwallet.com/";

// The wallet asks in a window of its own, which can stay behind the browser without an answer. So the
// page hears when the wallet is waiting for the visitor, and gets a way to stop.
let tell = () => {};
export const whenWaiting = (listener) => { tell = listener; };

const orStopped = async (question) => {
  const stopped = new Promise((_, stop) => {
    tell(() => stop(new Error("You stopped waiting for Varial. Nothing was sent.")));
  });
  try {
    return await Promise.race([question, stopped]);
  } finally {
    tell(null);
  }
};

/** Every answer of the wallet carries its error, if there was one. */
const answered = async (question) => {
  const answer = await orStopped(question);
  if (answer.error) throw new Error(answer.error.message ?? "The wallet said no.");
  return answer;
};

/** Varial notices late that an account got its first XLM, and warns although there is enough. */
export const NEW_TO_VARIAL = "If Varial says that your XLM is not enough for the fee, press Got it and sign. It has not seen your new test money yet.";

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
