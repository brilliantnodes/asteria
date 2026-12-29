// The life of a fund as a map: from the first question about an investor to the trades with its
// money, and round again every period. An arrow travels to the step that comes next.
import { useEffect, useRef } from "preact/hooks";
import { roleName } from "../format.js";
import { Engraving } from "./masthead.jsx";

/** `path` leads from the step before to this one. `side` is where the words stand, `drop` how far below the dot. */
const STEPS = [
  { seat: "investor", does: "asks to invest", at: [22, 38], side: "left", drop: 29 },
  { seat: "agent", does: "checks sanctions lists,", also: "name kept secret", at: [312, 38], side: "right", drop: 29, path: "M22 38H312" },
  { seat: "officer", does: "approves (KYC)", at: [48, 122], side: "left", drop: 29, path: "M312 38Q338 38 338 64V96Q338 122 312 122H48" },
  { seat: "investor", does: "pays in or cashes out", at: [48, 234], side: "left", drop: 29, path: "M48 122Q22 122 22 148V208Q22 234 48 234" },
  { seat: "administrator", does: "closes the period", at: [312, 234], side: "right", drop: 29, path: "M48 234H312" },
  { seat: "administrator", does: "proposes the NAV", at: [338, 337], side: "right", drop: -3, path: "M312 234Q338 234 338 260V337" },
  { seat: "reviewer", does: "approves the NAV", at: [312, 440], side: "right", drop: -34, path: "M338 337V414Q338 440 312 440" },
  { seat: "investor", does: "collects shares or cash", at: [48, 440], side: "left", drop: -34, path: "M312 440H48" },
  { seat: "manager", does: "trades near the live price", at: [22, 366], side: "left", drop: -3, path: "M48 440Q22 440 22 414V366" },
  { seat: "reviewer", does: "signs any other transaction", at: [22, 308], side: "left", drop: -3, path: "M22 366V308" },
];
const AGAIN = "M22 308V260Q22 234 48 234"; // from the last step back to the first of the next period
const [FIRST_OF_PERIOD, LAST] = [4, STEPS.length];

/** The way from one step to another, for steps that follow each other. Anything else starts one step back. */
function wayTo(from, to, again) {
  if (to === 1) return null;
  if (from && from < to) return STEPS.slice(from, to).map(({ path }) => path).join("");
  return to === FIRST_OF_PERIOD && again ? AGAIN : STEPS[to - 1].path;
}

const TRAVEL = 1700;
const REST = 2300;
const TAIL = 95;
const ease = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2);

/** Moves the arrow along `way`, with a tail of light, and then again and again so that nobody misses it. */
function useArrow(step, again) {
  const [line, arrow] = [useRef(), useRef()];
  const before = useRef(null);
  useEffect(() => {
    const from = before.current;
    before.current = step;
    const tails = [...line.current.parentNode.querySelectorAll(".tail")];
    const [x, y] = STEPS[step - 1].at;
    const stand = () => {
      arrow.current.setAttribute("transform", `translate(${x} ${y})`);
      tails.forEach((tail) => tail.setAttribute("stroke-dasharray", "0 9999"));
    };
    if (step === 1 || matchMedia("(prefers-reduced-motion: reduce)").matches) return stand();
    let [began, first, frame] = [null, true, 0];
    const take = (way) => {
      [line.current, ...tails].forEach((path) => path.setAttribute("d", way));
      return line.current.getTotalLength();
    };
    let length = take(wayTo(from, step, again));
    const draw = (now) => {
      began ??= now;
      const passed = now - began;
      const done = length * ease(Math.min(passed / TRAVEL, 1));
      const [here, back] = [line.current.getPointAtLength(done), line.current.getPointAtLength(Math.max(done - 1, 0))];
      const ahead = line.current.getPointAtLength(Math.min(done + 1, length));
      const angle = (Math.atan2(ahead.y - back.y, ahead.x - back.x) * 180) / Math.PI;
      arrow.current.setAttribute("transform", `translate(${here.x} ${here.y}) rotate(${angle})`);
      // Once the arrow stands, its tail runs into it.
      const fade = Math.max(0, 1 - Math.max(0, passed - TRAVEL) / 450);
      tails.forEach((tail, i) => {
        const long = Math.min(done, (TAIL * (i + 1)) / tails.length) * fade;
        tail.setAttribute("stroke-dasharray", `${long} 9999`);
        tail.setAttribute("stroke-dashoffset", long - done);
      });
      if (passed > TRAVEL + REST) {
        began = now;
        if (first) length = take(wayTo(null, step, again));
        first = false;
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [step, again]);
  return [line, arrow];
}

const NODES = STEPS.map((step, i) => ({ ...step, number: i + 1, x: step.side === "left" ? 42 : 318 }));

/** `next` is what the fund waits for, and `book` counts its periods. */
export function Cycle({ next: { stage, over }, book }) {
  const period = Number(book.open_period) - (stage > FIRST_OF_PERIOD + 1 ? 1 : 0);
  const again = period > 1;
  const [line, arrow] = useArrow(stage, again);
  const isDone = (number) => number < stage || (over && number > stage);
  const { seat, does, also } = STEPS[stage - 1];
  const now = also ? `${does} ${also}` : does;
  return (
    <section class="cycle" aria-labelledby="cycle-title">
      <Engraving />
      <h2 id="cycle-title">Where the fund stands</h2>
      <p class="cycle-now">{over
        ? "One whole cycle is done. The next order starts it again."
        : <>Step {stage} of {LAST}: <b data-seat={seat}>{roleName(seat)}</b> {now}</>}</p>
      <svg viewBox="0 0 360 456" role="img" aria-label={`Step ${stage} of ${LAST}: ${roleName(seat)} ${now}`}>
        <g class="track">
          {STEPS.map(({ path }, i) => path && <path key={path} d={path} class={isDone(i + 1) || i + 1 === stage ? "is-done" : ""} />)}
          <path d={AGAIN} class={again && (stage === FIRST_OF_PERIOD || over) ? "is-done" : ""} />
        </g>
        <text class="cycle-part" x="180" y="18">KYC AND SANCTIONS SCREENING</text>
        <text class="cycle-part" x="180" y="214">{`EVERY PERIOD, NOW PERIOD ${period}`}</text>
        {NODES.map(({ number, seat: who, does: what, also: more, at: [x, y], x: words, drop, side }) => (
          <g key={number} data-seat={who} class={`stop is-${side} ${number === stage ? "is-now" : isDone(number) ? "is-done" : ""}`}>
            {number === stage && <circle class="ripple" cx={x} cy={y} r="11" />}
            <circle class="dot" cx={x} cy={y} r="7" />
            {isDone(number) && <path class="tick" d={`M${x - 3} ${y}l2.2 2.4l4 -4.6`} />}
            <text x={words} y={y + drop}>{roleName(who)}</text>
            <text class="does" x={words} y={y + drop + 16}>{what}</text>
            {more && <text class="does" x={words} y={y + drop + 31}>{more}</text>}
          </g>
        ))}
        <path ref={line} fill="none" />
        {[0.95, 0.5, 0.28].map((strength) => <path key={strength} class="tail" opacity={strength} />)}
        <g ref={arrow} class="arrow"><circle r="13" /><path d="M-5.5 -6.5L7 0L-5.5 6.5L-2.5 0Z" /></g>
      </svg>
    </section>
  );
}
