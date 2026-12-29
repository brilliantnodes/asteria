// The whole ledger of a fund, read for a paper, with everybody's account worked out from it.
import { useEffect, useState } from "preact/hooks";
import { play } from "../../lib/statements.js";

/** Reads again after every new step. `readAt` is the moment the paper speaks of. */
export function useReading(desk, view) {
  const [books, setBooks] = useState(null);
  const [problem, setProblem] = useState(null);
  useEffect(() => {
    let latest = true;
    desk.readLedger().then((ledger) => {
      const readAt = Math.max(Math.floor(Date.now() / 1000), Number(ledger.steps.at(-1).at));
      return { ledger, accounts: play(ledger), readAt };
    }).then(
      (found) => { if (latest) { setBooks(found); setProblem(null); } },
      (error) => { if (latest) setProblem(error.message); },
    );
    return () => { latest = false; };
  }, [view.book.steps, view.sealMatches]);
  return { books, problem };
}
