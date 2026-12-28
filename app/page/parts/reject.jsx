import { useState } from "preact/hooks";

const LONGEST = 60; // letters of any alphabet still fit in what the fund allows

/** The reviewer says no, and why. `whom` is the person who proposed, and who will read the reason. */
export function Reject({ desk, id, whom, start, act }) {
  const [reason, setReason] = useState(start);
  return (
    <div class="decline">
      <label class="field">Or reject it, and tell the {whom} why
        <input maxLength={LONGEST} value={reason} onInput={(e) => setReason(e.currentTarget.value)} />
      </label>
      <button type="button" class="quiet" disabled={Boolean(desk.busy) || !reason.trim()}
        onClick={() => desk.run(id, "reviewer", () => act(desk.people.reviewer, reason.trim()))}>
        Reject as the reviewer
      </button>
    </div>
  );
}
