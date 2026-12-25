// The state behind a fund's page: what the ledger says, who sits where, and what came of
// each signature.
import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import deployment from "../deployment.json";
import { LiveContract, Refusal } from "../lib/contract.js";
import {
  accountExists, act, balanceOf, codeOf, fundWithTestXlm, idOf, isContract, Operation, personWithKey,
} from "../lib/network.js";
import { assetsOf, doubtsAbout, lookAtShare } from "../lib/inspect.js";
import { readFund } from "../lib/snapshot.js";
import { readTransactions } from "../lib/transactions.js";
import { roleName } from "./format.js";
import { keep, recall } from "./session.js";
import { newPasskey, openPasskeyAccount } from "../lib/passkey.js";
import { NAME } from "./brand.js";
import { connectWallet } from "./wallet.js";

const REFRESH_EVERY = 20_000;
const seconds = () => Math.floor(Date.now() / 1000);

export function useDesk(address) {
  const [house, setHouse] = useState();
  const [view, setView] = useState();
  const [problem, setProblem] = useState();
  const [money, setMoney] = useState(0n);
  const [people, setPeople] = useState({});
  const [busy, setBusy] = useState(null);
  const [answers, setAnswers] = useState({});
  const [log, setLog] = useState([]);
  const [lists, setLists] = useState([]);
  const [report, setReport] = useState(null);
  // The investor's name and secret number. Only this tab has them: the ledger has a seal.
  const [name, setName] = useState(null);
  const [agentOff, setAgentOff] = useState(false);
  const [counted, setCounted] = useState(null); // the share, as Stellar has it
  const [sent, setSent] = useState(null); // the transactions behind the steps, and the refused ones
  const contract = useRef();
  const placesSeen = useRef(0);

  const refresh = useCallback(async (investor) => {
    if (!contract.current) {
      if (!isContract(address)) throw new Error("This is not the address of a contract. One has 56 characters and starts with C.");
      // Any contract can answer like a fund. Only this code keeps the rules this page describes.
      if (await codeOf(address) !== deployment.code.fund) {
        throw new Error("The contract at this address is not a fund with the code this page knows.");
      }
      contract.current = await LiveContract.at(address, deployment.code.fund);
    }
    const seen = await readFund(contract.current, investor?.address);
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
        setLists(kept.lists);
        setLog(kept.log);
        setName(kept.name);
        setReport(kept.report);
        // The agent account remembers whether the officer switched the agent off.
        const appointment = await kept.house.account.read("appointment", { fund: address });
        setAgentOff(!appointment);
      }
      const seen = await refresh(kept?.house.people.investor);
      placesSeen.current = seen.book.steps;
    })().catch((error) => setProblem(error.message));
  }, [address]);

  useEffect(() => {
    const timer = setInterval(() => {
      if (!busy && !document.hidden) refresh(people.investor).catch(() => {});
    }, REFRESH_EVERY);
    return () => clearInterval(timer);
  }, [busy, people.investor, refresh]);

  useEffect(() => {
    if (house && people.investor) {
      balanceOf(idOf(house.dollar), people.investor.address).then(setMoney);
    }
  }, [house, people.investor, view]);

  const [share, shares] = [view?.terms.share, view?.book.shares];
  useEffect(() => {
    if (!share) return undefined;
    let latest = true;
    lookAtShare(contract.current, share).then((found) => latest && setCounted(found), () => {});
    return () => { latest = false; };
  }, [share, shares]);

  // This tab knows the transactions of its own fund. For any other fund it looks them up.
  const visiting = Boolean(view) && !house;
  useEffect(() => {
    if (!visiting) return undefined;
    let latest = true;
    readTransactions(contract.current, view).then((found) => latest && setSent(found), () => {});
    return () => { latest = false; };
  }, [visiting, view?.book.steps]);

  useEffect(() => {
    if (house) keep(house, { lists, log, name, report });
  }, [house, people, lists, log, name, report]);

  /** Runs one action, shows what came of it, and reads the fund again. */
  const run = async (id, seat, task) => {
    setBusy(id);
    setAnswers({});
    let answer;
    try {
      answer = await task();
    } catch (error) {
      answer = error instanceof Refusal ? { refusal: error } : { error: error.message };
    }
    const who = roleName(seat) ?? "The management company";
    try {
      const seen = await refresh(house.people.investor);
      const made = seen.steps.filter((step) => step.place > placesSeen.current);
      placesSeen.current = seen.book.steps;
      const entry = answer.refusal
        ? { at: seconds(), who, refusal: { ...answer.refusal, why: answer.refusal.why }, hash: answer.refusal.hash }
        : { at: seconds(), who, hash: answer.hash, place: made.at(-1)?.place, did: answer.did };
      if (answer.refusal?.hash || (answer.hash && (entry.place || entry.did))) setLog((before) => [...before, entry]);
    } catch {
      // The action itself is done. The next refresh will show it.
    }
    setAnswers({ [id]: answer ?? {} });
    setBusy(null);
  };

  /** Gives the investor's seat to the visitor's wallet or passkey, or to a person made up here. */
  const seatInvestor = (kind) => run("seat", "investor", async () => {
    const { dollar, people: seated } = house;
    const trust = Operation.changeTrust({ asset: dollar });
    let investor;
    if (kind === "wallet") {
      investor = await connectWallet();
      if (!await accountExists(investor.address)) await fundWithTestXlm(investor.address);
      await act(investor, trust);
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
    return { text: "The investor's seat is taken." };
  });

  return {
    address, deployment, house, view, problem, people, money, busy, answers, log, lists, report, name,
    agentOff, counted, sent, file: view?.file, statement: view?.statement,
    run, seatInvestor, setLists, setReport, setName, setAgentOff,
  };
}
