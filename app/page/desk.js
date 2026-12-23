// The state behind a fund's page: what the ledger says, who sits where, and what came of
// each signature.
import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import deployment from "../deployment.json";
import { LiveContract, Refusal } from "../lib/contract.js";
import {
  accountExists, act, balanceOf, fundWithTestXlm, idOf, Operation, personWithKey,
} from "../lib/network.js";
import { readFund } from "../lib/snapshot.js";
import { roleName } from "./format.js";
import { keep, recall } from "./session.js";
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
  const [agentOff, setAgentOff] = useState(false);
  const contract = useRef();
  const placesSeen = useRef(0);

  const refresh = useCallback(async (investor) => {
    contract.current ??= await LiveContract.at(address, deployment.code.fund);
    const seen = await readFund(contract.current, investor?.address);
    setView(seen);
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
      }
      const seen = await refresh(kept?.house.people.investor);
      placesSeen.current = seen.book.steps;
    })().catch((error) => setProblem(/MissingValue/.test(error.message)
      ? "There is no fund at this address on the test network."
      : error.message));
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

  useEffect(() => {
    if (house) keep(house, { lists, log });
  }, [house, people, lists, log]);

  /** Reads the fund again. A node can be a moment behind, so a new step is waited for. */
  const caughtUp = async (expectsStep) => {
    for (let attempt = 1; ; attempt++) {
      const seen = await refresh(house.people.investor);
      if (!expectsStep || seen.book.steps > placesSeen.current || attempt === 6) return seen;
      await new Promise((done) => setTimeout(done, 1000));
    }
  };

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
      const seen = await caughtUp(answer.hash && !answer.refusal && !answer.did);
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

  /** Gives the investor's seat to the visitor's wallet, or to a person made up here. */
  const seatInvestor = (kind) => run("seat", "investor", async () => {
    const { dollar, people: seated } = house;
    const trust = Operation.changeTrust({ asset: dollar });
    let investor;
    if (kind === "wallet") {
      investor = await connectWallet();
      if (!await accountExists(investor.address)) await fundWithTestXlm(investor.address);
      await act(investor, trust);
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
    address, deployment, house, view, problem, people, money, busy, answers, log, lists, report,
    agentOff, file: view?.file, statement: view?.statement,
    run, seatInvestor, setLists, setReport, setAgentOff,
  };
}
