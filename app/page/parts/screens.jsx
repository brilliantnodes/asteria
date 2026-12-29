// Whose screen is open. Every person of a fund has one, with only their own work on it. Somebody
// who holds several seats, as in a practice fund, goes from one screen to the other.
import { useState } from "preact/hooks";
import { roleName } from "../format.js";
import { jumpTo } from "../jump.js";

export const EVERYBODY = "everybody";

const ORDER = ["investor", "agent", "officer", "administrator", "reviewer", "manager"];
const ABOUT = {
  investor: "Asks to be screened, puts money in and takes it out. Has no say in prices or trades.",
  agent: "A program, not a person. Compares a name with the sanctions lists and recommends. Cannot approve anybody.",
  officer: "Decides who may hold shares, and can freeze a wallet. Never handles the money.",
  administrator: "Closes each period and proposes its NAV. Cannot approve that NAV.",
  reviewer: "A person with the second key, who approves or rejects every NAV, every bill and every trade away from the live price. Cannot propose any.",
  manager: "Buys and sells for the fund. Near the live price alone, and otherwise only with the reviewer. Cannot pay anybody alone.",
  [EVERYBODY]: "The whole fund on one page. On most lines you can also let the wrong person sign, and see the fund refuse.",
};

const slot = (address) => `asteria-screen:${address}`;

/** Which screens this device has, which one is open, and how to open another. */
export function useScreen({ address, house, people, applicant }) {
  const [chosen, setChosen] = useState(() => sessionStorage.getItem(slot(address)));
  // Whoever opened a fund also fills its empty investor's seat.
  const vacant = !applicant && !house?.seated.investor && people.agent;
  const seats = ORDER.filter((seat) => people[seat] || (seat === "investor" && vacant));
  const screens = [...seats, EVERYBODY];
  const screen = screens.includes(chosen) ? chosen : screens[0];
  /** Opens a screen, and goes to one of its sections if there is one to go to. */
  const open = (next, section) => {
    sessionStorage.setItem(slot(address), next);
    setChosen(next);
    if (section) setTimeout(() => jumpTo(section)); // once the new screen is drawn
  };
  return { screen, screens, open };
}

/** Whether one of these people is at the screen that is open. */
export const isFor = ({ screen }, ...roles) => screen === EVERYBODY || roles.includes(screen);

export function ScreenBar({ desk, turn }) {
  const { screen, screens, open, notices: { rejected, off } } = desk;
  return (
    <nav class="screens" id="screens" aria-label="Whose screen you see">
      <p class="screens-title">{desk.house.shared ? "Your screens" : "You play every person here. Whose screen do you want to see?"}</p>
      <p class="screens-choice">
        {screens.map((name) => (
          <button key={name} type="button" data-seat={name} aria-pressed={name === screen} onClick={() => open(name)}>
            {name === EVERYBODY ? "Everybody" : roleName(name)}
            {name === turn && <span class="turn">next</span>}
            {name === "manager" && rejected.length > 0 && <span class="turn is-bad">{rejected.length} rejected</span>}
            {name === "reviewer" && off.length > 0 && <span class="turn">{off.length} to look at</span>}
          </button>
        ))}
      </p>
      <p class="screens-about">{ABOUT[screen]}</p>
    </nav>
  );
}

/** Stands where somebody else has to act, with the way to their screen if this device has it. */
export function Elsewhere({ desk, role, what }) {
  const title = roleName(role).toLowerCase();
  if (desk.screen === role) return <p class="elsewhere">First it is your turn above: {what}.</p>;
  return (
    <p class="elsewhere">Waiting for the {title}: {what}.{" "}
      {desk.screens.includes(role)
        ? <button type="button" class="as-link" onClick={() => desk.open(role, "screens")}>Open the {title}'s screen</button>
        : "They sign on another device."}</p>
  );
}
