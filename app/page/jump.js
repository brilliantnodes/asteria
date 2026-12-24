/** The address bar holds the fund, so a jump within the page is done by hand. */
export function jump(event, id) {
  event.preventDefault();
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  document.getElementById(id).scrollIntoView({ behavior: calm ? "auto" : "smooth" });
}
