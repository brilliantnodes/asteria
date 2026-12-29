// Tax information for one investor and one year: what was sold and what it had cost, what is left,
// and which of the IRS's forms ask for which figure. It is worked out from the ledger, like a
// statement, and it says plainly that it is no tax advice.
import { useState } from "preact/hooks";
import { spansOf, readAsked } from "../../lib/statements.js";
import { taxYearOf } from "../../lib/tax.js";
import { cost, dollars, sharePrice, units, utcDay, utcMoment } from "../format.js";
import { Code, isLocal } from "./code.jsx";
import { fileName, Paper } from "./papers.jsx";
import { useReading } from "./use-reading.jsx";

/** `asked` is the end of its link: whose tax information, and perhaps for which year and up to when. */
export function TaxPaper({ asked, desk, view, fund, close }) {
  const { books, problem } = useReading(desk, view);
  const named = readAsked(asked);
  const own = desk.screen === "investor" ? desk.people.investor?.address : undefined;
  const who = own ?? named?.who;
  const [wanted, setWanted] = useState(named?.who === who ? named : {});
  if (!books) {
    return <Paper title="Tax information" blank close={close}><p role="status">{problem ? `${problem} So there is no tax information.` : "Working it out from the ledger. This takes a few seconds…"}</p></Paper>;
  }
  const { ledger, accounts, readAt } = books;
  const end = Math.min(wanted.until ?? readAt, readAt);
  const years = spansOf(ledger, end).years;
  const year = wanted.id ? years.find(({ id }) => id === wanted.id) : years[0];
  const account = accounts.get(who);
  const it = year && account && worked(account, { ...year, to: Math.min(year.to, end + 1) });
  if (!it) {
    return (
      <Paper title="Tax information" blank close={close}>
        <p role="alert">{account && year ? "Shares came to this wallet from another one, past the fund. The fund does not know what they had cost, so it cannot work this out."
          : "There is nothing here for this wallet and this year."}</p>
      </Paper>
    );
  }
  const link = `${location.href.split("#")[0]}#/fund/${fund.address}/tax/${who}/${year.id}${year.unfinished ? `@${end}` : ""}`;
  const title = `Tax information ${year.id}${year.unfinished ? ", so far" : ""}`;
  const code = desk.house?.share.code ?? "SHARE";
  return (
    <Paper title={title} fund={fund} close={close} extra={(
      <button type="button" class="quiet" onClick={() => saveSheet({ it, who, fund, code, year: year.id })}>Save as Excel</button>
    )} proof={(
      <>
        <Code text={link} label="This tax information as a code to scan" />
        <p class="small">Nobody typed these figures. This page worked them out from the fund's record on Stellar's ledger. <a href={link}>Open
          this paper</a> or scan the code to work it out again. {isLocal() && "The page runs on your own computer now, so the code works only there. "}All
          amounts are in dollars, and all days in UTC.</p>
      </>
    )}>
      <div class="statement-choice no-print">
        <label class="field">Year
          <select value={year.id} onChange={(e) => setWanted({ id: e.currentTarget.value })}>
            {years.map(({ id, unfinished }) => <option key={id} value={id}>{id}{unfinished ? " so far" : ""}</option>)}
          </select>
        </label>
      </div>
      {problem && <p class="problem" role="alert">The fund could not be read again, so this is what it said at {utcMoment(readAt)}. {problem}</p>}
      <p>For the investor with the wallet<br /><span class="address">{who}</span></p>
      <p class="boxed"><b>This is information, not tax advice.</b> The fund does not know which rules apply to you, so please ask a tax adviser.
        And this is a test fund: its money is worth nothing, so nothing here belongs in a real tax return.</p>
      <Figures it={it} code={code} year={year} until={year.unfinished ? end : year.to - 1} />
      <Forms />
    </Paper>
  );
}

const worked = (account, span) => {
  try { return taxYearOf(account, span); } catch { return null; }
};

const signed = (amount) => `${amount > 0n ? "+" : ""}${dollars(amount)}`;

function Figures({ it, code, year, until }) {
  const { short, long, totals, open, closing, highest } = it;
  return (
    <>
      <h3>Shares you sold in {year.id}</h3>
      {it.sales.length === 0
        ? <p>None. You handed in no shares that were paid this year, so there is no gain and no loss to report from sales.</p>
        : (
          <table>
            <thead><tr><th>What</th><th>Acquired</th><th>Sold</th><th class="n">Proceeds</th><th class="n">Cost</th><th class="n">Gain or loss</th></tr></thead>
            <Sales title="Short-term: held for one year or less" sales={short} total={totals.short} code={code} />
            <Sales title="Long-term: held for more than one year" sales={long} total={totals.long} code={code} />
            <tfoot><tr class="total"><td colSpan={3}>All sales</td><td class="n">{dollars(totals.all.proceeds)}</td><td class="n">{dollars(totals.all.cost)}</td><td class="n">{signed(totals.all.gain)}</td></tr></tfoot>
          </table>
        )}
      {it.sales.some(({ inKind }) => inKind) && <p class="small">Shares taken in kind count as sold for what the slice was worth at the last NAV.</p>}

      <h3>What you held {year.unfinished ? `on ${utcDay(until)}` : `at the end of ${year.id}`}</h3>
      <dl>
        <div><dt>Shares, all of one class ({code})</dt><dd>{units(closing.shares)}</dd></div>
        <div><dt>Value{closing.shares > 0n && `, at the last NAV of ${sharePrice(closing.price)}`}</dt><dd>{dollars(closing.value)}</dd></div>
        <div><dt>What these shares had cost</dt><dd>{dollars(it.cost)}</dd></div>
        <div><dt>Highest value in the year{highest.at && `, at the NAV of ${utcDay(highest.at)}`}</dt><dd>{dollars(highest.value)}</dd></div>
      </dl>
      {open.length > 0 && (
        <table>
          <caption>When you bought them</caption>
          <thead><tr><th>Acquired</th><th class="n">Shares</th><th class="n">Cost</th></tr></thead>
          <tbody>{open.map(({ order, bought, shares, cost: paid }) => <tr key={order}><td>{utcDay(bought)}</td><td class="n">{units(shares)}</td><td class="n">{dollars(paid)}</td></tr>)}</tbody>
        </table>
      )}

      <div class="whole">
        <h3>Money between you and the fund in {year.id}</h3>
        <dl>
          <div><dt>You put in</dt><dd>{dollars(it.paidIn)}</dd></div>
          <div><dt>You got back for shares</dt><dd>{dollars(it.paidOut)}</dd></div>
          <div><dt>Dividends, interest and other distributions</dt><dd>none</dd></div>
          <div><dt>Your part of the fund's fees and expenses</dt><dd>{cost(it.fees + it.expenses)}</dd></div>
        </dl>
        <p class="small">Fees and expenses are already taken off the NAV, and so off the figures above.</p>
      </div>
    </>
  );
}

const Sales = ({ title, sales, total, code }) => sales.length > 0 && (
  <tbody>
    <tr><th colSpan={6} scope="rowgroup">{title}</th></tr>
    {sales.map((sale, i) => (
      <tr key={i}><td>{units(sale.shares)} {code}</td><td>{utcDay(sale.bought, true)} {yearOf(sale.bought)}</td><td>{utcDay(sale.sold, true)} {yearOf(sale.sold)}</td>
        <td class="n">{dollars(sale.proceeds)}</td><td class="n">{dollars(sale.cost)}</td><td class="n">{signed(sale.gain)}</td></tr>
    ))}
    <tr><td colSpan={3}>Together</td><td class="n">{dollars(total.proceeds)}</td><td class="n">{dollars(total.cost)}</td><td class="n">{signed(total.gain)}</td></tr>
  </tbody>
);
const yearOf = (seconds) => new Date(seconds * 1000).getUTCFullYear();

const IRS = {
  8949: "https://www.irs.gov/forms-pubs/about-form-8949",
  8621: "https://www.irs.gov/forms-pubs/about-form-8621",
  8938: "https://www.irs.gov/forms-pubs/about-form-8938",
};
const Form = ({ number }) => <a href={IRS[number]} target="_blank" rel="noreferrer">Form {number}</a>;

/** Which figure goes where in the United States, and what the fund cannot give. */
const Forms = () => (
  <div class="whole">
    <h3>If you file in the United States</h3>
    <ul class="rules">
      <li><b><Form number="8949" /> and Schedule D.</b> The sales above, one line for each. When you do not say which shares you sold, the IRS counts
        the oldest as sold first, and so does this paper.</li>
      <li><b><Form number="8621" />.</b> Needed if the fund counts as a foreign corporation that mostly invests (a PFIC). It asks for the class of
        shares, when you got them, and their number and value at the end of the year. For the choice called QEF the fund itself has to
        sign a yearly statement of its income. This fund does not make one.</li>
      <li><b>Schedule K-1.</b> If the fund counts as a partnership, it has to send you this form, and you are taxed on your part of its
        gains even if you sold nothing. This fund does not make one.</li>
      <li><b><Form number="8938" />.</b> Needed above certain amounts of foreign assets. It asks for the highest value in the year.</li>
    </ul>
    <p class="small">Other countries ask for the same dates, costs and proceeds, but may count in another order which shares were sold.</p>
  </div>
);

/** The same rows for a spreadsheet, or for whoever prepares the tax return. */
async function saveSheet({ it, who, fund, code, year }) {
  const { default: writeExcelFile } = await import("write-excel-file/browser");
  const text = (value) => ({ value: String(value), type: String, format: "@" });
  const head = (value) => ({ ...text(value), fontWeight: "bold", backgroundColor: "#e4eaec", wrap: true });
  const number = (n, format = "#,##0.00") => ({ value: Number(n) / 1e7, type: Number, format });
  const date = (at) => ({ value: new Date(at * 1000), type: Date, format: "mm/dd/yyyy" });
  const sales = {
    sheet: "Sales", columns: [{ width: 26 }, { width: 14 }, { width: 14 }, { width: 14 }, { width: 14 }, { width: 14 }, { width: 14 }], data: [
      ["Description", "Date acquired", "Date sold", "Proceeds", "Cost", "Gain or loss", "Term"].map(head),
      ...it.sales.map((sale) => [text(`${Number(sale.shares) / 1e7} ${code}`), date(sale.bought), date(sale.sold), number(sale.proceeds),
        number(sale.cost), number(sale.gain), text(sale.long ? "Long-term" : "Short-term")]),
    ],
  };
  const held = {
    sheet: "Shares held", columns: [{ width: 44 }, { width: 20 }, { width: 14 }], data: [
      ["Acquired", "Shares", "Cost"].map(head),
      ...it.open.map(({ bought, shares, cost: paid }) => [date(bought), number(shares, "#,##0.0000000"), number(paid)]),
      [],
      [text("Shares at the end"), number(it.closing.shares, "#,##0.0000000")], [text("Value at the last NAV"), number(it.closing.value)],
      [text("Highest value in the year"), number(it.highest.value)], [text("Distributions"), number(0n)],
      [text("Part of the fund's fees and expenses"), number(it.fees + it.expenses)],
      [], [text(`${fund.name}, ${year}`)], [text(`Wallet ${who}`)], [text("A test fund, worth nothing. Information, not tax advice.")],
    ],
  };
  const link = document.createElement("a");
  link.href = URL.createObjectURL(await writeExcelFile([sales, held], { fontFamily: "Calibri", fontSize: 11 }).toBlob());
  link.download = `${fileName(fund.name, "tax", year)}.xlsx`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}
