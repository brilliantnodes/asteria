import { useEffect, useState } from "preact/hooks";
import { concerns } from "../lib/books.js";
import { contractPage } from "../lib/network.js";
import { SEATS } from "../lib/house.js";
import { NO_READER, passkeysWork } from "../lib/passkey.js";
import { FUND } from "../lib/statements.js";
import { useDesk } from "./desk.js";
import { useProof } from "./proof.js";
import { inSentence, roleName, short, stepName } from "./format.js";
import { jump } from "./jump.js";
import { WALLET_PAGE } from "./wallet.js";
import { Dealing } from "./parts/dealing.jsx";
import { Devices } from "./parts/devices.jsx";
import { Cycle } from "./parts/cycle.jsx";
import { Documents } from "./parts/documents.jsx";
import { Factsheet, Record } from "./parts/factsheet.jsx";
import { nextStep } from "./parts/next.js";
import { ContractNote } from "./parts/papers.jsx";
import { Masthead } from "./parts/masthead.jsx";
import { NavChart } from "./parts/nav-chart.jsx";
import { Payments, PaymentTable } from "./parts/payments.jsx";
import { Performance } from "./parts/performance.jsx";
import { Safety } from "./parts/safety.jsx";
import { LetTheAgentIn, Screening } from "./parts/screening.jsx";
import { Elsewhere, EVERYBODY, isFor, ScreenBar, useScreen } from "./parts/screens.jsx";
import { Answer, OnLedger } from "./parts/signature.jsx";
import { Account } from "./parts/account.jsx";
import { Books } from "./parts/books.jsx";
import { Holdings } from "./parts/holdings.jsx";
import { Investors } from "./parts/investors.jsx";
import { StatementPaper } from "./parts/statement.jsx";
import { FactsheetPaper } from "./parts/factsheet-paper.jsx";
import { TaxPaper } from "./parts/tax-paper.jsx";
import { Portfolio } from "./parts/portfolio.jsx";
import { ForManager, ForReviewer, useNotices } from "./parts/notices.jsx";
import { NavTable, Valuation } from "./parts/valuation.jsx";

const SEATS_BY_NAME = [...SEATS, "investor"];
const SECTIONS = {
  screening: { title: "Screening", roles: ["investor", "agent", "officer"], whose: "The investor, the screening agent and the compliance officer", about: "Only wallets that a person approved can hold a share.", Part: Screening },
  investors: { title: "Investors", roles: ["officer"], whose: "Only the fund's own people: the compliance officer", about: "Everybody who asked to be screened, and where they stand.", Part: Investors },
  dealing: { title: "Dealing", roles: ["investor"], whose: "The investor", about: "Everyone who comes or goes in a period gets the same NAV.", Part: Dealing },
  account: { title: "Your subscriptions and redemptions", roles: ["investor"], whose: "The investor", about: "All of them since you came in, with what each was worth.", Part: Account },
  valuation: { title: "Pricing", roles: ["administrator", "reviewer"], whose: "Only the fund's own people: administrator and reviewer", about: "One person proposes the NAV, another approves it.", Part: Valuation },
  books: { title: "The fund's books", roles: ["administrator"], whose: "Only the fund's own people: the administrator", about: "The NAV of every period, and who holds what.", Part: Books },
  performance: { title: "Performance", roles: ["manager"], whose: "Only the fund's own people: the manager", about: "The NAV over time, and the profit or loss today, this month and this year.", Part: Performance },
  holdings: { title: "What the fund owns", roles: ["manager"], whose: "Only the fund's own people: the manager", about: "Every asset of the fund, at live prices.", Part: Holdings },
  payments: { title: "Transactions", roles: ["manager", "reviewer"], whose: "Only the fund's own people: manager and reviewer", about: "Near the live price the manager trades alone. Everything else needs the reviewer too.", Part: Payments },
  safety: { title: "Try to break it", roles: ["investor", "officer"], whose: "The investor and the compliance officer", about: "Go around the fund, freeze a wallet, or let everybody disappear.", Part: Safety },
};

/** `paper` is the kind of paper that the link asks for, if any, and `asked` says which one. */
export function Fund({ address, paper: linked, asked }) {
  const whole = useDesk(address);
  const desk = { ...whole, ...useScreen(whole), ...useNotices(whole), ...useProof(whole) };
  const { view, house, problem, people } = desk;
  const [paper, setPaper] = useState(linked ? { kind: linked, asked } : null);
  useEffect(() => { if (linked) setPaper({ kind: linked, asked }); }, [linked, asked]);
  if (problem) {
    return (
      <>
        <Masthead />
        <main class="message">
          <h1>This fund cannot be read</h1>
          <p>{problem}</p>
          <p><button type="button" onClick={() => location.reload()}>Try again</button> <a href="#/">Back to the start</a></p>
        </main>
      </>
    );
  }
  if (!view) return <><Masthead /><main class="message"><p role="status">Reading the fund from the ledger…</p></main></>;

  const fund = { name: view.sheet.name, address };
  const next = house && nextStep(desk, view);
  const onPaper = { desk, view, fund, close: () => setPaper(null) };
  const seats = [...Object.entries(view.roles), ...(desk.applicant ? [["investor", desk.applicant]] : [])];
  const nameOf = (who) => {
    const seat = seats.find(([, holder]) => holder === who);
    if (seat) return roleName(seat[0]);
    return who === address ? "The fund" : short(who);
  };

  return (
    <>
      <Masthead title={<h1 class="fund-name">{fund.name}</h1>}>
        <div class="fund-head">
          <p>An investment fund whose rules are the contract <a href={contractPage(address)} target="_blank" rel="noreferrer">{short(address)}</a></p>
          {house?.shared && <p>You are {mySeats(house)}. The others sign on their own devices, and this page follows them.</p>}
          {!next && <p>You are reading this fund. To sign in it, <a href="#/">open one of your own</a>.</p>}
        </div>
      </Masthead>
      <main class={house ? "fund" : "fund is-visited"} data-seat={next && desk.screen}>
        {view.doubts.length > 0 && (
          <div class="doubts" role="note">
            <p><b>Look twice.</b> This fund runs the same code, but whoever opened it chose other terms:</p>
            <ul>{view.doubts.map((doubt) => <li key={doubt}>{doubt}</li>)}</ul>
          </div>
        )}
        {next && <ScreenBar desk={desk} turn={next.seat} />}
        {next && (
          <div class="next" role="status">
            <span><NextLine desk={desk} next={next} /></span>
            <Latest desk={desk} steps={view.steps} roles={view.roles} />
          </div>
        )}

        {house && isFor(desk, "manager") && <ForManager desk={desk} view={view} />}
        {house && isFor(desk, "reviewer") && <ForReviewer desk={desk} view={view} />}

        <Documents key={desk.screen} desk={desk} view={view} investor={people.investor?.address} show={(kind, which) => setPaper({ kind, asked: which })} />

        <div class="work">
          {house
            ? Object.entries(SECTIONS).filter(([id, { roles }]) => isFor(desk, ...roles) || (id === "valuation" && view.waitingNav && isFor(desk, "officer"))).map(([id, { title, roles, whose, about, Part }]) => (
              <section key={id} id={id} data-seat={roles.includes(desk.screen) ? desk.screen : roles[0]} class={next.section === id ? "sheet is-next" : "sheet"} aria-labelledby={`${id}-title`}>
                {desk.screen === EVERYBODY && <p class="whose">{whose}</p>}
                <h2 id={`${id}-title`}>{title}</h2>
                <p class="about">{about}</p>
                {canShow(id, desk)
                  ? <Part desk={desk} view={view} showNote={(note) => setPaper({ kind: "note", note })} />
                  : <NotYet id={id} desk={desk} />}
              </section>
            ))
            : <Papers view={view} />}
          {Object.keys(people).filter((seat) => people[seat].passkeys && isFor(desk, seat)).map((seat) => <Devices key={seat} desk={desk} seat={seat} />)}
        </div>

        <div class="side">
          {next && <Cycle next={next} book={view.book} />}
          {house && desk.screen === "investor" ? <Portfolio desk={desk} view={view} /> : <Factsheet desk={desk} view={view} />}
          <Record desk={desk} view={view} seats={seats} nameOf={nameOf} stepName={stepName} />
        </div>

        {paper?.kind === "note" && <ContractNote note={paper.note} currency={house.currency} {...onPaper} />}
        {paper?.kind === "statement" && <StatementPaper key={paper.asked} asked={paper.asked ?? FUND} nameOf={nameOf} {...onPaper} />}
        {paper?.kind === "factsheet" && <FactsheetPaper key={paper.asked} asked={paper.asked} {...onPaper} />}
        {paper?.kind === "tax" && <TaxPaper key={paper.asked} asked={paper.asked} {...onPaper} />}
      </main>
    </>
  );
}

/** What comes next, with the way to the place where it is done. */
function NextLine({ desk, next: { who, what, section, seat = "investor", byItself } }) {
  const { house, people, screen, screens } = desk;
  const here = screen === EVERYBODY || screen === seat;
  return (
    <>
      <b>Next:</b> {who} {here ? <a href={`#${section}`} onClick={(e) => jump(e, section)}>{what}</a> : what}.
      {byItself && " It takes a few seconds."}
      {house.shared && people[seat] && !byItself && <strong> Your turn.</strong>}
      {!here && !byItself && screens.includes(seat) && (
        <> <button type="button" class="go" onClick={() => desk.open(seat, section)}>Open the {roleName(seat).toLowerCase()}'s screen</button></>
      )}
    </>
  );
}

const mySeats = ({ people }) => {
  const mine = SEATS_BY_NAME.filter((seat) => people[seat]).map((seat) => `the ${roleName(seat).toLowerCase()}`);
  return mine.length > 1 ? `${mine.slice(0, -1).join(", ")} and ${mine.at(-1)}` : mine[0];
};

const forStaff = (id) => ["investors", "valuation", "books", "performance", "holdings", "payments"].includes(id);

/** Prices and transactions are for the fund's own people. An investor's orders are for their own device. */
const canShow = (id, { people, applicant, file }) => (forStaff(id)
  ? SEATS.some((seat) => people[seat])
  : Boolean(["dealing", "account"].includes(id) ? people.investor : applicant && (people.investor || file)));

function NotYet({ id, desk }) {
  const { house, applicant, people } = desk;
  if (forStaff(id)) {
    return <p class="small">An investor cannot do anything here. The fund's own people do this on their devices, and you can follow
      every step in the record.</p>;
  }
  if (id === "screening" && house.shared && desk.agentOff && people.officer && isFor(desk, "officer")) return <LetTheAgentIn desk={desk} />;
  if (house.seated.investor || (house.shared && (applicant || !people.agent))) {
    return <p class="small">{["dealing", "account"].includes(id)
      ? "The investor puts money in and takes it out on their own device. What happens is in the record."
      : "Waiting for the investor to ask, on another device."}</p>;
  }
  if (!isFor(desk, "investor")) return <Elsewhere desk={desk} role="investor" what="choose who invests" />;
  return id === "screening" ? <SeatInvestor desk={desk} /> : <p class="small">First choose who invests, under Screening.</p>;
}

/** What a visitor without a seat can read: how the fund did, every transaction and every NAV, newest first. */
const Papers = ({ view }) => (
  <>
    {view.navs.length > 1 && (
      <section class="sheet">
        <NavChart points={view.navs.map(({ period, closed_at: at, share_price: price }) => ({ name: `Period ${period}`, at, price }))} />
      </section>
    )}
    {view.payments.length > 0 && (
      <section class="sheet">
        <PaymentTable title="Transactions" payments={view.payments} assets={view.assets} steps={view.steps} />
      </section>
    )}
    {view.navs.toReversed().map((nav) => <section class="sheet" key={nav.period}><NavTable nav={nav} assets={view.assets} /></section>)}
  </>
);

/** What just happened, for when the line that was signed is no longer there. */
function Latest({ desk, steps, roles }) {
  if (desk.busy) return <span class="writing">Waiting for the ledger…</span>;
  const last = desk.log.at(-1);
  if (!last) return null;
  const step = steps.find(({ place }) => place === last.place);
  // An investor does not follow what the fund's own people do among themselves.
  if (desk.screen === "investor" && !(last.refusal || !step ? last.who === roleName("investor") : concerns(desk.applicant, step))) return null;
  return (
    <span class={last.refusal ? "was-refused" : ""}>
      {last.who}: {last.refusal ? "refused" : inSentence(last.did ?? stepName(step, roles))} <OnLedger hash={last.hash}>ledger</OnLedger>
    </span>
  );
}

function SeatInvestor({ desk }) {
  const working = desk.busy === "seat";
  const given = desk.house.currency === "TUSD"; // Circle's dollars have to come from Circle
  return (
    <div class="sign-form">
      <p>{desk.house.shared
        ? "Nobody took the investor's seat, so it is yours to fill."
        : "Five people run this fund, and here you play them all. An investor only invests, and has no say in what the fund buys."} Who puts the money in?</p>
      <p class="choices">
        {given && <button type="button" disabled={Boolean(desk.busy)} onClick={() => desk.seatInvestor("practice")}>A practice investor</button>}
        {given && passkeysWork() && <button type="button" class="quiet" disabled={Boolean(desk.busy)} onClick={() => desk.seatInvestor("passkey")}>My fingerprint or face</button>}
        <button type="button" class={given ? "quiet" : ""} disabled={Boolean(desk.busy)} onClick={() => desk.seatInvestor("wallet")}>My own wallet</button>
      </p>
      <p class="small">{working
        ? "Making the account ready…"
        : <>{given && "The practice investor is quickest. With a fingerprint, a face or a screen lock your own device signs, and a contract checks it. Everybody gets 1,000 test dollars, which are worth nothing. "}{given && passkeysWork() && `${NO_READER} `}
          Your own wallet needs <a href={WALLET_PAGE} target="_blank" rel="noreferrer">Varial</a>, which
          used to be called Freighter, set to Test Net. {!given && <>This fund takes Circle's test USDC, free at <a href="https://faucet.circle.com" target="_blank" rel="noreferrer">faucet.circle.com</a>.</>}</>}</p>
      <Answer desk={desk} id="seat" />
    </div>
  );
}
