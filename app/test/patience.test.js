// How often a page looks while it waits for others. No network, and no waiting: the clock is moved by hand.
import assert from "node:assert/strict";
import { test } from "node:test";
import { keepLooking } from "../page/patience.js";

const settled = () => new Promise((done) => setImmediate(done));

test("a page looks less often while nothing happens, and at once when somebody comes back", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  globalThis.document = Object.assign(new EventTarget(), { hidden: false });
  let looks = 0;
  let news = false;
  const stop = keepLooking(async () => { looks += 1; return news; }, { soon: 1000, late: 2000 });
  const pass = async (ms) => { t.mock.timers.tick(ms); await settled(); };
  const show = async (visible) => { document.hidden = !visible; document.dispatchEvent(new Event("visibilitychange")); await settled(); };

  await pass(1000);
  assert.equal(looks, 1);
  await pass(1000);
  assert.equal(looks, 1); // the next look is after a second and a half
  await pass(500);
  assert.equal(looks, 2);
  news = true;
  await pass(2000);
  assert.equal(looks, 3);
  await pass(1000); // there was news, so it looks soon again
  assert.equal(looks, 4);

  await show(false);
  await pass(1000);
  await pass(2000);
  assert.equal(looks, 4);
  await show(true);
  assert.equal(looks, 5);

  stop();
  await pass(5000);
  await show(true);
  assert.equal(looks, 5);
});
