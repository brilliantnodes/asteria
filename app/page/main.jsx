import "@fontsource-variable/archivo/wdth.css";
import "./style.css";
import { render } from "preact";
import { useEffect, useState } from "preact/hooks";
import { Fund } from "./fund.jsx";
import { Home } from "./home.jsx";
import { Foot } from "./parts/masthead.jsx";
import { Table } from "./table.jsx";
import { whenWaiting } from "./wallet.js";

/** What the address bar asks for: a fund, perhaps with one of its papers, a table where people take their seats, or the start. */
const placeInAddressBar = () => {
  const [, kind, address, paper, asked] = /^#\/(fund|table)\/([^/]+)(?:\/(statement|factsheet|tax)(?:\/(.+))?)?$/.exec(location.hash) ?? [];
  return { kind, address, paper, asked };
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
  const [{ kind, address, paper, asked }, setPlace] = useState(placeInAddressBar);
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
      {kind === "fund" && <Fund key={address} address={address} paper={paper} asked={asked} />}
      {kind === "table" && <Table key={address} address={address} />}
      {!kind && <Home />}
      <WalletWaits />
      <Foot />
    </>
  );
}

render(<App />, document.getElementById("app"));
