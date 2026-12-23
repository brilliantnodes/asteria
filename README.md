# Asteria

**A fund where no one moves the money alone.**

In a small investment fund, one person can often set the price, approve it and send the money.
Investors find out later. Asteria is an investment fund whose rules are a Stellar smart contract.
Every price needs two people, every payment needs two people, and only wallets that a compliance
officer approved can hold a share. The ledger refuses anything else, and keeps the refusal.

Everything here runs on Stellar's test network with money that is worth nothing.

## Who it is for

- **Small and first-time fund managers**, who have to show investors that nobody can act alone.
- **Fund administrators and compliance officers**, who sign with their own key instead of being
  copied on an email.
- **Investors**, who can check the price, the cash and every refused attempt themselves.

## How to run

You need [Node.js](https://nodejs.org) 22.12 or newer, and nothing else: no wallet, no account, no key.

```
npm ci && npm run demo
```

This opens a new fund on the test network and takes it through its whole life in about four
minutes: screening, subscribing, two prices, buying gold and euro, redeeming, and freezing a
wallet. Eleven calls are refused on the way, and each one is shown with its reason. Every line has a
link to its transaction. The keys are made in memory and gone when the demo ends.

To click through it yourself:

```
npm run page
```

Press **Open a practice fund**. You get the keys of all five people, kept in that browser tab only.
Sign from the right seat and it works. Sign from the wrong seat and the ledger refuses.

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
  ledger keeps the fingerprint of each list and of the agent's report, never the finding itself.
- **One price for everyone.** Orders collect during a period and are dealt together, at a price
  nobody knows when they order.
- **A gate on the way out.** One price pays out at most 10% of the fund. The rest waits its turn,
  oldest first. After 12 periods of waiting, only the cash in the fund sets the limit.
- **A price that is checked.** Each proposed price must be within 1% of the live Reflector feed. If
  the feed is silent, the officer has to sign as well.
- **Payments only to names in the terms.** A payee who is not in the fund's terms cannot be paid,
  whoever signs.
- **A history that shows gaps.** Every step is chained to the one before, so a missing or changed
  step shows.

These numbers are the demo fund's own terms. Each fund sets its own when it opens.

## What it uses from Stellar

1. **Shares are an ordinary Stellar asset** that needs authorization. Stellar itself stops a
   transfer to a wallet nobody approved, even when the fund's contract is not involved.
2. **Money comes in as a Stellar dollar**: a test dollar in the demo, or Circle's testnet USDC.
3. **Reflector** checks the proposed prices of gold and euro inside the contract.
4. **The agent has a smart account** that the officer owns. Its key can only recommend, and the officer
   can switch it off at once.
5. **Buying is one transaction**: the money leaves and the asset arrives together, or neither does.
6. **Many funds from one deployment**: the registry opens each fund as its own contract. Nobody
   owns the registry.

## Check it on the ledger

| Shared contract | Address |
| --- | --- |
| Registry, which opens the funds | [`CB6GE7FMQLRXMFJKZONW2GKIOTPXQRIYMEPF45YXYE5LEV4XG73PY3PY`](https://stellar.expert/explorer/testnet/contract/CB6GE7FMQLRXMFJKZONW2GKIOTPXQRIYMEPF45YXYE5LEV4XG73PY3PY) |
| Test desk, which sells test gold and euro | [`CBW6JZLTFBYZVJ4JEWNKJTUZWHZJRSPWUBOXGJJNW6BJHS3XXWDOJ3XN`](https://stellar.expert/explorer/testnet/contract/CBW6JZLTFBYZVJ4JEWNKJTUZWHZJRSPWUBOXGJJNW6BJHS3XXWDOJ3XN) |
| The agent's limit: recommend only | [`CDMDF4GARHSKYF7WXPKO677HBBUVIKLZ56KQLKAIKYWE2ZGUM5GTCBGO`](https://stellar.expert/explorer/testnet/contract/CDMDF4GARHSKYF7WXPKO677HBBUVIKLZ56KQLKAIKYWE2ZGUM5GTCBGO) |
| Witness, which helps the demo record refused calls | [`CC7POYFMEO6PFBUSPC7IU6QNFFQRJYTYTGNKWNF6XGLFNXICWGXVUB25`](https://stellar.expert/explorer/testnet/contract/CC7POYFMEO6PFBUSPC7IU6QNFFQRJYTYTGNKWNF6XGLFNXICWGXVUB25) |
| Reflector price feed (not ours) | [`CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W`](https://stellar.expert/explorer/testnet/contract/CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W) |

A complete demo run is in [`CC2S34Y7GPA3VOXM4OOKCVKFYKFARQYZ6RHNZA7RHZTJKQBE2FBXHPXO`](https://stellar.expert/explorer/testnet/contract/CC2S34Y7GPA3VOXM4OOKCVKFYKFARQYZ6RHNZA7RHZTJKQBE2FBXHPXO). Its main moments:

| What happened | Transaction |
| --- | --- |
| The registry opens the fund | [`f729a57f…`](https://stellar.expert/explorer/testnet/tx/f729a57f3fcc417b0c87a06a047b75784246b3c38b1003664e4b07c6df3d4675) |
| **Refused:** the agent's key tries to approve an investor | [`5614432d…`](https://stellar.expert/explorer/testnet/tx/5614432d623f36951479933a966900528995475d79ad5716e27dc1729d81f4d7) |
| The officer approves the investor | [`a41914d6…`](https://stellar.expert/explorer/testnet/tx/a41914d6d41b5c98229676133b5e02417db2135e748dd4ad21096a0f4009d57a) |
| **Refused by Stellar itself:** shares sent to a stranger | [`b4336474…`](https://stellar.expert/explorer/testnet/tx/b433647424b93812c4dda7c2da3e1d381a3147fad605e6bd13b9658536b53589) |
| The manager proposes to buy gold | [`9bc30240…`](https://stellar.expert/explorer/testnet/tx/9bc3024046d2040f8d0832646a5b896c3cbaf963785260bd431f4a992a09ec26) |
| **Refused:** the manager countersigns their own payment | [`b9488357…`](https://stellar.expert/explorer/testnet/tx/b94883571c6c6c3878c024fa4ccd3d2802051f4ae3feb109e46deb091a1691d6) |
| The reviewer countersigns, and the gold arrives | [`1b17677e…`](https://stellar.expert/explorer/testnet/tx/1b17677ed27a26487352d4c137b7e2f0669f5c1257751f582c1120913ad653b1) |
| **Refused:** a gold price 5% away from Reflector | [`df18fdc0…`](https://stellar.expert/explorer/testnet/tx/df18fdc0de770e28a6e4ab2c5d15a79c726c3848ea3a786e983728e55f2be0d8) |
| The reviewer approves the price of period 2 | [`14744f88…`](https://stellar.expert/explorer/testnet/tx/14744f8846734e155b2bcd24795d0df819c3e0b63020292942b26b80091c2ae8) |

The hash of the code every fund runs is `84a2a66f694d6d33de9745f4acb631d8ba4213fa83b129dfcb519c9af0c446cb`.
Build the contracts as described below, and `sha256sum target/wasm32v1-none/release/fund.wasm` gives
the same hash: the code here is the code on the ledger. (Built with Rust 1.97.0 and Stellar CLI 30.0.1.)
In the same way, `sha256sum app/lists/ofac.json` gives the fingerprint that the agent posts for that list.
All addresses and hashes are in [`app/deployment.json`](app/deployment.json).

## Build and test the contracts

The demo does not need this. You need [Rust](https://rustup.rs) with the `wasm32v1-none` target and
the [Stellar CLI](https://developers.stellar.org/docs/tools/cli/install-cli) 30 or newer.

```
stellar contract build --optimize
cargo test
(cd agent && stellar contract build --optimize && cargo test)
npm test
```

Build first: some tests run the compiled contracts. The tests include 8,000 random calls, after
which the fund's books must still equal what it holds.

`npm run deploy` puts new shared contracts on the test network and rewrites
`app/deployment.json`. It is needed only after Stellar resets the test network.

## Where things are

| Folder | What is in it |
| --- | --- |
| `contracts/fund` | the fund: screening, dealing, prices, payments, keys, history |
| `contracts/registry` | opens funds and lists them |
| `contracts/test-desk`, `test-feed`, `witness` | helpers for the test network and the tests |
| `agent` | the agent's smart account and the rule that it can only recommend |
| `packages/fund-terms` | the terms and roles that the fund and the registry share |
| `app/demo.js`, `app/lib` | the demo, and the code it shares with the web page |
| `app/page` | the web page |
| `app/lists`, `app/update-lists.js` | the sanctions lists, and how they are fetched |

## What it does not do

- It has had no outside audit. Do not use it with real money.
- The sanctions lists are copies: OFAC of 18 December 2026 and UN of 23 December 2026. `npm run lists`
  fetches the newest. A third, short list of made-up names lets you see a match on the web page
  without naming a real person.
- The name check compares letters. It holds up some people with common names, which is why a person
  decides, and it can miss a spelling that is very different.
- OFAC lists crypto wallets, but none on Stellar so far, so today only names can match.
- It counts one dollar token as one US dollar.
- Names given for screening are public. Use a reference, not a legal name.
- A role changes hands with a second person's approval and a waiting time. Whoever holds the old
  key can object, so a stolen key can block its own replacement. It still cannot move money alone.
- The web page's wallet button is written for Varial (formerly Freighter). It has been tested with a
  stand-in for the wallet, not yet with the real extension.

Asteria is a software project. It has no link to Asteria Investment Managers, Asteria Vision Fund or
any other firm with that name, and nothing here is an offer to invest.

Copyright 2026 Brilliant Nodes. All rights reserved.

Built by Brilliant Nodes, on Stellar
