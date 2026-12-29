# Asteria

**A fund where no one can take the money alone.**

In a small investment fund, one person can often set the price, approve it and send the money.
Investors find out later. Asteria is an investment fund whose rules are a Stellar smart contract:

- **Every NAV and every bill needs two people.** The manager buys and sells alone only near the live market price, and what is
  bought stays in the fund. Further away, a second person has to sign.
- **Only wallets that a compliance officer approved** can hold a share.

The fund refuses anything else.

It also protects the investor from the fund:

- **A way out that needs nobody.** If the people vanish or the price feed dies, an investor waits out the time in the
  terms, signs alone, and leaves with an exact part of the cash, the gold and the euro.
- **A name that stays private.** The ledger gets a sealed name and a zero-knowledge proof that it is on
  neither the OFAC nor the UN sanctions list. The contract checks the proof and never learns the name.
- **No wallet needed.** The investor's phone or computer makes a secret key and keeps it. A fingerprint, a face or a
  screen lock tells the device to sign with it, and a contract checks the signature. The fingerprint itself never
  leaves the device. A second device can be added, so that losing one does not lose the account.
- **Papers that prove themselves.** Monthly and annual statements, a monthly factsheet and the figures for a tax return are
  worked out from the ledger and must agree with the contract to the last digit. A code on each one opens it again, worked out afresh.

<img src="docs/refused.png" width="657" alt="A transaction to buy gold. The manager signed it, then tried to sign for the reviewer too. The page shows the word Refused, the reason, and a link to the refusal on the ledger.">

**Try it:** [asteria.brilliantnodes.com](https://asteria.brilliantnodes.com/) opens a practice fund in about half a minute.
**Watch it:** [a three-minute film](https://youtu.be/zzZBfiTxmTs). It shows the version before this one, where the reviewer signed every trade. Now a trade within 1% of the live price needs only the manager.

Everything here runs on Stellar's test network with money that is worth nothing.

## Who it is for

- **Small and first-time fund managers**, who have to show investors that nobody can act alone.
- **Fund administrators and compliance officers**, who sign with their own key instead of being
  copied on an email.
- **Investors**, who can check the price, the cash and the record themselves.

**Why it matters.** Funds fail because of how they are run, more than because of markets: research on hedge funds
found that operational risk explains failure better than financial risk
([Financial Analysts Journal, 2009](https://rpc.cfainstitute.org/research/financial-analysts-journal/2009/estimating-operational-risk-for-hedge-funds-the-score)).
An earlier count of 100 failures put half of them down to operations alone, and most of those involved
false valuations, misused money or unauthorised trades
([Capco, 2003](https://hedgeweek.com/news/study-shows-operational-risk-key-factor-hedge-fund-failures)).
And funds are already moving to Stellar: real-world assets there have grown from about $785 million to more than
$5 billion ([Stellar Hacks](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail)).

## How to run

You need [Node.js](https://nodejs.org) 22.12 or newer, and nothing else: no wallet, no account, no key, no
environment variables.

```
npm ci && npm run demo
```

This opens a new fund on the test network and takes it through its whole life in about six
minutes: private screening, subscribing, two NAVs, buying gold and euro, redeeming, leaving with a
slice of everything, and freezing a wallet. Fifteen calls are refused on the way, each with its reason.
Nearly every line has a link to its transaction. The keys are made in memory and gone when the demo ends.

To click through it yourself:

```
npm run page
```

This builds the page and opens it in your browser. Press **Open a practice fund**. You get the keys of all
five people, kept in that browser tab only. Each signature belongs to one of them. At the top you choose whose
screen you see, with only that person's work on it. On the screen **Everybody**, press **Try as somebody else**
to sign from the wrong seat, and the fund refuses. The investor only invests, and has no say in what the fund buys. The investor can be a person made up by the page, your own fingerprint or face, or a wallet.

**Run one with other people** does the same with real people. You get a link and a code to scan. Each person takes a seat on their own
phone or computer, and signs there with a fingerprint, a wallet or a key made on that device. No server stands in between: the people
find each other, and the fund, through the ledger. (While the page runs on your own computer, the link works only there, in another browser or a private window.)

## How it works

```mermaid
flowchart LR
  A[Administrator] -- proposes the NAV --> F
  M[Manager] -- trades near the live price, proposes the rest --> F
  R[Reviewer] -- signs as the second person --> F
  G[Screening agent] -- recommends --> O[Compliance officer]
  O -- approves wallets --> F
  I[Investor] -- dollars in, shares out --> F
  F(((Fund contract)))
  F -- locks and unlocks --> S[Share: a Stellar asset]
  F -- reads every price --> P[Reflector price feeds]
  F -- buys and sells --> D[Desk for gold and euro]
  F -- checks the proof about a name --> Z[Name check]
```

| Person | Does | Can never |
| --- | --- | --- |
| Manager | buys and sells within 1% of the live price, and proposes everything else | pay anyone alone |
| Administrator | closes the period and proposes the NAV | approve that NAV |
| Reviewer | signs every NAV, every bill and every trade away from the live price as the second person | start one |
| Compliance officer | decides which wallets may hold shares | touch money |
| Screening agent | checks each request against sanctions lists | approve anybody |

- **Screening.** The agent, a plain program and not an AI model, compares each name and wallet with the official
  OFAC and UN lists, more than 20,000 entries. It can only recommend. The officer decides, and signs exactly the report they
  read. The ledger keeps the report's fingerprint, never its finding.
- **A proof next to the opinion.** The investor signs once, to ask. Their browser then makes the proof about the sealed name and
  sends it by itself. Without it the fund refuses the approval. The officer's only other way is an approval with a public reason.
- **One NAV for everyone.** Orders collect during a period and are dealt together, at a NAV nobody
  knows when they order. One NAV pays out at most 10% of the fund. The rest waits, oldest first.
- **The NAV of the close, exactly.** When the administrator closes a period, the fund itself writes down what it owns and
  Reflector's prices of that moment. The NAV has to use exactly these prices, even if it is signed days later. Any other price is
  refused. If the prices of the close were wrong or missing, the administrator can close the period again, and the record shows it.
- **Feeds are checked too.** The euro has a second feed, and both have to agree. A price that has not moved for a day counts as
  silent. Then the officer has to sign the NAV too, and the price must stay within 10% of the last one the fund remembers.
- **Trades near the live price need one person.** The manager names a price. Within 1% of Reflector's live price the fund trades at
  once. Further away it waits for the reviewer, and the manager reads why. Above 0.5% the reviewer is told of the deviation in
  any case. Buying is one transaction: the money leaves and the asset arrives together, or neither does.
- **Bills always need two people, and only names in the terms can be paid**, whoever signs.
- **A slice in kind.** Shares that have waited longer than the terms allow can be exchanged for an exact slice of the cash and
  of every asset, with the investor's signature alone. It needs no price, no sale and no feed.
- **A history that shows gaps.** Every step is chained to the one before, so a missing or changed step shows.
- **Statements and an auditor's file.** The web page plays the fund's life again, step by step with the contract's own rounding,
  for a month, a year or a dealing period. If the end is not exactly what the contract says, it gives no statement. The
  auditor's file is an Excel workbook for the last fiscal year or for any days. The manager's has the whole fund: investors, NAVs, orders,
  transactions with their deviation from the live price, and who signed what and when. An investor's has only their own orders, shares and
  record. The manager can also save the whole history for a computer, and `npm run check-file` checks that copy without the network, then
  against the ledger.
- **A Fund Factsheet for every month**, with the NAV, the assets under management, performance after all costs, fees and risks. It is written
  along the content standards of [FINRA Rule 2210](https://www.finra.org/rules-guidance/rulebooks/finra-rules/2210) and
  [SEC Rule 482](https://www.law.cornell.edu/cfr/text/17/230.482). Neither has seen or approved it.
- **Tax information for each investor**: every sale with its cost, first in, first out, laid out like
  [IRS Form 8949](https://www.irs.gov/instructions/i8949), and the highest value of the year. It is information, not tax advice.
- **A map of the whole cycle.** The page shows ten steps, from the first question over the sanctions screening to the trades.
  An arrow travels to the step that comes next, and every period goes round again.
- **A screen for each person.** An investor sees a portfolio: shares, their value at the last NAV, and the profit or loss. The
  administrator sees the NAV of every period and a register of investors, and the compliance officer where every investor stands.
  The manager sees what the fund owns at live prices, every trade, a graph of the NAV, and the profit or loss of today, this month
  and this year for each asset. If the reviewer rejects a transaction, the manager gets a warning with the reason.

These numbers are the demo fund's own terms, and each fund sets its own when it opens. The waiting times here are a few
minutes, so that nobody has to wait. A real fund would set months.

## What it uses from Stellar

1. **Shares are an ordinary Stellar asset** that needs authorization. Stellar itself stops a transfer to a
   wallet nobody approved, even when the fund's contract is not involved.
2. **Reflector** gives the contract its prices, for the NAV and for every trade. In return the fund offers its own NAV per share through the same
   interface (SEP-40), so a lender or an exchange can read it like any other feed.
3. **A smart account for the agent**, owned by the officer. Its key can recommend, post the fingerprints of the lists,
   and take the agent's seat when two others have given it. The officer can switch it off at once.
4. **Zero-knowledge proofs** (Groth16) checked with Stellar's own BLS12-381 functions, made in the investor's browser in
   about ten seconds.
5. **Passkeys**: an investor account is a contract that checks a fingerprint or face signature (secp256r1)
   with OpenZeppelin's library. It takes up to five devices, and a new one joins only when it and an old one both sign.
6. **Many funds from one deployment**: the registry opens each fund as its own contract, and nobody owns it.

## Check it on the ledger

A complete demo run is in [`CACUHSVOAIQ5WI25CCFTIMAX64SYRCYCLDHG66TQ233BONJCFMN6DLZQ`](https://stellar.expert/explorer/testnet/contract/CACUHSVOAIQ5WI25CCFTIMAX64SYRCYCLDHG66TQ233BONJCFMN6DLZQ). Its main moments:

| What happened | Transaction |
| --- | --- |
| The registry opens the fund | [`4a8c6ab3…`](https://stellar.expert/explorer/testnet/tx/4a8c6ab3b6bb8d4600a857cfa1fe57895669f5498430927518c3c575e2f5c03d) |
| Ada asks to be screened, and the ledger gets a seal instead of the name | [`77709423…`](https://stellar.expert/explorer/testnet/tx/777094239c723e5483ef7aa1007e8569d25e9c9381410c48178bcd0963614fcf) |
| **Refused:** the agent's key tries to approve an investor | [`989ca90e…`](https://stellar.expert/explorer/testnet/tx/989ca90e393d53081c7e1f3cbf62ae6f63ce2f5749582b513aef72c75134a045) |
| **Refused:** a made-up proof for an investor | [`95aee2f9…`](https://stellar.expert/explorer/testnet/tx/95aee2f9c595276561daafa31b8df026df82458c083bdb163d129bfe8205c2a4) |
| Ada proves that the sealed name is on neither list | [`6a3a89a1…`](https://stellar.expert/explorer/testnet/tx/6a3a89a1c2503055e4cc6805d9ef2ffd63709e7c8625b42471a6b60107643340) |
| **Refused by Stellar itself:** shares sent to a stranger | [`e666e0fb…`](https://stellar.expert/explorer/testnet/tx/e666e0fbe64c8e6f9f8820526627520a4ea9784cb95c08f1cf8c1d006e38b07a) |
| The manager buys gold 0.2% above the live price, and the fund does it at once | [`8c82f146…`](https://stellar.expert/explorer/testnet/tx/8c82f146e6407633629afbad52a5d4278f9c689f6d5c52ecae1a77ea065f667f) |
| The manager wants to buy euro 1.5% above the live price, and has to wait | [`ec72e7c1…`](https://stellar.expert/explorer/testnet/tx/ec72e7c1d636b2e1e7c328277cda260ce63f7945541b240a62a3610608f15d94) |
| **Refused:** the manager countersigns their own transaction | [`50ede478…`](https://stellar.expert/explorer/testnet/tx/50ede4784cf89e15843f0da4b3b8e0ca72da9318f6368c91ec6b8bd94e53c253) |
| The reviewer countersigns, and the euro arrive | [`fc1add0a…`](https://stellar.expert/explorer/testnet/tx/fc1add0af37ad6bb83788734b1c7c9384d76e55ee00b2bc426933625d0d8a042) |
| **Refused:** a NAV with a gold price 0.1% above the one of the close | [`0b4b02b1…`](https://stellar.expert/explorer/testnet/tx/0b4b02b161834fe56264d82ec515c5b9614fc0f7039e77954cd380340befb68f) |
| The reviewer approves the NAV of period 2 | [`a8d2140a…`](https://stellar.expert/explorer/testnet/tx/a8d2140ac0f68cb26199def2a71a45cd3f9c3650d2fd53ff6083556d431618fb) |
| **The way out:** Ada signs alone and gets a slice of the dollars, gold and euro | [`214c395b…`](https://stellar.expert/explorer/testnet/tx/214c395bb92b2f678b296b36e2df5d7a5e0aedcb4a941f9bb958ef6835f04176) |

A second fund, [`CCOSNL5LIRC5XMUDPN7LGBB2C7JUQCRSFYIROHRBV5UP4SYBFMSXG5RT`](https://stellar.expert/explorer/testnet/contract/CCOSNL5LIRC5XMUDPN7LGBB2C7JUQCRSFYIROHRBV5UP4SYBFMSXG5RT),
has been through eight periods with three investors, and one of them left with a slice of everything:
the cash and the euro at once, and the gold, left behind on purpose, was sent on later. Each
period stayed open for about three minutes. The web page's start page links to it, and `npm run long-run` runs another in about 35 minutes.

What the contract refuses changes nothing, so its own record does not have it. The demo and the web page send
refused calls anyway, on purpose, so that the ledger keeps the failed transaction. Stellar's nodes keep the reason with it for seven
days. The web page looks these up for any fund you open: every refused call of the people in it, in red, with a link.

| Shared contract | Address |
| --- | --- |
| Registry, which opens the funds | [`CBKDXOYP2WZZFDVHYMGKAJ33YGTKFSE7BDOZF4UGU6YKWHHHJEEQQSIW`](https://stellar.expert/explorer/testnet/contract/CBKDXOYP2WZZFDVHYMGKAJ33YGTKFSE7BDOZF4UGU6YKWHHHJEEQQSIW) |
| Name check, which verifies the proofs | [`CCHNM4ZU6LMX6O6LFN4NAJDLY2TER6K6UTSABOPP4CEUCOV45AS3ZV5X`](https://stellar.expert/explorer/testnet/contract/CCHNM4ZU6LMX6O6LFN4NAJDLY2TER6K6UTSABOPP4CEUCOV45AS3ZV5X) |
| The agent's limit: recommend only | [`CBHTEITOHOHIJJHL7CI7UMXKSUKIUG4TTHOMHSAOOFPYS3AUR7Y534TU`](https://stellar.expert/explorer/testnet/contract/CBHTEITOHOHIJJHL7CI7UMXKSUKIUG4TTHOMHSAOOFPYS3AUR7Y534TU) |
| Test desk, which sells test gold and euro | [`CCUNZOJUW43FSPKG7F3Y5G5M4T6BVSEC2BXUO4TMFVD5S6OJBTWFW224`](https://stellar.expert/explorer/testnet/contract/CCUNZOJUW43FSPKG7F3Y5G5M4T6BVSEC2BXUO4TMFVD5S6OJBTWFW224) |
| Witness, which helps the demo record refused calls | [`CDAHJXE6Z7AUPMD45I53H43WLOQRLVNKFSJU3A666ODDMMNODMM53Q2E`](https://stellar.expert/explorer/testnet/contract/CDAHJXE6Z7AUPMD45I53H43WLOQRLVNKFSJU3A666ODDMMNODMM53Q2E) |
| Reflector price feed (not ours) | [`CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W`](https://stellar.expert/explorer/testnet/contract/CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W) |
| Reflector feed of crypto exchanges, second for the euro (not ours) | [`CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63`](https://stellar.expert/explorer/testnet/contract/CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63) |

The hash of the code every fund runs is `0aad82d29b90bbe3c9afd0232d87b9eaf3b9e5cff5c6d4174b3ce5058fe56ea0`.
All shared addresses and code hashes are in [`app/deployment.json`](app/deployment.json). These commands check them, and any fund:

| Command | What it checks |
| --- | --- |
| `npm run check-code` | your own build of all eight contracts, and the key of the proofs, against the ledger |
| `npm run check-fund -- <fund>` | from outside: the terms, the money, the shares and who may hold them, and the history |
| `npm run check-file -- <file>` | the computer's copy of an auditor's file, saved from the web page: its history and its sums, and then whether the ledger says the same |
| `npm run check-lists -- <fund>` | the sanctions lists that the agent posted, against the official copies in this repository |

## Build and test

The demo does not need this. You need [Rust](https://rustup.rs) with the `wasm32v1-none` target and
the [Stellar CLI](https://developers.stellar.org/docs/tools/cli/install-cli) 30 or newer. The first build
of everything can take a quarter of an hour.

```
stellar contract build --optimize
cargo test
(cd accounts && stellar contract build --optimize && cargo test)
(cd proof && cargo test --release)
npm test
npm run check-code
```

Build first: some tests run the compiled contracts. The tests include 12,000 random calls, after
which the fund must still hold what its books say. `npm run test:page` clicks through the whole web page in Chrome, on the
test network, lets four browsers run one fund together, replaces a lost device, invests from a new wallet and reads the statements. GitHub builds and tests every change on a clean machine, and compares the contracts with the ledger.

| Folder | What is in it |
| --- | --- |
| `contracts` | the fund, the registry, the name check, and three helpers for the test network |
| `accounts` | the agent's smart account with its recommend-only rule, and the investor account that opens with a passkey |
| `proof` | what is proved about a name, the program that makes the proofs, and its keys |
| `app` | the demo and the checks, with the code they share in `app/lib`, the web page in `app/page` and the lists in `app/lists` |
| `docs` | [every limit we know of](docs/limits.md), and [the other commands](docs/commands.md) |

## What it does not do

The five that matter most. [All the limits we know of are here](docs/limits.md).

- **No outside audit.** Do not use it with real money.
- **The gold and euro are ours.** The desk that sells them is our own contract, which makes test tokens at Reflector's live price and earns 0.05%. A real
  fund would trade with a real broker or exchange.
- **One compliance officer can lock investors in** by freezing their wallets. They can take nothing, and the ledger
  shows it. A frozen wallet cannot use the way out either.
- **Names are compared by their letters.** A person always decides, because the check can miss an unusual spelling and hold
  up an honest person. The proof covers exact names only.
- **The keys of the proof system came from one run on one computer.** A real fund would make them with many people.

Not yet tried with the real thing: a fingerprint reader and Circle's test USDC, both tested with stand-ins only. A real Varial wallet
extension (formerly Freighter) has connected, asked to be screened, invested and collected its shares. Leaving with it has only been tested
with a stand-in.

Asteria is a software project. It has no link to Asteria Investment Managers, Asteria Vision Fund or
any other firm with that name, and nothing here is an offer to invest.

## Licence

The code is open source under the [Apache License 2.0](LICENSE). The name Asteria, the logo, the pictures, the
video and the texts that describe the project are not part of that: all rights reserved. The sanctions lists in `app/lists`
come from OFAC and the UN.

Copyright 2026 Brilliant Nodes

Built by Brilliant Nodes, on Stellar
