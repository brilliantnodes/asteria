// Fetches the official sanctions lists and keeps what the agent needs: names, other
// spellings and crypto wallets, together with the tree of its names that proofs are made
// from. Run `npm run lists` for the newest ones.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { XMLParser } from "fast-xml-parser";
import { spellingsIn } from "./lib/spellings.js";
import { localProver } from "./prover.js";

const MANY = new Set(["sdnEntry", "aka", "id", "INDIVIDUAL", "ENTITY", "INDIVIDUAL_ALIAS", "ENTITY_ALIAS"]);
const parser = new XMLParser({
  ignoreAttributes: false, parseTagValue: false, isArray: (name) => MANY.has(name),
});
const joined = (...parts) => parts.filter(Boolean).join(" ").replace(/\s+/g, " ").trim();

const SOURCES = [
  {
    name: "OFAC",
    title: "US Treasury, Specially Designated Nationals",
    source: "https://sanctionslistservice.ofac.treas.gov/api/PublicationPreview/exports/SDN.XML",
    read({ sdnList }) {
      const [month, day, year] = sdnList.publshInformation.Publish_Date.split("/");
      const nameOf = ({ firstName, lastName }) => joined(firstName, lastName);
      return {
        published: `${year}-${month}-${day}`,
        expected: Number(sdnList.publshInformation.Record_Count),
        entries: sdnList.sdnEntry.map((entry) => ({
          name: nameOf(entry),
          aliases: (entry.akaList?.aka ?? []).map(nameOf),
          wallets: (entry.idList?.id ?? [])
            .filter(({ idType }) => idType?.startsWith("Digital Currency Address"))
            .map(({ idNumber }) => idNumber),
        })),
      };
    },
  },
  {
    name: "UN",
    title: "UN Security Council, consolidated list",
    source: "https://scsanctions.un.org/resources/xml/en/consolidated.xml",
    read({ CONSOLIDATED_LIST: list }) {
      const nameOf = (entry) =>
        joined(entry.FIRST_NAME, entry.SECOND_NAME, entry.THIRD_NAME, entry.FOURTH_NAME);
      const people = list.INDIVIDUALS.INDIVIDUAL;
      const others = list.ENTITIES.ENTITY;
      return {
        published: list["@_dateGenerated"].slice(0, 10),
        expected: people.length + others.length,
        entries: [...people, ...others].map((entry) => ({
          name: nameOf(entry),
          aliases: (entry.INDIVIDUAL_ALIAS ?? entry.ENTITY_ALIAS ?? [])
            .map(({ ALIAS_NAME }) => joined(ALIAS_NAME)),
          wallets: [],
        })),
      };
    },
  },
];

const prover = await localProver();
const fileOf = (name) => new URL(`./lists/${name.toLowerCase()}.json`, import.meta.url);
// No line at the end, so that the file's SHA-256 is the fingerprint the agent posts.
const save = (list) => writeFileSync(fileOf(list.name), JSON.stringify({ ...list, tree: prover.plant(list) }));

for (const { name, title, source, read } of SOURCES) {
  const answer = await fetch(source);
  if (!answer.ok) throw new Error(`${source} answered ${answer.status}`);
  const file = Buffer.from(await answer.arrayBuffer());
  const { published, expected, entries } = read(parser.parse(file.toString("utf8")));
  if (entries.length !== expected || entries.some((entry) => !entry.name)) {
    throw new Error(`The ${name} list does not look right: ${entries.length} of ${expected} entries.`);
  }
  const list = {
    name, title, source, published,
    sourceSha256: createHash("sha256").update(file).digest("hex"),
    entries: entries.map(({ name: listed, aliases, wallets }) => {
      const [first, ...others] = [listed, ...aliases].flatMap(spellingsIn);
      const more = new Set(others.filter((other) => other !== first));
      return {
        name: first,
        ...(more.size > 0 && { aliases: [...more] }),
        ...(wallets.length > 0 && { wallets }),
      };
    }),
  };
  save(list);
  console.log(`${name.padEnd(5)} ${entries.length} entries, published ${published}`);
}
// The list of made-up names stays as it is, but it needs a tree as well.
save(JSON.parse(readFileSync(fileOf("PRACTICE"), "utf8")));
