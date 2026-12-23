import "@fontsource-variable/archivo/wdth.css";
import "./style.css";
import { render } from "preact";
import { useEffect, useState } from "preact/hooks";
import { NAME } from "./brand.js";
import { Fund } from "./fund.jsx";
import { Home } from "./home.jsx";

const fundInAddressBar = () => /^#\/fund\/(C[A-Z2-7]{55})$/.exec(location.hash)?.[1];

function App() {
  const [fund, setFund] = useState(fundInAddressBar);
  useEffect(() => {
    const follow = () => {
      setFund(fundInAddressBar());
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
      {fund ? <Fund key={fund} address={fund} /> : <Home />}
      <footer>Built by Brilliant Nodes, on Stellar</footer>
    </>
  );
}

render(<App />, document.getElementById("app"));
