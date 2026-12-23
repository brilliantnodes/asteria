// The contracts as `stellar contract build --optimize` leaves them.
import { readFileSync } from "node:fs";

const FILES = {
  fund: "target/wasm32v1-none/release/fund",
  registry: "target/wasm32v1-none/release/registry",
  desk: "target/wasm32v1-none/release/test_desk",
  witness: "target/wasm32v1-none/release/witness",
  agentAccount: "agent/target/wasm32v1-none/release/agent_account",
  recommendOnly: "agent/target/wasm32v1-none/release/recommend_only",
};

export const readBuilds = () => Object.fromEntries(Object.entries(FILES).map(
  ([name, path]) => [name, readFileSync(new URL(`../../${path}.wasm`, import.meta.url))],
));
