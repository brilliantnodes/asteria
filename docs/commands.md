# The other commands

| Command | What it does |
| --- | --- |
| `npm run long-run` | takes a new fund with three investors through eight periods, in about 35 minutes |
| `npm run listen -- <fund>` | makes a fund ask its price feeds, so that it notices one that stopped. In a real fund somebody would do this every day. Anybody can, without a key to the fund |
| `npm run lists` | fetches the newest OFAC and UN lists |
| `npm run keep-alive` | pays for the shared contracts to stay on the ledger for almost half a year more. Anybody can |
| `npm run deploy` | puts new shared contracts on the test network and rewrites `app/deployment.json`. Needed only after Stellar resets the test network |
| `npm run test:page` | clicks through the web page in Chrome, on the test network, lets four browsers run one fund together, replaces a lost device, invests from a new wallet and reads the papers, in about ten minutes. `CHROME_PATH` names another browser |

## What the checks look at

`npm run check-code` compares your build of all eight contracts with the code on the ledger. Build them first, with Rust 1.97.0 and
Stellar CLI 30.0.1. It also compares the key that checks the proofs with [`proof/keys/check.key`](../proof/keys/check.key).
The web page asks the ledger the same question, and shows no contract that runs other code.

`npm run check-fund -- <fund>` looks at a fund from outside, for what its own contract cannot say:

- whose tokens, price feeds, desk and name check are in its terms
- whether what it holds covers its books
- whether Stellar counts more shares than the fund made
- whether the share still needs an approval, its issuer's key is switched off, and nobody but approved wallets can hold it
- whether any step of its history is missing or changed

Without an address it takes the demo fund. The web page makes the same comparisons and warns when something differs.

`npm run check-file -- <file>` checks the history that an auditor gets. On the manager's screen, **File for an auditor** saves a year or any
other days as an Excel workbook to read, and **a copy for a computer** saves the whole history for this command. From the file alone:

- whether the steps give the seal in the file
- whether every NAV follows from what the fund held at the prices of the close, less the fee it owed
- whether the orders and NAVs, played again from the first step, end at the fund's shares and net assets

Then it reads the fund again and compares. With `--offline` it stops before that, and cannot say whether the file is genuine. One such file is in
[`app/test/files`](../app/test/files/eight-periods.json).

`npm run check-lists -- <fund>` works out the fingerprint and the tree of every list again, and compares them with what the
agent posted in that fund.
