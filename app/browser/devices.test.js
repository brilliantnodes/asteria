// An account that opens with a fingerprint gets a second device and loses the first one. The new
// device signs alone afterwards. Takes about a minute.
import assert from "node:assert/strict";
import { test } from "node:test";
import { MINUTE, open, visitor, withDevices, wordsIn } from "./visitor.js";

test("a lost device does not lose the account", { timeout: 6 * MINUTE }, async () => {
  const { page, errors } = await open();
  const { press, sign } = visitor(page);
  const addDevice = await withDevices(page);
  const answer = () => wordsIn(page.locator("section:has(#devices-investor-title) :is(.done, .problem[role=alert])"));

  const phone = await addDevice("internal");
  await page.getByRole("button", { name: "Open a practice fund" }).click();
  await page.getByRole("button", { name: "My fingerprint or face" }).click({ timeout: 3 * MINUTE });
  await page.locator("#ask-seat").waitFor({ timeout: 2 * MINUTE });

  await press("Add another device");
  assert.match(await answer(), /This device already opens the account/);
  await phone(false);
  const key = await addDevice("usb");
  await press("Add another device");
  assert.match(await answer(), /The new device has signed/);
  await key(false);
  await phone(true);
  await press("Let the new device in");
  assert.match(await answer(), /each of these devices can sign alone/);
  assert.deepEqual(await page.locator(".devices li span").allInnerTexts(), ["This device", "Security key"]);

  // The phone is lost, so only the security key answers.
  await phone(false);
  await key(true);
  await press("Lost, remove it");
  assert.match(await answer(), /can no longer sign/);
  assert.deepEqual(await page.locator(".devices li span").allInnerTexts(), ["Security key"]);
  await page.reload();
  await page.locator("#screening input").fill("Quillon Vantrease");
  await sign("ask", "investor");
  await page.locator(".record li", { hasText: "Asked to be screened" }).waitFor();

  // Nobody has answered yet, so nobody else's step names this account. A visitor finds it all the same.
  const visitorsPage = await open(`${new URL(page.url()).hash}/statement/fund`);
  await visitorsPage.page.locator(".paper .proof").waitFor();
  assert.deepEqual([...errors, ...visitorsPage.errors], []);
});
