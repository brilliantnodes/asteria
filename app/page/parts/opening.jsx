// What a visitor sees while a fund opens: every step from the start, and how far it is.
import { useEffect, useRef, useState } from "preact/hooks";
import { openingSteps } from "../../lib/house.js";
import { filled } from "../patience.js";
import { OnLedger } from "./signature.jsx";

/** Seconds after which a visitor deserves an explanation. */
const SLOW = 60;

/** `hashes` are the transactions of the steps that are done, in order. */
export function Opening({ hashes, seated }) {
  const steps = openingSteps(seated);
  const box = useRef(null);
  const [started] = useState(Date.now);
  const [stepSince, setStepSince] = useState(started);
  const [now, setNow] = useState(started);
  useEffect(() => {
    box.current.scrollIntoView({ block: "nearest" });
    const clock = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(clock);
  }, []);
  useEffect(() => setStepSince(Date.now()), [hashes.length]);

  const done = hashes.length;
  const seconds = Math.floor((now - started) / 1000);
  const full = Math.round(100 * filled(done, steps.length, Math.max(0, now - stepSince) / 1000));
  return (
    <section class="opening-steps" ref={box} aria-label="Opening your fund">
      <h2>Opening your fund</h2>
      <p>It is being set up on Stellar's test network, which takes about half a minute. The page goes to
        your fund by itself.</p>
      <div class="bar" role="progressbar" aria-label="Opening your fund" aria-valuenow={full}><span style={{ width: `${full}%` }} /></div>
      <p class="how-far">
        <span role="status">{done < steps.length ? `Step ${done + 1} of ${steps.length}` : "Done"}</span>
        <span aria-hidden="true">{seconds} s</span>
      </p>
      <ol>
        {steps.map((text, i) => (
          <li key={text} class={i < done ? "is-done" : i === done ? "is-running" : ""}>
            <span class="mark" aria-hidden="true">{i < done ? "✓" : ""}</span>
            <span>{text} <OnLedger hash={hashes[i]} /></span>
          </li>
        ))}
      </ol>
      {seconds >= SLOW && <p class="small">The test network is slow at the moment. Your fund is still being opened.</p>}
    </section>
  );
}
