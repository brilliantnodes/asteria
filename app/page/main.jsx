import "@fontsource-variable/archivo/wdth.css";
import "./style.css";
import { render } from "preact";
import { useEffect, useState } from "preact/hooks";
import { NAME } from "./brand.js";
import { Fund } from "./fund.jsx";
import { Home } from "./home.jsx";
import { Table } from "./table.jsx";
import { whenWaiting } from "./wallet.js";

/** What the address bar asks for: a fund, perhaps with a statement, a table where people take their seats, or the start. */
const placeInAddressBar = () => {
  const [, kind, address, statement] = /^#\/(fund|table)\/([^/]+)(?:\/statement\/(.+))?$/.exec(location.hash) ?? [];
  return { kind, address, statement };
};

/** Stays in sight while the visitor's wallet waits for them. */
function WalletWaits() {
  const [stop, setStop] = useState(null);
  useEffect(() => whenWaiting((way) => setStop(() => way)), []);
  return stop && (
    <aside class="wallet-waits" role="status">
      <p><b>Varial is waiting for you.</b> Answer in its window. If you cannot see it, look behind this one or
        press Varial's button in the browser's toolbar.</p>
      <button type="button" onClick={stop}>Stop waiting</button>
    </aside>
  );
}

function App() {
  const [{ kind, address, statement }, setPlace] = useState(placeInAddressBar);
  useEffect(() => {
    const follow = () => {
      setPlace(placeInAddressBar());
      scrollTo(0, 0);
    };
    addEventListener("hashchange", follow);
    return () => removeEventListener("hashchange", follow);
  }, []);
  return (
    <>
      <header class="masthead">
        <a href="#/" class="name">{NAME}</a>
        <span class="testnet">Test network, test money</span>
      </header>
      {kind === "fund" && <Fund key={address} address={address} asked={statement} />}
      {kind === "table" && <Table key={address} address={address} />}
      {!kind && <Home />}
      <WalletWaits />
      <footer><a href="https://www.brilliantnodes.com/" target="_blank" rel="noreferrer">Built by <b>Brilliant Nodes</b>, on Stellar</a></footer>
    </>
  );
}

render(<App />, document.getElementById("app"));
