// The contracts as `stellar contract build --optimize` leaves them.
import { existsSync, readFileSync } from "node:fs";

const FILES = {
  fund: "target/wasm32v1-none/release/fund",
  registry: "target/wasm32v1-none/release/registry",
  desk: "target/wasm32v1-none/release/test_desk",
  witness: "target/wasm32v1-none/release/witness",
  agentAccount: "accounts/target/wasm32v1-none/release/agent_account",
  recommendOnly: "accounts/target/wasm32v1-none/release/recommend_only",
  passkeyAccount: "accounts/target/wasm32v1-none/release/passkey_account",
  nameCheck: "target/wasm32v1-none/release/name_check",
};

const place = (path) => new URL(`../../${path}.wasm`, import.meta.url);
const isBuilt = ([, path]) => existsSync(place(path));

/** The names of the contracts that are not built yet. */
export const missingBuilds = () => Object.entries(FILES).filter((file) => !isBuilt(file)).map(([name]) => name);

/** The code of every contract that is built. */
export const readBuilds = () => Object.fromEntries(
  Object.entries(FILES).filter(isBuilt).map(([name, path]) => [name, readFileSync(place(path))]),
);
