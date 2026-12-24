// Practice funds opened in this browser tab. The keys are throwaway test keys made by the
// page itself. They stay in this tab's storage, so that a reload does not lose the fund,
// and are gone when the tab closes.
import deployment from "../deployment.json";
import { LiveContract } from "../lib/contract.js";
import { House } from "../lib/house.js";
import { Keypair, personWithKey } from "../lib/network.js";
import { passkeyPerson } from "../lib/passkey.js";
import { walletPerson } from "./wallet.js";

const slot = (fund) => `practice:${fund}`;

export function keep(house, extra) {
  const { fund, account, rule, currency, share, people } = house;
  const { investor, ...own } = people;
  sessionStorage.setItem(slot(fund.address), JSON.stringify({
    account: account.address,
    rule,
    currency,
    share: { code: share.code, issuer: share.issuer },
    secrets: Object.fromEntries(Object.entries(own).map(([name, who]) => [name, who.key.secret()])),
    investor: investor && keptInvestor(investor),
    ...extra,
  }));
}

function keptInvestor({ wallet, passkey, address, key }) {
  if (wallet) return { wallet: address };
  return passkey ? { passkey, address } : { secret: key.secret() };
}

/** Gives back a practice fund and what was kept with it, or null for anybody else's fund. */
export async function recall(address) {
  const kept = JSON.parse(sessionStorage.getItem(slot(address)));
  if (!kept) return null;
  const person = (name, secret) => personWithKey(name, Keypair.fromSecret(secret));
  const people = Object.fromEntries(
    Object.entries(kept.secrets).map(([name, secret]) => [name, person(name, secret)]),
  );
  if (kept.investor) {
    const { wallet, passkey, address: account, secret } = kept.investor;
    if (wallet) people.investor = walletPerson(wallet);
    else if (passkey) people.investor = passkeyPerson(account, passkey, people.company);
    else people.investor = person("investor", secret);
  }
  const [fund, account] = await Promise.all([
    LiveContract.at(address, deployment.code.fund),
    LiveContract.at(kept.account, deployment.code.agentAccount),
  ]);
  const house = new House(deployment, { ...kept, fund, account, people });
  const { lists = [], log = [], name = null, report = null } = kept;
  return { house, lists, log, name, report };
}

export const ownFunds = () => Object.keys(sessionStorage)
  .filter((key) => key.startsWith("practice:"))
  .map((key) => key.slice("practice:".length));
