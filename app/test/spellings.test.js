import assert from "node:assert/strict";
import { test } from "node:test";
import { loadLists } from "../lib/lists.js";
import { spellingsIn } from "../lib/spellings.js";

test("every spelling that a list packs into one field stands on its own", () => {
  const cases = {
    "Ada Example": ["Ada Example"],
    "Ada Exampel; Ada Exampl b) A. Exampel": ["Ada Exampel", "Ada Exampl", "A. Exampel"],
    "Ada Example (Ада Пример; Ada Exampel)": ["Ada Example", "Ада Пример", "Ada Exampel"],
    "Ada (original script: Ада)": ["Ada", "Ада"],
    "Leader (Hong Kong) Trading": ["Leader (Hong Kong) Trading", "Leader Trading"],
    "Trading Group (TG) ; Other Group (OG)": ["Trading Group", "TG", "Other Group", "OG"],
    "Ada Example (previously listed as)": ["Ada Example"],
    "Ada Example, born 1 Jan. 1953 (passport no. 1; issued 2014)": ["Ada Example"],
    ") Ada Example (Example in Libya (EL))": ["Ada Example", "Example in Libya", "EL"],
  };
  for (const [field, spellings] of Object.entries(cases)) assert.deepEqual(spellingsIn(field), spellings, field);
});

test("no name on the official lists still holds more than one", async () => {
  for (const { entries } of (await loadLists()).slice(0, 2)) {
    for (const { name, aliases = [] } of entries) {
      for (const known of [name, ...aliases]) assert.ok(!/;|\soriginal script:/.test(known), known);
    }
  }
});
