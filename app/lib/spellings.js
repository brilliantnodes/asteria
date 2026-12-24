// The official lists sometimes pack several spellings into one field, or add a remark in
// brackets. Every spelling has to stand on its own, or a proof would not find it.
const REMARK = /^(previously listed as|combat name|third|martyrs)$|identity|passport/i;

const trimmed = (text) => text.replace(/\s+/g, " ").replace(/^[\s,)]+|[\s,(]+$/g, "");

/** Every spelling in one field of a list, the main one first. */
export function spellingsIn(field) {
  // "Ada Exampel; Ada Exampl b) A. Exampel" holds three.
  const parts = field.split(/(?:^|\s)[a-z]\)\s/).flatMap((part) => part.split(/;(?![^(]*\))/));
  return [...new Set(parts.map(trimmed).flatMap(withoutBrackets).map(trimmed).filter((text) => /[\p{L}\p{N}]/u.test(text)))];
}

function withoutBrackets(part) {
  // "Leader (Hong Kong) Trading": the brackets belong to the name, and may be left out.
  if (/\)[^(]*\p{L}/u.test(part)) return [part, part.replace(/\([^)]*\)/g, " ")];
  // "Ada Example (Ада Пример; Ada Exampel)": they hold other spellings, or a remark.
  const [main, ...inside] = part.split(/[()]+/);
  return [
    main.replace(/, born .*/i, ""),
    ...inside.filter((text) => !REMARK.test(text.trim()))
      .flatMap((text) => text.replace(/^original script:/i, "").split(";")),
  ];
}
