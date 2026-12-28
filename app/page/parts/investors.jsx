// The compliance officer's list: every wallet that ever asked to be screened, and where it stands.
import { useEffect, useState } from "preact/hooks";
import { fingerprint, hex } from "../../lib/network.js";
import { short, units, utcDay } from "../format.js";
import { statusOf } from "./next.js";

const APPROVED = 1;

/** The name behind a seal, if this device was told it in private. The ledger does not know it. */
export function nameFor(file, { name: person, report }) {
  const seals = [file.asked_name, file.name].filter(Boolean).map(hex);
  if (person?.seal && seals.includes(person.seal)) return person.name;
  return report && file.evidence && hex(fingerprint(report)) === hex(file.evidence) ? JSON.parse(report).name : null;
}

export function Investors({ desk, view }) {
  const { house } = desk;
  const [rows, setRows] = useState([]);
  const [failed, setFailed] = useState(false);
  const wallets = [...new Set(view.steps.filter(({ what }) => what === "screening_asked").map(({ who }) => who))];
  useEffect(() => {
    let latest = true;
    Promise.all(wallets.map(async (wallet) => {
      const [file, { shares }] = await Promise.all(["wallet", "statement"].map((name) => house.fund.read(name, { wallet })));
      return { wallet, file, shares };
    })).then((found) => { if (latest) { setRows(found); setFailed(false); } }, () => latest && setFailed(true));
    return () => { latest = false; };
  }, [view.book.steps, wallets.length]);

  if (wallets.length === 0) return <p>Nobody has asked to be screened yet.</p>;
  return (
    <>
      <table class="investors">
        <thead><tr><th>Investor</th><th>Status</th><th>Approved until</th><th class="n">Shares</th></tr></thead>
        <tbody>
          {rows.map(({ wallet, file, shares }) => (
            <tr key={wallet}>
              <td>{nameFor(file, desk) && <b>{nameFor(file, desk)}<br /></b>}<code title={wallet}>{short(wallet)}</code></td>
              <td>{statusOf(file)}</td>
              <td>{file.standing === APPROVED ? utcDay(file.valid_until) : "–"}</td>
              <td class="n">{units(shares)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {failed && <p class="problem">The test network did not answer, so this list may be old.</p>}
      <p class="small">A name shows only if this device was told it in private. The ledger knows the wallet and a sealed name.</p>
    </>
  );
}
