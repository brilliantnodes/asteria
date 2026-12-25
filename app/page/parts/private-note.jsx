// Private words between two people of a fund who sit at different devices. The ledger must not
// have them and there is no server, so they travel the way people already talk to each other.
import { useState } from "preact/hooks";
import { unbase64 } from "../../lib/network.js";

const MARK = "asteria-private:";
const wrap = (what) => MARK + btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(what))));

/** Reads a note back, or gives null if the text is something else. */
export function unwrap(text) {
  try {
    const [, inside] = text.trim().split(MARK);
    return JSON.parse(new TextDecoder().decode(unbase64(inside)));
  } catch {
    return null;
  }
}

export function SendNote({ what, children }) {
  const [copied, setCopied] = useState(false);
  const text = wrap(what);
  return (
    <div class="note-out">
      <p>{children}</p>
      <textarea readOnly rows={2} value={text} aria-label="Private note to send" onFocus={(e) => e.currentTarget.select()} />
      <button type="button" class="quiet" onClick={() => navigator.clipboard.writeText(text).then(() => setCopied(true), () => {})}>
        {copied ? "Copied" : "Copy the note"}
      </button>
    </div>
  );
}

/** `take` gets what was in the note, and returns what is wrong with it, if anything. */
export function ReceiveNote({ take, children }) {
  const [problem, setProblem] = useState(null);
  const read = async (text) => {
    if (!text.trim()) return setProblem(null);
    const what = unwrap(text);
    return setProblem(what ? await take(what) : "This is not a note from this page. Copy all of it, please.");
  };
  return (
    <label class="field note-in">{children}
      <textarea rows={2} placeholder="Paste the note here" onInput={(e) => read(e.currentTarget.value)} />
      {problem && <small class="problem" role="alert">{problem}</small>}
    </label>
  );
}
