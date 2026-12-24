// The agent's check of one request against the sanctions lists. It looks for the wallet
// address and for names that are close to the one given. It only ever recommends: a person
// decides.

/** Lower case, no accents or punctuation, words in alphabetical order. */
export const wordsOf = (name) => name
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
 * closest word of the longer one, so a missing middle name does not hide a match. No word is
 * used twice: "Wang Fang" is not close to every other Wang.
 */
export const similarity = (one, other) => alike(wordsOf(one), wordsOf(other));

function alike(one, other) {
  const [short, long] = one.length <= other.length ? [one, other] : [other, one];
  if (short.length === 0) return 0;
  const free = [...long];
  let total = 0;
  for (const word of short) {
    let [best, place] = [0, 0];
    free.forEach((candidate, i) => {
      // Words of different length are never closer than this, so most need no comparing.
      const atMost = Math.min(word.length, candidate.length) / Math.max(word.length, candidate.length);
      const score = atMost > best ? likeness(word, candidate) : 0;
      if (score > best) [best, place] = [score, i];
    });
    total += best;
    free.splice(place, 1);
  }
  // One matching word out of several is a common first name, not a match.
  return (total / short.length) * (short.length === 1 && long.length > 1 ? 0.8 : 1);
}

const CLOSE = 0.85;

/**
 * Whether a name can be compared at all. The lists spell nearly every name in Latin letters,
 * so for any other name "no match" would mean nothing.
 */
const isComparable = (name) =>
  /\p{Script=Latin}{2}/u.test(name.normalize("NFC")) && !/[^\P{L}\p{Script=Latin}]/u.test(name);

/** Every name an entry is known by, split into words once and then remembered. */
const prepared = new WeakMap();
function namesOf(entry) {
  if (!prepared.has(entry)) {
    prepared.set(entry, [entry.name, ...(entry.aliases ?? [])].map((known) => ({ known, words: wordsOf(known) })));
  }
  return prepared.get(entry);
}

/** Checks a name and a wallet against every list. */
export function screen({ name, wallet }, lists) {
  const asked = wordsOf(name);
  const comparable = isComparable(name);
  const findings = lists.flatMap((list) => list.entries.flatMap((entry) => {
    const found = { list: list.name, entry: entry.name };
    if (entry.wallets?.includes(wallet)) return [{ ...found, score: 1, by: "wallet" }];
    const [best] = namesOf(entry)
      .map(({ known, words }) => ({ known, score: alike(asked, words) }))
      .sort((a, b) => b.score - a.score);
    return best.score >= CLOSE ? [{ ...found, ...best, by: "name" }] : [];
  })).sort((a, b) => b.score - a.score);
  return {
    name,
    wallet,
    lists: lists.map((list) => ({
      name: list.name, published: list.published, entries: list.entries.length,
    })),
    comparable,
    findings,
    recommendation: comparable && findings.length === 0 ? "approve" : "refuse",
  };
}
