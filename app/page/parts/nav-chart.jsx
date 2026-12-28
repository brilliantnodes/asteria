// The value of one share over time, one point for each period.
import { useState } from "preact/hooks";
import { dollars, sharePrice, utcDay } from "../format.js";

/** Round numbers around the prices, for the lines behind the graph. */
export function ticksFor(low, high) {
  const room = Math.max(high - low, high * 0.002);
  const rough = room / 3;
  const size = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((n) => n * size).find((n) => n >= rough);
  const first = Math.floor(low / step);
  const last = Math.max(Math.ceil(high / step), first + 1);
  return Array.from({ length: last - first + 1 }, (_, i) => Number(((first + i) * step).toPrecision(12)));
}

/** `points` hold a name, a time, the price of a share and perhaps the fund's net assets, oldest first. */
export function NavChart({ points }) {
  const [chosen, setChosen] = useState(null);
  const last = points.length - 1;
  const at = Math.min(chosen ?? last, last);
  const prices = points.map(({ price }) => Number(price) / 1e7);
  const ticks = ticksFor(Math.min(...prices), Math.max(...prices));
  const [low, high] = [ticks[0], ticks.at(-1)];
  const x = (i) => (last === 0 ? 50 : (i / last) * 100);
  const y = (price) => 100 - ((price - low) / (high - low)) * 100;
  const line = prices.map((price, i) => `${x(i)},${y(price)}`).join(" ");
  const point = points[at];
  const worth = point.value === undefined ? "" : `, net assets ${dollars(point.value)}`;
  const words = `${point.name}, ${utcDay(point.at)}: ${sharePrice(point.price)} dollars a share${worth}`;
  const digits = Math.min(4, Math.max(2, -Math.floor(Math.log10(ticks[1] - ticks[0]))));

  const follow = (event) => {
    const { left, width } = event.currentTarget.getBoundingClientRect();
    setChosen(Math.max(0, Math.min(last, Math.round(((event.clientX - left) / width) * last))));
  };
  const keys = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: last };
  const press = (event) => {
    if (!(event.key in keys)) return;
    event.preventDefault();
    setChosen(Math.max(0, Math.min(last, keys[event.key])));
  };
  return (
    <figure class="nav-chart">
      <figcaption>
        <b>NAV per share</b>
        <span><strong>{sharePrice(point.price)}</strong> dollars</span>
        <span class="small">{point.name}, {utcDay(point.at)}{worth}</span>
      </figcaption>
      <div class="plot" role="slider" tabIndex={0} aria-label="NAV per share" aria-valuemin={1} aria-valuemax={points.length}
        aria-valuenow={at + 1} aria-valuetext={words} onPointerMove={follow} onPointerDown={follow} onPointerLeave={() => setChosen(null)} onKeyDown={press}>
        {ticks.map((tick) => <span key={tick} class="tick" style={{ top: `${y(tick)}%` }}><i>{tick.toFixed(digits)}</i></span>)}
        <span class="cross" style={{ left: `${x(at)}%` }} />
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <polygon points={`${x(0)},100 ${line} ${x(last)},100`} />
          <polyline points={line} vector-effect="non-scaling-stroke" />
        </svg>
        <span class="dot" style={{ left: `${x(at)}%`, top: `${y(prices[at])}%` }} />
      </div>
      <p class="ends small"><span>{points[0].name}</span>{last > 0 && <span>{points[last].short ?? points[last].name}</span>}</p>
    </figure>
  );
}
