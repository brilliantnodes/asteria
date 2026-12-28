// What makes a paper of the fund look and work like one: its letterhead, the two signatures behind
// a price, and the stamp of the ledger. All of it comes from the contract's own record.
import { transactionPage } from "../../lib/network.js";
import { NAME } from "../brand.js";
import { roleName, short, utcDay, utcMoment } from "../format.js";
import { Scribble } from "./signature.jsx";

/** Two lines, one of them signed: nothing leaves this fund on a single signature. */
const Emblem = () => (
  <svg class="emblem" viewBox="0 0 40 40" aria-hidden="true">
    <circle cx="20" cy="20" r="18.5" />
    <path class="lines" d="M10 17h20M10 28h20" />
    <path class="signed" d="M11 16c4-8 6 5 9 0s4 2 8-2" />
  </svg>
);

export const Letterhead = ({ fund }) => (
  <header class="letterhead">
    <Emblem />
    <p class="letterhead-name">{fund.name}</p>
    <p class="letterhead-about">An investment fund whose rules are a contract on Stellar<br />
      <span class="address">{fund.address}</span></p>
  </header>
);

const Signatory = ({ step, role, did, hash }) => (
  <div>
    <Scribble address={step.who} />
    <p><b>{roleName(role)}</b>, {short(step.who)}<br />{did} {utcMoment(step.at)}<br />
      {hash && <a href={transactionPage(hash)} target="_blank" rel="noreferrer">Transaction {short(hash)}</a>}</p>
  </div>
);

/** The administrator and the reviewer of one price. `hashOf` finds the transaction of a step. */
export const Signatories = ({ proposed, approved, hashOf }) => (
  <div class="signatories">
    <Signatory step={proposed} role="administrator" did="proposed the price on" hash={hashOf(proposed.place)} />
    <Signatory step={approved} role="reviewer" did="approved it on" hash={hashOf(approved.place)} />
  </div>
);

/** Says when the ledger dealt an order, and in which step of the fund's history. */
export const LedgerStamp = ({ step }) => (
  <svg class="ledger-stamp" viewBox="0 0 160 160" role="img" aria-label={`Dealt on Stellar's test network on ${utcDay(step.at)}, step ${step.place} of the fund's record`}>
    <defs><path id="around" d="M80 80m-60 0a60 60 0 1 1 120 0a60 60 0 1 1-120 0" /></defs>
    <circle cx="80" cy="80" r="76" /><circle cx="80" cy="80" r="71" class="thin" /><circle cx="80" cy="80" r="50" class="thin" />
    <text class="round"><textPath href="#around" textLength="368" lengthAdjust="spacing">STELLAR LEDGER · TEST NETWORK · {NAME.toUpperCase()} ·</textPath></text>
    <text x="80" y="66" class="small">DEALT</text>
    <text x="80" y="86" class="date">{utcDay(step.at, true)}</text>
    <text x="80" y="104" class="small">STEP {step.place}</text>
  </svg>
);
