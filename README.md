# Asteria

**A fund where no one moves the money alone.**

In a small investment fund, one person can often set the price, approve it and send the money.
Investors find out later. Asteria is an investment fund whose rules are a Stellar smart contract.
Every price needs two people, every payment needs two people, and only wallets that a compliance
officer approved can hold a share. The ledger refuses anything else, and keeps the refusal.

It also protects the investor from the fund:

- **You can always ask for your slice.** If the people vanish or the price feed dies, an investor signs alone
  and leaves with an exact part of the cash, the gold and the euro.
- **Your name stays private.** The ledger gets a sealed name and a zero-knowledge proof that it is on
  none of the sanctions lists. The contract checks the proof and never learns the name.
- **No wallet needed.** A fingerprint, a face or a screen lock opens an investor account and signs for it.

<img src="docs/refused.png" width="718" alt="A payment to buy gold. The manager signed it, then tried to sign for the reviewer too. The page shows the word Refused, the reason, and a link to the refusal on the ledger.">

Everything here runs on Stellar's test network with money that is worth nothing.

## Who it is for

- **Small and first-time fund managers**, who have to show investors that nobody can act alone.
- **Fund administrators and compliance officers**, who sign with their own key instead of being
  copied on an email.
- **Investors**, who can check the price, the cash and every refused attempt themselves.

## Why it matters

- **Funds fail because of how they are run, more than because of markets.** Research on hedge funds found
  that operational risk explains failure better than financial risk
  ([Financial Analysts Journal, 2009](https://rpc.cfainstitute.org/research/financial-analysts-journal/2009/estimating-operational-risk-for-hedge-funds-the-score)).
  An earlier count of 100 failures put half of them down to operations alone, and most of those involved
  false valuations, misused money or unauthorised trades
  ([Capco, 2003](https://hedgeweek.com/news/study-shows-operational-risk-key-factor-hedge-fund-failures)).
- **Funds are already moving to Stellar.** Tokenized real-world assets there grew from $0.9 billion at the
  end of 2025 to $4.0 billion in August 2026
  ([Cointelegraph](https://cointelegraph.com/news/stellar-tokenized-rwa-market-nears-4b-after-fourfold-2026-growth)).
  Asteria adds what a small manager lacks: a second person that the manager cannot skip.

## How to run

You need [Node.js](https://nodejs.org) 22.12 or newer, and nothing else: no wallet, no account, no key.

```
npm ci && npm run demo
```

This opens a new fund on the test network and takes it through its whole life in about six
minutes: private screening, subscribing, two prices, buying gold and euro, redeeming, leaving with a
slice of everything, and freezing a wallet. Fifteen calls are refused on the way, and each one is shown with its reason. Nearly
every line has a link to its transaction. The keys are made in memory and gone when the demo ends.

To click through it yourself:

```
npm run page
```

This builds the page and opens it in your browser. Press **Open a practice fund**. You get the keys of all five people, kept in that browser tab only.
Sign from the right seat and it works. Sign from the wrong seat and the ledger refuses. The investor can be
your own fingerprint or face, a wallet, or a person made up by the page.

## The rules

| Person | Does | Can never |
| --- | --- | --- |
| Manager | proposes investments and payments | pay anyone alone |
| Administrator | closes the period and proposes the price | approve that price |
| Reviewer | signs every price and every payment as the second person | start one |
| Compliance officer | decides which wallets may hold shares | touch money |
| Screening agent | checks each request against sanctions lists | approve anybody |

- **Screening against the official lists.** The agent compares each name and wallet with the OFAC and
  UN sanctions lists, more than 20,000 entries. It finds other spellings and missing middle names. The
  ledger keeps the fingerprint of each list and of the agent's report, never the finding itself. The
  officer signs exactly the report they read.
- **A proof next to the opinion.** The investor also proves that the sealed name is on none of the
  lists. Without that proof the fund refuses the approval. The officer's only other way is an approval
  with a public reason.
- **One price for everyone.** Orders collect during a period and are dealt together, at a price
  nobody knows when they order.
- **A gate on the way out.** One price pays out at most 10% of the fund. The rest waits its turn,
  oldest first. After 12 periods of waiting, only the cash in the fund sets the limit.
- **A way out that needs nobody.** Shares that have waited longer than the terms allow can be taken in kind: an
  exact slice of the cash and of every asset, with the investor's signature alone. It needs no price, no
  sale and no feed, and those who stay keep exactly what they had. If one token cannot be sent, the investor
  leaves with the others at once and collects that one later.
- **A price that is checked twice.** Each proposed price must be within 1% of the live Reflector feed. The
  euro has a second feed with other sources, and both have to agree. A feed whose price has not moved for a day
  counts as silent. While the feeds are silent the officer has to sign as well, and the price must stay
  within 10% of the last one the fund remembers. If only one of the euro's feeds is silent, the other one is
  held to the same 10%. Between two prices anybody can make the fund ask its feeds, so that
  it notices one that stopped.
- **Payments only to names in the terms.** A payee who is not in the fund's terms cannot be paid,
  whoever signs.
- **A history that shows gaps.** Every step is chained to the one before, so a missing or changed
  step shows.

These numbers are the demo fund's own terms. Each fund sets its own when it opens. The demo fund may
close a period at once, so that nobody has to wait. A real fund sets a minimum, because rushing
through periods would get around the gate. In the same way, a slice in kind can be taken after two minutes
here, and after months in a real fund.

## What it uses from Stellar

1. **Shares are an ordinary Stellar asset** that needs authorization. Stellar itself stops a
   transfer to a wallet nobody approved, even when the fund's contract is not involved.
2. **Money comes in as a Stellar dollar**: a test dollar in the demo, or Circle's testnet USDC.
3. **Reflector** checks the proposed prices of gold and euro inside the contract. In return the fund
   offers its own share price through the same interface (SEP-40), so a lender or an exchange can read it
   the way it reads any other feed.
4. **The agent has a smart account** that the officer owns. Its key can post the fingerprints of the
   lists, recommend, and take the agent's seat when two others have given it, nothing else. The officer
   can switch it off at once.
5. **Buying is one transaction**: the money leaves and the asset arrives together, or neither does.
6. **Zero-knowledge proofs** are checked in the contract with Stellar's own BLS12-381 functions. The proof
   is made in the investor's browser in a few seconds.
7. **Passkeys**: an investor account is a contract that checks a fingerprint or face signature
   (secp256r1) with OpenZeppelin's library.
8. **Many funds from one deployment**: the registry opens each fund as its own contract. Nobody
   owns the registry.

## Check it on the ledger

| Shared contract | Address |
| --- | --- |
| Registry, which opens the funds | [`CCREPZZTKSPLBYJGBG5LS4OOLGNCUGS5XRTAJMGJ6NHW7FZ6TKPRHT6W`](https://stellar.expert/explorer/testnet/contract/CCREPZZTKSPLBYJGBG5LS4OOLGNCUGS5XRTAJMGJ6NHW7FZ6TKPRHT6W) |
| Name check, which verifies the proofs | [`CCEWLHPBLAVVQCOFGBRMSYBVBNIGOE54OJUGHZ6PDUZJWAMWQZN6JBDY`](https://stellar.expert/explorer/testnet/contract/CCEWLHPBLAVVQCOFGBRMSYBVBNIGOE54OJUGHZ6PDUZJWAMWQZN6JBDY) |
| The agent's limit: recommend only | [`CCFLKHZOEZ3VKX6GEGEJRDDC22SUVBUPWZMHRIOJVT4XASC7X3GEMOQ4`](https://stellar.expert/explorer/testnet/contract/CCFLKHZOEZ3VKX6GEGEJRDDC22SUVBUPWZMHRIOJVT4XASC7X3GEMOQ4) |
| Test desk, which sells test gold and euro | [`CAIUCM3PN4BTF4DPY57BXVRSRN6TXJJIYUBDWTWJUNFS3YT2AVNLYVDE`](https://stellar.expert/explorer/testnet/contract/CAIUCM3PN4BTF4DPY57BXVRSRN6TXJJIYUBDWTWJUNFS3YT2AVNLYVDE) |
| Witness, which helps the demo record refused calls | [`CDSG37WPTMED2EI4TR4OW5ZYYJD754YRIJQIJ6GIZ33K7TE2JXQ2YHM3`](https://stellar.expert/explorer/testnet/contract/CDSG37WPTMED2EI4TR4OW5ZYYJD754YRIJQIJ6GIZ33K7TE2JXQ2YHM3) |
| Reflector price feed (not ours) | [`CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W`](https://stellar.expert/explorer/testnet/contract/CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W) |
| Reflector feed of crypto exchanges, second for the euro (not ours) | [`CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63`](https://stellar.expert/explorer/testnet/contract/CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63) |

A complete demo run is in [`CDO475AQOYYV2FBZYFUCTZ6ATWSAX5PKFX6YNNWSQG4CWBAK7TKZS7L3`](https://stellar.expert/explorer/testnet/contract/CDO475AQOYYV2FBZYFUCTZ6ATWSAX5PKFX6YNNWSQG4CWBAK7TKZS7L3). Its main moments:

| What happened | Transaction |
| --- | --- |
| The registry opens the fund | [`efb06e06…`](https://stellar.expert/explorer/testnet/tx/efb06e06c9046bbe05ee6e3c26ee0ce52730c5a944c463f15dac0af3b92b4e0b) |
| Ada asks to be screened, and the ledger gets a seal instead of the name | [`b2c635b7…`](https://stellar.expert/explorer/testnet/tx/b2c635b7aa8b41b4ed66fdb84d0674282ef61acd692bd300d9773cecb62925f1) |
| **Refused:** the agent's key tries to approve an investor | [`58079e0a…`](https://stellar.expert/explorer/testnet/tx/58079e0ad8a3b9b73416a43684c1b9423047534613bb4aafc164c8847300ae22) |
| **Refused:** a made-up proof for an investor | [`49cc411f…`](https://stellar.expert/explorer/testnet/tx/49cc411f6fe0c98b70aea19536708182c410854659afb99e01b471e47cf3ac02) |
| Ada proves that the sealed name is on neither list | [`eb4c44c7…`](https://stellar.expert/explorer/testnet/tx/eb4c44c7ccf1eab31a5edfe49f620f145e1f8203628bc01cfb15c1a7fe6af61a) |
| **Refused by Stellar itself:** shares sent to a stranger | [`2100c981…`](https://stellar.expert/explorer/testnet/tx/2100c98147793ccb11d4be26b0ed203133188e1cdee63fc67313377abc990fc8) |
| The manager proposes to buy gold | [`38d687ce…`](https://stellar.expert/explorer/testnet/tx/38d687ceb25bc9e650ad42ebe504ad769821e8bf9cd9832fc30c0eba14382fb0) |
| **Refused:** the manager countersigns their own payment | [`1b656bb6…`](https://stellar.expert/explorer/testnet/tx/1b656bb6385c941fae9c30241d58abedfd7eac7512ed39e922e57eb1337eb3e4) |
| The reviewer countersigns, and the gold arrives | [`e6d14172…`](https://stellar.expert/explorer/testnet/tx/e6d14172c2361b1f4461fa3468bc2416bdbf41532882f19c75367d95b83564c4) |
| **Refused:** a gold price 5% away from Reflector | [`b6d64174…`](https://stellar.expert/explorer/testnet/tx/b6d64174633f6e484d9f53417a442b36b3fa5fc51fe376ace7d7d91775d32cda) |
| The reviewer approves the price of period 2 | [`746fec6c…`](https://stellar.expert/explorer/testnet/tx/746fec6cc4939b7265e281b5b2ef195fa928221e5790b84c638390d7a44bb809) |
| **The way out:** Ada signs alone and gets a slice of the dollars, gold and euro | [`7741d5d4…`](https://stellar.expert/explorer/testnet/tx/7741d5d418b3ef64974c54efd7a2c9155e274efec761955ea0d35519d495d471) |

A second fund, [`CBNSO4SPK5NROWEO6RNTCU6SB4XW77OBYRLPQDYNUSPQT4L3Q7MXMUYH`](https://stellar.expert/explorer/testnet/contract/CBNSO4SPK5NROWEO6RNTCU6SB4XW77OBYRLPQDYNUSPQT4L3Q7MXMUYH),
has been through eight periods with three investors, and one of them left with a slice of everything:
the cash and the euro at once, and the gold, left behind on purpose, was sent on later. Its terms
hold every period open for at least five minutes. The web page's start page links to it, and `npm run long-run` runs another in about an hour.

The hash of the code every fund runs is `85b198bb504bcc630d012f86ae9096c20c5c2add514c3151df10ec31de3820de`.
Build the contracts as described below, and `npm run check-code` compares your build of all eight
contracts with the code on the ledger. (Built with Rust 1.97.0 and Stellar CLI 30.0.1.)
The web page asks the ledger the same question, and shows no contract that runs other code.
It also compares the key that checks the proofs with [`proof/keys/check.key`](proof/keys/check.key).

`npm run check-fund -- <fund>` looks at any fund from outside, for what its own contract cannot say: whose tokens and
feeds are in its terms, whether what it holds covers its books, whether Stellar counts more shares than
the fund made, and whether any step of its history is missing. Without an address it takes the demo fund. The web page
makes the same comparisons and warns when something differs.

`npm run check-lists` works out the fingerprint and the tree of every list again and compares them with what the
agent posted in the demo fund. `npm run check-lists -- <fund>` does it for any other fund.
`npm run listen -- <fund>` makes a fund ask its price feeds. In a real fund somebody would do this every day.
Anybody can, without a key to the fund.
All addresses and hashes are in [`app/deployment.json`](app/deployment.json).

## Build and test the contracts

The demo does not need this. You need [Rust](https://rustup.rs) with the `wasm32v1-none` target and
the [Stellar CLI](https://developers.stellar.org/docs/tools/cli/install-cli) 30 or newer.

```
stellar contract build --optimize
cargo test
(cd accounts && stellar contract build --optimize && cargo test)
(cd proof && cargo test --release)
npm test
npm run check-code
npm run check-lists
```

Build first: some tests run the compiled contracts. The tests include 12,000 random calls, after
which the fund must still hold what its books say. GitHub builds and tests everything on every change,
on a clean machine, and compares the contracts with the ledger.

`npm run deploy` puts new shared contracts on the test network and rewrites
`app/deployment.json`. It is needed only after Stellar resets the test network. Contracts on Stellar run out
unless somebody pays for more time, so `npm run keep-alive` pays for almost half a year more. Anybody can run it.

## Where things are

| Folder | What is in it |
| --- | --- |
| `contracts/fund` | the fund: screening, dealing, prices, payments, keys, history |
| `contracts/registry` | opens funds and lists them |
| `contracts/name-check` | verifies the proofs about sealed names |
| `contracts/test-desk`, `test-feed`, `witness` | helpers for the test network and the tests |
| `accounts` | the agent's smart account with its recommend-only rule, and the investor account that opens with a passkey |
| `proof` | what is proved about a name, the program that makes the proofs, and its keys |
| `packages/fund-terms` | the terms and roles that the fund and the registry share |
| `app/demo.js`, `app/long-run.js` | the demo, and the run through eight periods |
| `app/lib` | the code they share with the web page |
| `app/page` | the web page |
| `app/lists`, `app/update-lists.js` | the sanctions lists, and how they are fetched |
| `app/proof`, `app/prover.js` | the proof program as the browser and the demo load it |
| `docs` | the picture on this page |

## What it does not do

- It has had no outside audit. Do not use it with real money.
- The sanctions lists are copies: OFAC of 18 December 2026 and UN of 24 December 2026. `npm run lists`
  fetches the newest. A third, short list of made-up names lets you see a match on the web page
  without naming a real person.
- The name check compares letters. It holds up some people with common names, which is why a person
  decides, and it can miss a spelling that is very different. A name with letters other than a to z and
  their accents cannot be compared, so the agent never recommends it.
- OFAC lists crypto wallets, but none on Stellar so far, so today only names can match.
- It counts one dollar token as one US dollar.
- The proof covers exact names only, after spelling is tidied up (word order, capitals, accents, characters
  that cannot be seen). A hyphen in the middle of a word is enough to get past it. Close
  matches stay the work of the agent and the officer. The proof shows that the sealed name is on no list. That
  the sealed name is the investor's real name is for the officer to check, as with any passport.
- The keys of the proof system came from one run on one computer, and the random numbers were thrown away. Somebody
  who had kept them could make false proofs. A real fund would use a setup shared by many people.
- The agent posts the lists. It could post a false one, and then a proof would show nothing. Anyone can see that
  with `npm run check-lists`, but the contract cannot.
- The officer can approve a wallet without the agent or a proof, for instance an honest investor with a
  listed person's name. The reason they give is public.
- One officer key is enough to freeze wallets, and a frozen wallet cannot leave. A bad officer can also object to their
  own replacement. They can lock investors in, but not take anything.
- An approval that has run out stops new orders at once. Shares can still be sent to that wallet until somebody ends
  the approval, which anybody may do from then on.
- An investor whose order nobody prices can take it back after seven days. By then they may have seen the price that
  is waiting for approval.
- Whoever opens a fund makes its share first. If they made shares by hand before that, the contract cannot see it. `npm run check-fund`
  and the web page can, because Stellar counts them.
- An investor who takes a slice in kind receives gold and euro tokens, not only dollars. The officer can still stop
  a frozen wallet from leaving, and the ledger shows it.
- Gold has only one feed on the test network. On 23 and 24 December 2026 that feed repeated one gold price for
  more than twenty hours, each time as if it were new. This is why the fund looks at movement too: a price that has stood still for a day no longer counts.
- The fund counts that day from the moment it first hears the price. If nobody makes it listen between two
  prices, a feed that stopped weeks ago looks alive once.
- While one of the euro's two feeds is silent, the other one can move the price by up to 10% with each NAV, and the
  officer does not have to sign. This holds only while the fund owns euro, because a NAV remembers no price for
  an asset that the fund does not hold. For the very first trade one feed is enough.
- If the market moves by more than 10% while a feed is silent, the fund accepts no honest price until the feed returns.
  Otherwise three people could walk the price anywhere. Investors can still take back an order that was not
  priced, or leave in kind. The 10% counts from the last live price that both feeds agreed on or that a NAV
  used. A trade sets it too, but not while one of two feeds is silent. Gold has one feed, so a jump of more
  than 10% counts only once a NAV or a trade used it.
- One wrong gold price can have the same effect. If the feed once reports a price between 9.1% and 10% too low while
  the fund listens, the fund remembers it. Should the feed then fall silent before the next NAV or
  trade, honest prices are refused until it returns.
- A feed that fails does not stop the fund, but one that uses up all the computing a transaction may do
  stops every NAV and trade until it is repaired. Leaving in kind still works, because it asks no feed.
- The limit on trading costs compares each trade with the feeds. A manager and a reviewer who can also push the only
  feed that is left could buy high and sell low without reaching it.
- Nobody who has held a role in a fund can be given another one, so that no one signs twice. The contract
  compares keys. It cannot see that two keys belong to one person.
- A role changes hands with a second person's approval and a waiting time. Whoever holds the old
  key can object, so a stolen key can block its own replacement. It still cannot move money alone.
- An account that opens with a passkey cannot send transactions itself. On the web page the practice fund's
  management company sends them and pays the fee, and can change nothing in them.
- The web page's wallet button is written for Varial (formerly Freighter). It has been tested with a
  stand-in for the wallet, not yet with the real extension.

Asteria is a software project. It has no link to Asteria Investment Managers, Asteria Vision Fund or
any other firm with that name, and nothing here is an offer to invest.

## Licence

The code is open source under the [Apache License 2.0](LICENSE). The name Asteria, the logo, the pictures, the
video and the texts that describe the project are not part of that: all rights reserved.

Copyright 2026 Brilliant Nodes

Built by Brilliant Nodes, on Stellar
