// The sanctions lists the agent uses. OFAC and UN are the official ones, as fetched by
// `npm run lists`. The third holds made-up names, so that a match can be shown.
//
// They are loaded only when the agent needs them, because they are large.
const FILES = [
  () => import("../lists/ofac.json", { with: { type: "json" } }),
  () => import("../lists/un.json", { with: { type: "json" } }),
  () => import("../lists/practice.json", { with: { type: "json" } }),
];
export const loadList = async (place) => (await FILES[place]()).default;
export const loadLists = () => Promise.all(FILES.map((_, place) => loadList(place)));

/** A list as its file holds it. The SHA-256 of this is what the agent posts. */
export const textOf = (list) => JSON.stringify(list);

export const sizeOf = (lists) => lists.reduce((sum, { entries }) => sum + entries.length, 0);
