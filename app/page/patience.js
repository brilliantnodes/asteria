// How often a page looks at the ledger while it waits for somebody else.

/**
 * Looks again and again: soon after there was news, and less and less often while there is none.
 * A page that nobody sees does not look, and looks at once when somebody comes back to it.
 * `look` says whether it found news. Returns a way to stop.
 */
export function keepLooking(look, { soon, late }) {
  let wait = soon;
  let timer;
  let looking = false;
  let over = false;
  const later = () => { timer = setTimeout(turn, wait); };
  async function turn() {
    clearTimeout(timer);
    if (looking || over) return;
    looking = true;
    const news = !document.hidden && await look().catch(() => false);
    looking = false;
    wait = news ? soon : Math.min(wait * 1.5, late);
    if (!over) later();
  }
  const comeBack = () => {
    if (document.hidden) return;
    wait = soon;
    turn();
  };
  later();
  document.addEventListener("visibilitychange", comeBack);
  return () => {
    over = true;
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", comeBack);
  };
}

/** Seconds that a step of opening a fund usually takes. */
const USUAL = 6;

/** How full a progress bar is, from 0 to 1. Within a step it creeps on, and never reaches the next one. */
export const filled = (done, all, secondsInStep) =>
  (done >= all ? 1 : (done + 0.9 * (1 - Math.exp(-secondsInStep / USUAL))) / all);
