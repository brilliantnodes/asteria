# Every limit we know of

Asteria runs on the test network and has had no outside audit. These are the limits we found ourselves, or that
reviewers of the code found. The five that matter most are also in the [README](../README.md).

## Who has to be trusted, and with what

- One officer's key is enough to freeze wallets, and a frozen wallet cannot leave, not even in kind. A bad officer can also object to
  their own replacement. They can lock investors in, but not take anything, and the ledger shows it.
- The officer can approve a wallet without the agent or a proof, for instance an honest investor with a
  listed person's name. The reason they give is public.
- The agent posts the lists. It could post a false one, and then a proof would show nothing. Anyone can see that
  with `npm run check-lists`, but the contract cannot.
- Nobody who has held a role in a fund can be given another one, so that no one signs twice. The contract
  compares keys. It cannot see that two keys belong to one person.
- A role changes hands with a second person's approval and a waiting time. Whoever holds the old
  key can object, so a stolen key can block its own replacement. It still cannot move money alone.
- The agent's smart account belongs to one officer. When the officer changes, the new one needs a new agent account.
- In the demo and in a practice fund, one computer holds all the practice keys. A fund run with other people has one key on each device.
- Whoever sees the link to a shared table can take a free seat. The link gives away no key, and everybody sees who sits where
  before the fund opens. The person who opens it keeps the seats that nobody took, and runs the screening agent. Their browser and
  the others' keep these keys until its data is cleared, so do not use a shared computer.
- A shared fund has been tested with four browsers on one computer, one of them with a stand-in for a fingerprint reader. It has not been tried with a real device for each person yet.
- In a shared fund the investor's name and the agent's private file go from person to person as a note to copy. How they send it is up to them.

## Screening and names

- The sanctions lists are copies: OFAC of 18 December 2026 and UN of 27 December 2026. `npm run lists`
  fetches the newest. A third, short list of made-up names lets you see a match on the web page
  without naming a real person.
- The agent compares letters. It holds up some people with common names, and it can miss a spelling that is very
  different. A name with letters other than a to z and their accents cannot be compared, so the web page asks for another
  spelling and the agent never recommends it.
- OFAC lists crypto wallets, but none on Stellar so far, so today only names can match.
- The proof covers exact names only, after spelling is tidied up (word order, capitals, accents, characters
  that cannot be seen). A hyphen in the middle of a word is enough to get past it. Close matches stay the work of the agent
  and the officer.
- The proof shows that the sealed name is on no list. That the sealed name is the investor's real name is for the officer
  to check, as with any passport.
- The keys of the proof system came from one run on one computer, and the random numbers were thrown away. Somebody
  who had kept them could make false proofs. A real fund would use a setup shared by many people.

## Shares

- An approval that has run out stops new orders at once. Shares can still be sent to that wallet until somebody ends
  the approval, which anybody may do from then on.
- Freezing a wallet, or ending its approval, stops its payments but does not cancel an offer it already has on Stellar's exchange. Such an
  offer can still be filled, by another approved wallet. `npm run check-fund` and the web page point such offers out.
- Whoever opens a fund makes its share first. Before that they can make shares by hand or let wallets in, and until the
  issuer's key is switched off they can take the lock off the share. The contract cannot see it. `npm run check-fund` and
  the web page can, and warn.
- Shares sent straight to the fund's address, instead of being handed in, are lost, and so is what they stood for.

## Leaving

- Leaving in kind takes the waiting time in the terms: two minutes in the practice funds, months in a real one.
- An investor who takes a slice in kind receives gold and euro tokens, not only dollars.
- One NAV pays out at most 10% of the fund, but always at least ten dollars if the cash is there, so a very small fund can pay out more than a tenth.
- An investor whose order nobody deals can take it back after seven days. By then they may have seen the NAV that
  is waiting for approval.
- When a redemption is overdue the fund may not invest before it is paid. That rule looks at the oldest period only. If its
  investor leaves in kind, the rule pauses until the next NAV, even if others are overdue too.
- When everybody has left, a fund can still owe a fee for the time before. The next investor's money pays part of it.
- A real fund sets how long a period has to stay open, because rushing through periods would get around the gate.

## NAV and prices

- It counts one dollar token as one US dollar.
- Gold and euro are test tokens from our own desk, which sells them at Reflector's live price plus 0.05%, and buys them back at 0.05% less.
- The NAV uses the prices of the moment in which the period closes. So whoever closes it picks that moment. The administrator
  should always do it at the same time, for example at 23:59 UTC on the last working day of the month. The contract does not know working days. In a real
  fund the terms should let nobody close early. The practice funds may close at once, so that nobody has to wait.
- "The moment of the close" means the newest price that the feed has then. The contract takes one that is up to 15 minutes old.
- The administrator and the reviewer have three days to sign. Until then they can see where the market goes, and could
  decide not to sign. They cannot change a price. After three days the period has to be closed again at new prices.
- The administrator can close a period again when a price was wrong or missing, or after the reviewer has rejected the NAV. Two people who agree
  could use that to wait for a better price. Each time is in the public record, but nothing forbids it.
- Money and trades between the close and the signature do not change the closed NAV. Somebody who leaves in kind in that time gets
  their slice of what the fund owns at that moment.
- Gold has only one feed on the test network. From 23 to 25 December 2026 that feed repeated one gold price, each
  time as if it were new. This is why the fund looks at movement too: a price that has stood still for a day no longer counts.
- The fund counts that day from the moment it first hears the price. If nobody makes it listen between two
  closes, a feed that stopped weeks ago looks alive once. `npm run listen -- <fund>` makes a fund ask.
- While one of the euro's two feeds is silent, the other one can move the price by up to 10% with each NAV, and the
  officer does not have to sign. This holds only while the fund owns euro, because a NAV remembers no price for
  an asset that the fund does not hold. For the very first trade one feed is enough.
- If the market moves by more than 10% while a feed is silent, the fund accepts no honest price until the feed returns.
  Otherwise three people could walk the price anywhere. Investors can still take back an order that was not
  dealt, or leave in kind.
- One wrong gold price can have the same effect. If the feed once reports a price between 9.1% and 10% too low while
  the fund listens, the fund remembers it. Should the feed then fall silent, honest prices are refused until it returns.
- A feed that fails does not stop the fund, but one that uses up all the computing a transaction may do
  stops every close and trade until it is repaired. Leaving in kind still works, because it asks no feed.

## Trades

- Within 1% of the live price the manager needs nobody. A manager who works together with the desk could lose the fund a little on each
  trade. All bills and trading losses together may not pass 1% of the fund in one period. Then every further one is refused, even with two signatures.
- If the live price has jumped since the fund last looked, a trade needs the reviewer too, even close to that price.
- The limit on trading costs compares each trade with the feeds. A manager who can also push the only feed that is left, or
  trades while a feed is slow, could buy high and sell low without reaching it.
- The notice above 0.5% is made by the web page. The deviation itself is on the ledger with every trade.

## The record of refused calls

- A wallet normally stops a call that is bound to fail, so it never reaches the ledger. The demo and the web page send such calls on
  purpose. Only those leave a trace.
- The ledger keeps the failed transaction, and Stellar's nodes keep the reason with it for seven days. After that the web page
  still shows that the call was refused, but not why.
- The web page looks for refused calls of the people in the fund. A stranger's refused call is on the ledger too, but
  not in the page's list.
- A call from an account that opens with a passkey is checked first and not sent if it would fail, so its refusal is only shown.

## Statements and the auditor's file

- A statement counts what went through the fund: orders, NAVs, fees and expenses. Shares that one approved wallet
  sends to another directly are not in it. The statement warns when the wallet holds more or fewer shares today than
  its orders explain, and there is none for a wallet that handed in shares it got that way. If the same number came
  and went, nothing shows.
- A redemption counts from the NAV that paid it, not from the day the investor collects the money. Months and years
  are in UTC.
- Values between two NAVs use the last one. An investor's part of the fee and the expenses is worked out from the
  shares held when they were charged.
- On the page an investor finds only their own statement and their own file for an auditor. The fund's people can choose whose
  statement they see, and only the manager gets the file of the whole fund. That is tidiness, not
  secrecy: the ledger is public, so anybody who knows the fund can work out any wallet's statement. It shows the wallet,
  never the name.
- The seal covers the steps, not their amounts. Playing the history again checks most of them, but not every expense,
  nor what the fund holds of each asset. Somebody could even write a whole false file that agrees with itself. So only
  the comparison with the ledger shows that a file is genuine, and `--offline` leaves that out.
- The auditor's workbook is for reading, and anybody can edit a workbook. The check works on the computer's copy. Links to
  transactions are only in it as far as Stellar's nodes still know them, about seven days. The steps themselves stay.
- Once the fund has gone on, the ledger has only its newer totals. The check then compares every step, NAV, order
  and finished transaction of the file, and says what it could not compare.
- Anybody may ask to be screened, and the fund's history names them only once they are answered. The page finds such a
  wallet through the share it accepted, or for a week through the fund's announcements. An account that is a contract
  and has waited longer than that is not found. Then the history looks incomplete and there are no statements until
  the agent or the officer answers.
- **The tax paper is information, not tax advice**, and no accountant has looked at it. It uses "first in, first out", which the IRS takes when nobody
  names the shares they sold ([IRS](https://www.irs.gov/faqs/capital-gains-losses-and-sale-of-home/stocks-options-splits-traders/stocks-options-splits-traders-1)). It does not know
  the investor's country, status or other holdings. Depending on how a real fund is set up, a US investor may need other forms, which only the fund's
  own tax adviser can prepare: Form 8621 for a foreign investment company, or a Schedule K-1 from a partnership.
- Days on it are days in UTC, and all amounts are in test dollars.
- **The factsheet follows the content standards of FINRA Rule 2210 and SEC Rule 482 as we read them.** No lawyer, FINRA or the SEC has
  looked at it. FINRA's rules bind brokers in the United States, and this fund has none.
- "Save as PDF" draws the paper again in the browser. It has been tested in Chrome only.
- The dates of an auditor's file cut its tables, not its proof: the sums at the start and the end of the period are worked out from the
  whole history. The fiscal year is the calendar year.

## Accounts and wallets

- An account that opens with a passkey cannot send transactions itself. On the web page the practice fund's
  management company sends them and pays the fee, and can change nothing in them.
- If every device of a passkey account is lost, the account is lost. The web page can add up to five devices and remove a lost one, with
  the approval of one that is left. Phones and password managers often copy a passkey to the owner's other devices.
- The web page remembers a passkey account in the browser that opened it. The contract would accept a second device anywhere, but the page has no way yet to
  open the account in another browser.
- On some Windows PCs the browser offers only a phone or a security key, because Windows there cannot make the kind of key that Stellar checks.
- The wallet button is written for Varial (formerly Freighter), and a real one has connected, asked to be screened, invested and collected its shares. Leaving has only been tested with a stand-in.
- An investor account has been opened and used with a real fingerprint. Circle's test USDC has only been tried with a stand-in.
