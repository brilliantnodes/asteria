// Practice funds opened in this browser tab. The keys are throwaway test keys made by the
// page itself. They stay in this tab's storage, so that a reload does not lose the fund,
// and are gone when the tab closes.
//
// A seat at a shared table is different. Its owner may come back tomorrow, so it is kept on the
// device until the browser's data is cleared.
import deployment from "../deployment.json";
import { LiveContract } from "../lib/contract.js";
import { House } from "../lib/house.js";
import { Keypair, personWithKey } from "../lib/network.js";
import { passkeyPerson } from "../lib/passkey.js";
import { walletPerson } from "./wallet.js";

const slot = (fund) => `practice:${fund}`;
const tableSlot = (table) => `table:${table}`;

/** A person as plain text. A wallet or a device keeps its own key, so only its address is needed. */
function written({ wallet, passkey, address, key }) {
  if (wallet) return { wallet: address };
  return passkey ? { passkey, address } : { secret: key.secret() };
}

/** `helper` sends the transactions of people who sign with a passkey. */
function revived(name, { wallet, passkey, address, secret }, helper) {
  if (wallet) return walletPerson(wallet);
  return passkey ? passkeyPerson(address, passkey, helper) : personWithKey(name, Keypair.fromSecret(secret));
}

export function keep(house, extra) {
  const { fund, account, rule, currency, share, people, agentKey, seated } = house;
  sessionStorage.setItem(slot(fund.address), JSON.stringify({
    account: account.address,
    rule,
    currency,
    share: { code: share.code, issuer: share.issuer },
    people: Object.fromEntries(Object.entries(people).map(([name, who]) => [name, written(who)])),
    agentKey,
    seated,
    ...extra,
  }));
}

/** Gives back a practice fund and what was kept with it, or null for anybody else's fund. */
export async function recall(address) {
  const kept = JSON.parse(sessionStorage.getItem(slot(address)));
  if (!kept) return null;
  const helper = revived("company", kept.people.company);
  const people = Object.fromEntries(
    Object.entries(kept.people).map(([name, who]) => [name, revived(name, who, helper)]),
  );
  const [fund, account] = await Promise.all([
    LiveContract.at(address, deployment.code.fund),
    LiveContract.at(kept.account, deployment.code.agentAccount),
  ]);
  const house = new House(deployment, { ...kept, fund, account, people });
  const { log = [], name = null, report = null } = kept;
  return { house, log, name, report };
}

export const ownFunds = () => Object.keys(sessionStorage)
  .filter((key) => key.startsWith("practice:"))
  .map((key) => key.slice("practice:".length));

/** Keeps this device's place at a table: the host's key, or the seat that was taken. */
export const keepPlace = (table, { host, seat, person, helper }) => localStorage.setItem(tableSlot(table),
  JSON.stringify(host ? { host: written(host) } : { seat, person: written(person), helper: written(helper) }));

export function placeAt(table) {
  const kept = JSON.parse(localStorage.getItem(tableSlot(table)));
  if (!kept) return null;
  if (kept.host) return { host: revived("table", kept.host) };
  const helper = revived("company", kept.helper);
  return { seat: kept.seat, person: revived(kept.seat, kept.person, helper), helper };
}
