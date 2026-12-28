// The head and the foot of every page: the project's logo and name, and the network it runs on.
import { NAME } from "../brand.js";
import { StellarLogo } from "./stellar-logo.jsx";

/** The logo in a ring. Two lines, both signed: nothing leaves this fund on a single signature. */
export const Emblem = () => (
  <svg class="emblem" viewBox="-44 -52 600 600" aria-hidden="true">
    <circle cx="256" cy="248" r="288" />
    <path class="lines" d="M76 222H436M76 400H436" />
    <path class="signed" d="M96 196C130 60 165 250 205 150S262 110 292 168S352 214 392 96M96 372C120 300 150 392 182 318S236 268 262 350S330 380 350 296S392 330 412 304" />
  </svg>
);

/** A ribbon of waves, each a little later than the one before, as engraved on share certificates. */
const RIBBON = Array.from({ length: 14 }, (_, i) => Array.from({ length: 151 }, (_, n) => {
  const x = n * 10;
  const [middle, reach] = [150 + 34 * Math.sin(x / 300), 58 + 26 * Math.sin(x / 210 + 1)];
  return `${n ? "L" : "M"}${x} ${(middle + reach * Math.sin(x / 74 + (i * Math.PI) / 7)).toFixed(1)}`;
}).join(""));

/** Ellipses around one point. Together they draw a star, which is what the name means. */
const Rosette = ({ long, wide, turns }) => Array.from({ length: turns }, (_, i) => (
  <ellipse key={i} rx={long} ry={wide} transform={`rotate(${(i * 180) / turns})`} />
));

export const Engraving = () => (
  <div class="engraving" aria-hidden="true">
    <svg class="ribbon" viewBox="0 0 1500 300" preserveAspectRatio="xMaxYMid slice">{RIBBON.map((d) => <path key={d} d={d} />)}</svg>
    <svg class="rosette" viewBox="-180 -180 360 360"><Rosette long={178} wide={62} turns={24} /><Rosette long={74} wide={26} turns={16} /></svg>
  </div>
);

/** `title` stands below the project's name, and `children` go on under both. */
export const Masthead = ({ title, children }) => (
  <>
    <div class="network">
      <p><a href="https://stellar.org/" target="_blank" rel="noreferrer">Runs on the Stellar blockchain <StellarLogo /></a></p>
      <p class="testnet">Test network, test money</p>
    </div>
    <header class="band">
      <Engraving />
      <div class="masthead">
        <a href="#/" class="brand"><Emblem /><span class="name">{NAME}</span></a>
        {title}
      </div>
      {children}
    </header>
  </>
);

export const Foot = () => (
  <footer>
    <p class="trademark">{NAME} is built on Stellar. “Stellar” is a trademark of the Stellar Development Foundation. All rights reserved.
      This is independent software, not affiliated with, sponsored or endorsed by the Stellar Development Foundation.</p>
    <a href="https://www.brilliantnodes.com/" target="_blank" rel="noreferrer">Built by <b>Brilliant Nodes</b>, on Stellar</a>
  </footer>
);
