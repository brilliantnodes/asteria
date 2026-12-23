// The agent's check of one request against the sanctions lists. It looks for the wallet
// address and for names that are close to the one given. It only ever recommends: a person
// decides.

/** Lower case, no accents or punctuation, words in alphabetical order. */
const wordsOf = (name) => name
  .normalize("NFKD")
  .replace(/\p{M}/gu, "")
  .toLowerCase()
  .split(/[^\p{L}\p{N}]+/u)
  .filter(Boolean)
  .sort();

/** How many letters must change to turn one word into the other. */
function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const above = row;
    row = [i];
    for (let j = 1; j <= b.length; j++) {
      const same = a[i - 1] === b[j - 1] ? 0 : 1;
      row[j] = Math.min(above[j] + 1, row[j - 1] + 1, above[j - 1] + same);
    }
  }
  return row[b.length];
}

const likeness = (a, b) => 1 - distance(a, b) / Math.max(a.length, b.length);

/**
 * How alike two names are, from 0 to 1. Each word of the shorter name is paired with the
 * closest word of the longer one, so a missing middle name does not hide a match.
 */
export function similarity(one, other) {
  const [short, long] = [wordsOf(one), wordsOf(other)].sort((a, b) => a.length - b.length);
  if (short.length === 0) return 0;
  const best = short.map((word) => Math.max(...long.map((candidate) => likeness(word, candidate))));
  const total = best.reduce((sum, score) => sum + score, 0) / short.length;
  // One matching word out of several is a common first name, not a match.
  return short.length === 1 && long.length > 1 ? total * 0.8 : total;
}

const CLOSE = 0.85;

/** Checks a name and a wallet against every list. */
export function screen({ name, wallet }, lists) {
  const findings = lists.flatMap((list) => list.entries.flatMap((entry) => {
    if (entry.wallets?.includes(wallet)) {
      return [{ list: list.name, entry: entry.name, score: 1, by: "wallet" }];
    }
    const score = Math.max(...[entry.name, ...(entry.aliases ?? [])]
      .map((known) => similarity(name, known)));
    return score >= CLOSE ? [{ list: list.name, entry: entry.name, score, by: "name" }] : [];
  })).sort((a, b) => b.score - a.score);
  return { name, wallet, findings, recommendation: findings.length > 0 ? "refuse" : "approve" };
}
