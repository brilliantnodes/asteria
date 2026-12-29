// The rules that a fund's terms fix for good, in words.
export const span = (seconds) => {
  const [size, word] = seconds >= 86_400n ? [86_400n, "day"] : [60n, "minute"];
  const count = Number(seconds / size);
  return `${count} ${word}${count === 1 ? "" : "s"}`;
};

export const Rules = ({ terms }) => (
  <ul class="rules">
    <li>The NAV uses Reflector's prices of the moment when the period closed, exactly. It has to be signed within {span(terms.sign_within)}</li>
    <li>Up to {terms.tolerance_bps / 100}% from the live price the manager trades alone. Further away the reviewer has to sign too</li>
    <li>Bills and fees always need the reviewer, and only payees named in the terms can get them</li>
    <li>A price that has not moved for {span(terms.price_max_still)} counts as silent. Then the officer signs the NAV too, and prices stay within {terms.silent_move_bps / 100}% of the last ones</li>
    <li>One NAV pays out {terms.gate_bps / 100}% of the fund at most. After {terms.gate_max_wait} periods of waiting, only the cash in the fund sets the limit</li>
    <li>Shares that have waited {span(terms.exit_after)} can be taken in kind, with the investor's signature alone</li>
    {terms.name_check && <li>An investor's name stays secret. A proof shows that it is on none of the {terms.required_lists.length} lists</li>}
    <li>No asset above {terms.max_holding_bps / 100}% of the fund when it is bought</li>
    <li>Bills and trading losses together under {terms.cost_cap_bps / 100}% a period</li>
  </ul>
);
