// The state behind a fund's page: what the ledger says, who sits where, and what came of
// each signature.
import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import deployment from "../deployment.json";
import { LiveContract, Refusal } from "../lib/contract.js";
import {
  accountExists, act, balanceOf, codeOf, fundWithTestXlm, idOf, isContract, Operation, personWithKey,
} from "../lib/network.js";
import { auditFile } from "../lib/audit.js";
import { assetsOf, currencyOf, doubtsAbout, lookAtShare } from "../lib/inspect.js";
import { readFund } from "../lib/snapshot.js";
import { play, readLedger } from "../lib/statements.js";
import { readTransactions } from "../lib/transactions.js";
import { roleName, seconds } from "./format.js";
import { keep, keepDevices, recall } from "./session.js";
import { newPasskey, openPasskeyAccount } from "../lib/passkey.js";
import { NAME } from "./brand.js";
import { keepLooking } from "./patience.js";
import { connectWallet, NEW_TO_VARIAL } from "./wallet.js";

const REFRESH = { soon: 20_000, late: 20_000 };
const REFRESH_SHARED = { soon: 6_000, late: 20_000 }; // others are signing too

export function useDesk(address) {
  const [house, setHouse] = useState();
  const [view, setView] = useState();
  const [problem, setProblem] = useState();
  const [money, setMoney] = useState(0n);
  const [people, setPeople] = useState({});
  const [busy, setBusy] = useState(null);
  const [answers, setAnswers] = useState({});
  const [log, setLog] = useState([]);
  const [report, setReport] = useState(null);
  // The investor's name and secret number. Only this device has them: the ledger has a seal.
  const [name, setName] = useState(null);
  const [agentOff, setAgentOff] = useState(false);
  const [counted, setCounted] = useState(null); // the share, as Stellar has it
  const [sent, setSent] = useState(null); // the transactions behind the steps, and the refused ones
  const [looks, setLooks] = useState(0);
  const contract = useRef();
  const placesSeen = useRef(0);

  const refresh = useCallback(async (house) => {
    if (!contract.current) {
      if (!isContract(address)) throw new Error("This is not the address of a contract. One has 56 characters and starts with C.");
      // Any contract can answer like a fund. Only this code keeps the rules this page describes.
      if (await codeOf(address) !== deployment.code.fund) {
        throw new Error("The contract at this address is not a fund with the code this page knows.");
      }
      contract.current = await LiveContract.at(address, deployment.code.fund);
    }
    // The agent account remembers whether the officer let the agent in, or switched it off.
    const [seen, appointment] = await Promise.all([
      readFund(contract.current, house?.people.investor?.address ?? house?.seated.investor, Boolean(house?.shared)),
      house?.account.read("appointment", { fund: address }),
    ]);
    if (house) setAgentOff(!appointment);
    seen.assets = assetsOf(seen.terms, deployment);
    seen.doubts = doubtsAbout(seen.terms, deployment);
    setProblem(null);
    // Two readings can overlap. The one that saw less of the fund's history is the older one.
    setView((shown) => (shown && shown.book.steps > seen.book.steps ? shown : seen));
    return seen;
  }, [address]);

  // Opens the page: first whatever this tab kept about the fund, then the ledger.
  useEffect(() => {
    (async () => {
      const kept = await recall(address);
      if (kept) {
        setHouse(kept.house);
        setPeople(kept.house.people);
        setLog(kept.log);
        setName(kept.name);
        setReport(kept.report);
      }
      const seen = await refresh(kept?.house);
      placesSeen.current = seen.book.steps;
    })().catch((error) => setProblem(error.message));
  }, [address]);

  useEffect(() => {
    if (busy) return undefined;
    let before;
    return keepLooking(async () => {
      const { book: { steps } } = await refresh(house);
      setLooks((n) => n + 1);
      const news = steps !== before;
      before = steps;
      return news;
    }, house?.shared ? REFRESH_SHARED : REFRESH);
  }, [busy, house, people, refresh]);

  useEffect(() => {
    if (house && people.investor) {
      balanceOf(idOf(house.dollar), people.investor.address).then(setMoney);
    }
  }, [house, people.investor, view]);

  const [share, shares] = [view?.terms.share, view?.book.shares];
  useEffect(() => {
    if (!share) return undefined;
    let latest = true;
    lookAtShare(contract.current, share).then((found) => latest && setCounted(found), () => latest && setCounted({ silent: true }));
    return () => { latest = false; };
  }, [share, shares]);

  // This tab knows the transactions of its own fund. Where others sign, it looks them up.
  const visiting = Boolean(view) && (!house || house.shared);
  useEffect(() => {
    if (!visiting) return undefined;
    let latest = true;
    readTransactions(contract.current, view).then((found) => latest && setSent(found), () => {});
    return () => { latest = false; };
  }, [visiting, view?.book.steps, house?.shared && looks]);

  useEffect(() => {
    if (house) keep(house, { log, name, report });
  }, [house, people, log, name, report]);

  /** Runs one action, shows what came of it, and reads the fund again. What the page does by itself
   * runs `alongside`, and leaves the answer to the last signature where it is. */
  const run = async (id, seat, task, { alongside = false } = {}) => {
    setBusy(id);
    setAnswers((before) => (alongside ? before : {}));
    let answer;
    try {
      answer = await task();
    } catch (error) {
      answer = error instanceof Refusal ? { refusal: error } : { error: error.message };
    }
    const who = roleName(seat) ?? "The management company";
    try {
      const seen = await refresh(house);
      const fresh = seen.steps.filter((step) => step.place > placesSeen.current);
      const ours = new Set(Object.values(house.people).map((person) => person.address));
      const made = house.shared ? fresh.filter((step) => ours.has(step.who)) : fresh;
      placesSeen.current = seen.book.steps;
      const entry = answer.refusal
        ? { at: seconds(), who, refusal: { ...answer.refusal, why: answer.refusal.why }, hash: answer.refusal.hash }
        : { at: seconds(), who, hash: answer.hash, place: made.at(-1)?.place, did: answer.did };
      if (answer.refusal?.hash || (answer.hash && (entry.place || entry.did))) setLog((before) => [...before, entry]);
    } catch {
      // The action itself is done. The next refresh will show it.
    }
    setAnswers((before) => ({ ...(alongside && before), [id]: answer ?? {} }));
    setBusy(null);
  };

  /** Gives the investor's seat to the visitor's wallet or passkey, or to a person made up here. */
  const seatInvestor = (kind) => run("seat", "investor", async () => {
    const { dollar, people: seated } = house;
    let investor;
    let isNew = false; // a wallet that never had XLM on this network
    if (kind === "wallet") {
      investor = await connectWallet();
      isNew = !await accountExists(investor.address);
      if (isNew) await fundWithTestXlm(investor.address);
      // The company pays the fee, because a wallet may not know yet that it has XLM.
      await act(seated.company, Operation.changeTrust({ asset: dollar, source: investor.address }), [investor]);
    } else if (kind === "passkey") {
      investor = await openPasskeyAccount(deployment, await newPasskey(NAME), seated.company);
    } else {
      investor = personWithKey("investor");
      await act(seated.company, [
        Operation.createAccount({ destination: investor.address, startingBalance: "50" }),
        Operation.changeTrust({ asset: dollar, source: investor.address }),
      ], [investor]);
    }
    if (house.currency === "TUSD") await house.giveTestDollars(investor);
    house.people.investor = investor;
    setPeople({ ...house.people });
    return { text: `The investor's seat is taken.${isNew ? ` ${NEW_TO_VARIAL}` : ""}` };
  });

  const readWhole = () => readLedger(contract.current, view.applicant);

  /** The same for the boxes on the page. Several want it at once, so it is read once for each new step. */
  const history = useRef({});
  const readHistory = () => {
    const { steps } = view.book;
    if (history.current.steps !== steps) {
      const reading = readWhole();
      history.current = { steps, reading };
      reading.catch(() => { if (history.current.reading === reading) history.current = {}; });
    }
    return history.current.reading;
  };

  const save = (blob, ending, period = "") => {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `${`${view.sheet.name} audit ${period}`.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-")}.${ending}`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
    return link.download;
  };

  /** What the ledger keeps about the fund in one period, or about one `investor` in it, as a workbook that a person can read. */
  const saveWorkbook = (span, investor) => run(investor ? "own-audit" : "audit", "visitor", async () => {
    const ledger = await readWhole();
    // The server that lists transactions can be down. The history is whole without it, and the file says what it lacks.
    const found = await readTransactions(contract.current, { ...ledger, roles: view.roles }).catch(() => null);
    const own = log.filter(({ refusal, place }) => !refusal && place).map(({ place, hash }) => [place, hash]);
    const { workbookOf } = await import("./workbook.js");
    const name = save(await workbookOf({
      ledger, span, investor, roles: view.roles, assets: view.assets, currency: currencyOf(ledger.terms, deployment), readAt: seconds(),
      fund: { address, name: view.sheet.name, code: deployment.code.fund },
      transactions: { links: new Map([...own, ...(found?.links ?? [])]), refusals: found?.refusals ?? null },
    }), "xlsx", `${investor ? "one investor " : ""}${span.name}`);
    return { text: `Saved as ${name}. It opens in Excel.${found ? "" : " Stellar's list of transactions does not answer now, so links to transactions and the refused calls are missing. Save it again later to have them."}` };
  });

  /** The same history for a computer, which can check it against the ledger. */
  const saveAuditFile = () => run("audit", "visitor", async () => {
    const ledger = await readWhole();
    play(ledger); // a file that would fail its own check is never saved
    const about = { fund: address, name: view.sheet.name, code: deployment.code.fund };
    const name = save(new Blob([auditFile(about, ledger, seconds())], { type: "application/json" }), "json");
    return { text: `Saved as ${name}. To check it: npm run check-file -- <file>` };
  });

  /** One of the people here now signs with other devices than before. */
  const changeDevices = (seat, person) => {
    house.people[seat] = person;
    keepDevices(person);
    setPeople({ ...house.people });
  };

  return {
    address, deployment, house, view, problem, people, money, busy, answers, log, report, name,
    lists: (view?.steps ?? []).filter(({ what }) => what === "list_posted").map(({ number }) => number),
    applicant: view?.applicant, agentOff, counted, sent, file: view?.file, statement: view?.statement,
    readLedger: readWhole, readHistory,
    run, seatInvestor, saveWorkbook, saveAuditFile, changeDevices, setReport, setName, setAgentOff,
  };
}
