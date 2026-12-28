import { useEffect, useState } from "preact/hooks";
import { booksOf } from "../../lib/books.js";

/** Something worked out from the fund's whole history, again after every step. */
export function useHistory(desk, view, work) {
  const [found, setFound] = useState(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let latest = true;
    desk.readHistory().then(work)
      .then((result) => { if (latest) { setFound(result); setFailed(false); } }, () => latest && setFailed(true));
    return () => { latest = false; };
  }, [view.book.steps]);
  return { found, failed };
}

/** The fund's books, with each investor's file from the ledger. */
export function useBooks(desk, view) {
  const { found: books, failed } = useHistory(desk, view, async (ledger) => {
    const worked = booksOf(ledger);
    const files = await Promise.all(worked.investors.map(({ wallet }) => desk.house.fund.read("wallet", { wallet })));
    return { ...worked, investors: worked.investors.map((line, i) => ({ ...line, file: files[i] })) };
  });
  return { books, failed };
}

export const NotRead = ({ found, failed }) => (failed
  ? <p class="problem">The fund's history could not be read just now{found && ", so these figures may be old"}. It is read again after the next step.</p>
  : !found && <p>Reading the fund's whole history…</p>);
