import "@fontsource-variable/archivo/wdth.css";
import "./style.css";
import { render } from "preact";
import { useEffect, useState } from "preact/hooks";
import { NAME } from "./brand.js";
import { Fund } from "./fund.jsx";
import { Home } from "./home.jsx";
import { Table } from "./table.jsx";

/** What the address bar asks for: a fund, perhaps with a statement, a table where people take their seats, or the start. */
const placeInAddressBar = () => {
  const [, kind, address, statement] = /^#\/(fund|table)\/([^/]+)(?:\/statement\/(.+))?$/.exec(location.hash) ?? [];
  return { kind, address, statement };
};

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
      <footer>Built by Brilliant Nodes, on Stellar</footer>
    </>
  );
}

render(<App />, document.getElementById("app"));
