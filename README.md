# Asteria

**A fund where no one moves the money alone.**

In a small investment fund, one person can often set the price, approve it and send the money.
Investors find out later. Asteria is an investment fund whose rules are a Stellar smart contract:
every price and every payment needs two people, and only wallets that a compliance officer approved
can hold a share. The fund refuses anything else.

It also protects the investor from the fund:

- **A way out that needs nobody.** If the people vanish or the price feed dies, an investor waits out the time in the
  terms, signs alone, and leaves with an exact part of the cash, the gold and the euro.
- **A name that stays private.** The ledger gets a sealed name and a zero-knowledge proof that it is on
  neither the OFAC nor the UN sanctions list. The contract checks the proof and never learns the name.
- **No wallet needed.** The investor's phone or computer makes a secret key and keeps it. A fingerprint, a face or a
  screen lock tells the device to sign with it, and a contract checks the signature. The fingerprint itself never
  leaves the device. A second device can be added, so that losing one does not lose the account.
- **Statements that prove themselves.** Monthly and annual statements are worked out from the ledger and must agree with
  the contract to the last digit. A code on each one opens it again, worked out afresh.

<img src="docs/refused.png" width="718" alt="A payment to buy gold. The manager signed it, then tried to sign for the reviewer too. The page shows the word Refused, the reason, and a link to the refusal on the ledger.">

**Try it:** [asteria.brilliantnodes.com](https://asteria.brilliantnodes.com/) opens a practice fund in about half a minute.
**Watch it:** [a three-minute film](https://youtu.be/zzZBfiTxmTs).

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
minutes: private screening, subscribing, two prices, buying gold and euro, redeeming, leaving with a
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
  A[Administrator] -- proposes the price --> F
  M[Manager] -- proposes payments --> F
  R[Reviewer] -- signs both as the second person --> F
  G[Screening agent] -- recommends --> O[Compliance officer]
  O -- approves wallets --> F
  I[Investor] -- dollars in, shares out --> F
  F(((Fund contract)))
  F -- locks and unlocks --> S[Share: a Stellar asset]
  F -- checks every price --> P[Reflector price feeds]
  F -- buys and sells --> D[Desk for gold and euro]
  F -- checks the proof about a name --> Z[Name check]
```

| Person | Does | Can never |
| --- | --- | --- |
| Manager | proposes investments and payments | pay anyone alone |
| Administrator | closes the period and proposes the price | approve that price |
| Reviewer | signs every price and every payment as the second person | start one |
| Compliance officer | decides which wallets may hold shares | touch money |
| Screening agent | checks each request against sanctions lists | approve anybody |

- **Screening.** The agent, a plain program and not an AI model, compares each name and wallet with the official
  OFAC and UN lists, more than 20,000 entries. It can only recommend. The officer decides, and signs exactly the report they
  read. The ledger keeps the report's fingerprint, never its finding.
- **A proof next to the opinion.** Without the investor's proof about the sealed name the fund refuses the approval.
  The officer's only other way is an approval with a public reason.
- **One price for everyone.** Orders collect during a period and are dealt together, at a price nobody
  knows when they order. One price pays out at most 10% of the fund. The rest waits, oldest first.
- **A price that is checked twice.** Every proposed price must be within 1% of the live Reflector feed. The
  euro has a second feed, and both have to agree. A price that has not moved for a day counts as silent. Then the
  officer has to sign too, and the price must stay within 10% of the last one the fund remembers.
- **Payments only to names in the terms**, whoever signs. Buying is one transaction: the money leaves and the
  asset arrives together, or neither does.
- **A slice in kind.** Shares that have waited longer than the terms allow can be exchanged for an exact slice of the cash and
  of every asset, with the investor's signature alone. It needs no price, no sale and no feed.
- **A history that shows gaps.** Every step is chained to the one before, so a missing or changed step shows.
- **Statements and an auditor's file.** The web page plays the fund's life again, step by step with the contract's own rounding,
  for a month, a year or a dealing period. If the end is not exactly what the contract says, it gives no statement. The
  auditor's file is an Excel workbook with the whole history: investors, prices, orders, payments, and who signed what and when. The same
  history can be saved for a computer, and `npm run check-file` checks that copy without the network, then against the ledger.
- **A map of the whole cycle.** The page shows eleven steps, from the first question over the sanctions screening to a trade that
  two people signed. An arrow travels to the step that comes next, and every period goes round again.
- **Books for each person.** An investor sees every subscription and redemption, with the profit or loss so far. The
  administrator sees the price of every period and a register of investors, and the compliance officer where every investor stands.
  The manager sees what the fund owns at live prices, every trade, a graph of the NAV, and the profit or loss of today, this month
  and this year for each asset. If the reviewer rejects a payment, the manager gets a warning with the reason.

These numbers are the demo fund's own terms, and each fund sets its own when it opens. The waiting times here are a few
minutes, so that nobody has to wait. A real fund would set months.

## What it uses from Stellar

1. **Shares are an ordinary Stellar asset** that needs authorization. Stellar itself stops a transfer to a
   wallet nobody approved, even when the fund's contract is not involved.
2. **Reflector** checks prices inside the contract. In return the fund offers its own share price through the same
   interface (SEP-40), so a lender or an exchange can read it like any other feed.
3. **A smart account for the agent**, owned by the officer. Its key can recommend, post the fingerprints of the lists,
   and take the agent's seat when two others have given it. The officer can switch it off at once.
4. **Zero-knowledge proofs** (Groth16) checked with Stellar's own BLS12-381 functions, made in the investor's browser in
   about ten seconds.
5. **Passkeys**: an investor account is a contract that checks a fingerprint or face signature (secp256r1)
   with OpenZeppelin's library. It takes up to five devices, and a new one joins only when it and an old one both sign.
6. **Many funds from one deployment**: the registry opens each fund as its own contract, and nobody owns it.

## Check it on the ledger

A complete demo run is in [`CDPYSTSYFCLPHVXLNSLFAZAAPM3YOWWVRZMC632VMNKZHJZREE7ZCTFX`](https://stellar.expert/explorer/testnet/contract/CDPYSTSYFCLPHVXLNSLFAZAAPM3YOWWVRZMC632VMNKZHJZREE7ZCTFX). Its main moments:

| What happened | Transaction |
| --- | --- |
| The registry opens the fund | [`fda68cee…`](https://stellar.expert/explorer/testnet/tx/fda68cee0dd2bb72f459b065da9786b11057a3b493f52f66ff6e2e6bce4e0048) |
| Ada asks to be screened, and the ledger gets a seal instead of the name | [`12e8df95…`](https://stellar.expert/explorer/testnet/tx/12e8df9587ac4b9ded8a90350d9888313995cfba152907678287613a335d131d) |
| **Refused:** the agent's key tries to approve an investor | [`d8189422…`](https://stellar.expert/explorer/testnet/tx/d8189422e2e5b922b657969f7016ae946a27730c22327192a69b34166e14460b) |
| **Refused:** a made-up proof for an investor | [`c986ed7a…`](https://stellar.expert/explorer/testnet/tx/c986ed7a73d271ece56806a4843fea1458a5b73205b2a87be1d0a9755843f9df) |
| Ada proves that the sealed name is on neither list | [`f06e265a…`](https://stellar.expert/explorer/testnet/tx/f06e265a987f0b0d660d37115f568f1e7c1bdcf1def18a2855c53eb1cba289b8) |
| **Refused by Stellar itself:** shares sent to a stranger | [`370cd74a…`](https://stellar.expert/explorer/testnet/tx/370cd74a4c083bf771c822db9b68ab864391304f2e3d9f057eab1032c8da122f) |
| The manager proposes to buy gold | [`a228fcbf…`](https://stellar.expert/explorer/testnet/tx/a228fcbffcd49f44a3ff233b6eaf0dd443d98a7fe44baebaba9d9dcdc8ad9fad) |
| **Refused:** the manager countersigns their own payment | [`05d0e2ee…`](https://stellar.expert/explorer/testnet/tx/05d0e2eef448aee7a0691f58d2c7018b8b5a230702a1671e0ba35c172d38dfd2) |
| The reviewer countersigns, and the gold arrives | [`6072998c…`](https://stellar.expert/explorer/testnet/tx/6072998ca190b02e2fd00f7d8b9f99357c941475990b00b9be7b43bb705b2b7a) |
| **Refused:** a gold price 5% away from Reflector | [`11fd8f80…`](https://stellar.expert/explorer/testnet/tx/11fd8f805140b84675b608fb66953be20377087e82f8e8f30d3b1c643f815ca8) |
| The reviewer approves the price of period 2 | [`8e0db708…`](https://stellar.expert/explorer/testnet/tx/8e0db708410fef1985c664720c48c06c6ac186bffa1c62b968772178c96922a8) |
| **The way out:** Ada signs alone and gets a slice of the dollars, gold and euro | [`2558031c…`](https://stellar.expert/explorer/testnet/tx/2558031caab9b2a86537ba8e61b0d1fe60864a85b5079c60e1552035d2636188) |

A second fund, [`CBNSO4SPK5NROWEO6RNTCU6SB4XW77OBYRLPQDYNUSPQT4L3Q7MXMUYH`](https://stellar.expert/explorer/testnet/contract/CBNSO4SPK5NROWEO6RNTCU6SB4XW77OBYRLPQDYNUSPQT4L3Q7MXMUYH),
has been through eight periods with three investors, and one of them left with a slice of everything:
the cash and the euro at once, and the gold, left behind on purpose, was sent on later. Its terms
hold every period open for at least five minutes. The web page's start page links to it, and `npm run long-run` runs another in about an hour.

What the contract refuses changes nothing, so its own record does not have it. The demo and the web page send
refused calls anyway, on purpose, so that the ledger keeps the failed transaction. Stellar's nodes keep the reason with it for seven
days. The web page looks these up for any fund you open: every refused call of the people in it, in red, with a link.

| Shared contract | Address |
| --- | --- |
| Registry, which opens the funds | [`CCREPZZTKSPLBYJGBG5LS4OOLGNCUGS5XRTAJMGJ6NHW7FZ6TKPRHT6W`](https://stellar.expert/explorer/testnet/contract/CCREPZZTKSPLBYJGBG5LS4OOLGNCUGS5XRTAJMGJ6NHW7FZ6TKPRHT6W) |
| Name check, which verifies the proofs | [`CCEWLHPBLAVVQCOFGBRMSYBVBNIGOE54OJUGHZ6PDUZJWAMWQZN6JBDY`](https://stellar.expert/explorer/testnet/contract/CCEWLHPBLAVVQCOFGBRMSYBVBNIGOE54OJUGHZ6PDUZJWAMWQZN6JBDY) |
| The agent's limit: recommend only | [`CCFLKHZOEZ3VKX6GEGEJRDDC22SUVBUPWZMHRIOJVT4XASC7X3GEMOQ4`](https://stellar.expert/explorer/testnet/contract/CCFLKHZOEZ3VKX6GEGEJRDDC22SUVBUPWZMHRIOJVT4XASC7X3GEMOQ4) |
| Test desk, which sells test gold and euro | [`CAIUCM3PN4BTF4DPY57BXVRSRN6TXJJIYUBDWTWJUNFS3YT2AVNLYVDE`](https://stellar.expert/explorer/testnet/contract/CAIUCM3PN4BTF4DPY57BXVRSRN6TXJJIYUBDWTWJUNFS3YT2AVNLYVDE) |
| Witness, which helps the demo record refused calls | [`CDSG37WPTMED2EI4TR4OW5ZYYJD754YRIJQIJ6GIZ33K7TE2JXQ2YHM3`](https://stellar.expert/explorer/testnet/contract/CDSG37WPTMED2EI4TR4OW5ZYYJD754YRIJQIJ6GIZ33K7TE2JXQ2YHM3) |
| Reflector price feed (not ours) | [`CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W`](https://stellar.expert/explorer/testnet/contract/CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W) |
| Reflector feed of crypto exchanges, second for the euro (not ours) | [`CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63`](https://stellar.expert/explorer/testnet/contract/CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63) |

The hash of the code every fund runs is `85b198bb504bcc630d012f86ae9096c20c5c2add514c3151df10ec31de3820de`.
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
- **The gold and euro are ours.** The desk that sells them is our own contract, which makes test tokens at Reflector's live price. A real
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
