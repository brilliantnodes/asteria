// An investor with a wallet that never held anything on this network. The wallet is a stand-in that
// answers the page the way the Varial extension does, with a throwaway key.
import assert from "node:assert/strict";
import { test } from "node:test";
import { Keypair, Networks, TransactionBuilder } from "@stellar/stellar-sdk";
import { MINUTE, open, visitor } from "./visitor.js";

const key = Keypair.random();
const signed = []; // every transaction that the wallet was asked to sign

const signInWallet = (text) => {
  const transaction = TransactionBuilder.fromXDR(text, Networks.TESTNET);
  signed.push(transaction);
  transaction.sign(key);
  return transaction.toXDR();
};

/** Runs in the page, where the extension would. */
const standIn = ({ address, networkPassphrase }) => {
  const answers = {
    REQUEST_CONNECTION_STATUS: () => ({ isConnected: true }),
    REQUEST_ACCESS: () => ({ publicKey: address }),
    REQUEST_NETWORK_DETAILS: () => ({ networkDetails: { network: "TESTNET", networkUrl: "", networkPassphrase } }),
    SUBMIT_TRANSACTION: async ({ transactionXdr }) => {
      if (window.walletIsHidden) return new Promise(() => {});
      return { signedTransaction: await window.signInWallet(transactionXdr), signerAddress: address };
    },
  };
  addEventListener("message", async ({ source, data }) => {
    if (source !== window || data?.source !== "FREIGHTER_EXTERNAL_MSG_REQUEST") return;
    const answer = await answers[data.type](data);
    postMessage({ source: "FREIGHTER_EXTERNAL_MSG_RESPONSE", messagedId: data.messageId, ...answer }, location.origin);
  });
};

test("a new wallet takes the investor's seat without paying a fee, and then signs for itself", { timeout: 8 * MINUTE }, async () => {
  const { page, errors } = await open();
  const { press, sign, settled } = visitor(page);
  await page.context().exposeFunction("signInWallet", signInWallet);
  await page.addInitScript(standIn, { address: key.publicKey(), networkPassphrase: Networks.TESTNET });
  await page.reload();
  await page.getByRole("button", { name: "Open a practice fund" }).click();
  await page.getByRole("progressbar").waitFor();
  const useWallet = page.getByRole("button", { name: "My own wallet" });

  // A window of the wallet that nobody sees must not leave the page stuck.
  await useWallet.waitFor({ timeout: 3 * MINUTE });
  await page.evaluate(() => { window.walletIsHidden = true; });
  await useWallet.click();
  await page.getByText("Varial is waiting for you.").waitFor();
  if (process.env.SHOT) await page.waitForTimeout(1000).then(() => page.screenshot({ path: process.env.SHOT }));
  await page.getByRole("button", { name: "Stop waiting" }).click();
  await page.getByText("You stopped waiting for Varial.").waitFor();
  await page.evaluate(() => { window.walletIsHidden = false; });

  await useWallet.click();
  await page.locator("#ask-seat").waitFor({ timeout: 2 * MINUTE });

  // Varial warns the one who pays, and it does not know yet that this wallet has XLM.
  assert.equal(signed.length, 1);
  assert.notEqual(signed[0].source, key.publicKey());
  assert.deepEqual(signed[0].operations.map(({ type, source }) => [type, source]), [["changeTrust", key.publicKey()]]);

  await page.locator("#screening input").fill("Ada Example");
  await sign("ask", "investor");
  await press("Let the agent check");
  await page.getByText("Passed the sanctions check, name kept secret.").waitFor({ timeout: 2 * MINUTE }); // no window of the wallet for it
  await settled();
  await sign("decide", "officer");
  await sign("subscribe", "investor");
  const alone = signed.slice(1);
  assert.equal(alone.length, 2); // to be screened, and to subscribe
  assert.ok(alone.every(({ source }) => source === key.publicKey()));
  assert.deepEqual(errors, []);
});
