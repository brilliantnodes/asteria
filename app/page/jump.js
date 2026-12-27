/** The address bar holds the fund, so a jump within the page is done by hand. */
export function jump(event, id) {
  event.preventDefault();
  jumpTo(id);
}

export function jumpTo(id) {
  const target = document.getElementById(id);
  if (!target) return;
  // The bar with the next step stays on top, and on a phone it is several lines high.
  const bar = document.querySelector(".next")?.offsetHeight ?? 0;
  target.style.scrollMarginTop = `${bar + 12}px`;
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  target.scrollIntoView({ behavior: calm ? "auto" : "smooth" });
}
