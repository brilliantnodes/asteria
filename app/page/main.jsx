import "@fontsource-variable/archivo/wdth.css";
import "./style.css";
import { render } from "preact";
import { useEffect, useState } from "preact/hooks";
import { NAME } from "./brand.js";
import { Fund } from "./fund.jsx";
import { Home } from "./home.jsx";
import { Table } from "./table.jsx";

/** What the address bar asks for: a fund, a table where people take their seats, or the start. */
const placeInAddressBar = () => {
  const [, kind, address] = /^#\/(fund|table)\/(.+)$/.exec(location.hash) ?? [];
  return { kind, address };
};

function App() {
  const [{ kind, address }, setPlace] = useState(placeInAddressBar);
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
      {kind === "fund" && <Fund key={address} address={address} />}
      {kind === "table" && <Table key={address} address={address} />}
      {!kind && <Home />}
      <footer>Built by Brilliant Nodes, on Stellar</footer>
    </>
  );
}

render(<App />, document.getElementById("app"));
