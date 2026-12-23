// What a fund is waiting for: the next useful step, and where on the page to do it.
export const CANCELLED = 2; // the contract's number for a cancelled order

export function nextStep({ people, file, statement }, { sheet, waitingNav, payments, book }) {
  const step = (section, who, what) => ({ section, who, what });
  if (!people.investor) return step("screening", "You", "choose who invests");
  if (!file || (file.asked_at === 0n && file.standing !== 1 && file.standing !== 3)) {
    return step("screening", "The investor", "asks to be screened");
  }
  if (file.asked_at > 0n) {
    return file.screened_at > 0n
      ? step("screening", "The compliance officer", "decides on the wallet")
      : step("screening", "The screening agent", "checks the request");
  }
  if (file.standing === 3) return step("safety", "The compliance officer", "lifts the freeze");
  const notes = (statement?.notes ?? []).filter(({ order }) => order.status !== CANCELLED);
  if (waitingNav) return step("valuation", "The reviewer", "signs the price");
  if (sheet.to_price > 0) return step("valuation", "The administrator", "proposes the price");
  if (notes.some((note) => note.to_collect > 0n)) return step("dealing", "The investor", "collects");
  if (notes.length === 0) return step("dealing", "The investor", "puts money in");
  if (notes.some(({ order }) => order.status === 0 && order.period === book.open_period)) {
    return step("valuation", "The administrator", "closes the period");
  }
  if (payments.some(({ status }) => status === 0)) return step("payments", "The reviewer", "countersigns a payment");
  if (payments.length === 0) return step("payments", "The manager", "proposes an investment");
  if (!notes.some(({ order }) => order.kind === 1)) return step("dealing", "The investor", "hands some shares in");
  return step("safety", "You", "try to break something");
}
