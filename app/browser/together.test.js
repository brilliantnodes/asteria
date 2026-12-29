// Four people run one fund, each in a browser of their own, as they would on four devices. The
// reviewer signs with a passkey on a phone. They meet through a link, with no server in between.
// Takes about three minutes.
import assert from "node:assert/strict";
import { test } from "node:test";
import { MINUTE, open, visitor, withDevices, wordsIn } from "./visitor.js";

const NAME = "Quillon Vantrease";

/** Somebody who opened the link, with the hands to use the page. */
async function guest(link, options) {
  const window = await open(link, options);
  return { ...window, ...visitor(window.page) };
}

const sit = async ({ page }, seat, how) => {
  await page.locator("select").selectOption(seat);
  await page.getByRole("button", { name: how }).click();
  await page.getByRole("heading", { name: /^You are the/ }).waitFor({ timeout: 2 * MINUTE });
};

test("a fund run by people on different devices", { timeout: 15 * MINUTE }, async (t) => {
  const host = await guest("");
  let officer;
  let reviewer;
  let investor;
  const all = () => [host, officer, reviewer, investor];
  const turnOf = ({ page }) => page.getByText("Your turn.").waitFor({ timeout: 2 * MINUTE });

  await t.test("everybody takes a seat through one link", async () => {
    await host.page.getByRole("button", { name: "Run one with other people" }).click();
    const link = new URL(await host.page.locator(".invite code").innerText()).hash;
    [officer, reviewer, investor] = await Promise.all([
      guest(link),
      guest(link, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }),
      guest(link),
    ]);
    await (await withDevices(reviewer.page))("internal");
    // The officer's page reloads while the seat is still on its way to the ledger.
    const isSent = (response) => (response.request().postData() ?? "").includes('"sendTransaction"');
    const onItsWay = officer.page.waitForResponse(isSent, { timeout: 2 * MINUTE });
    const seated = (async () => {
      await officer.page.locator("select").selectOption("officer");
      await officer.page.getByRole("button", { name: "A key made on this device" }).click();
      await onItsWay;
      await officer.page.reload();
      await officer.page.getByRole("heading", { name: /^You are the/ }).waitFor({ timeout: MINUTE });
    })();
    await Promise.all([
      seated,
      sit(reviewer, "reviewer", "My fingerprint or face"),
      sit(investor, "investor", "A key made on this device"),
    ]);
    await host.page.waitForFunction(() => document.querySelectorAll(".seats .scribble").length === 3, null, { timeout: MINUTE });
    await host.page.getByRole("button", { name: "Open the fund" }).click();
    await Promise.all(all().map(({ page }) => page.locator(".next").waitFor({ timeout: 3 * MINUTE })));
    assert.match(await wordsIn(reviewer.page.locator(".fund-head")), /You are the reviewer\./);
    assert.match(await wordsIn(host.page.locator(".fund-head")), /the manager, the administrator and the screening agent/);
  });

  await t.test("the investor is screened, with private notes from person to person", async () => {
    await investor.page.locator("#screening input").fill(NAME);
    await investor.sign("ask", "investor");
    const nameNote = await investor.page.locator(".note-out textarea").inputValue();
    await turnOf(officer);
    await officer.press("Let the agent in");
    await host.page.locator(".note-in textarea").fill(nameNote);
    await host.page.getByRole("button", { name: "Let the agent check" }).click({ timeout: 2 * MINUTE });
    await host.settled();
    const report = await host.page.locator(".note-out textarea").inputValue();
    await officer.page.locator(".note-in textarea").fill("something else");
    await officer.page.getByText("This is not a note from this page").waitFor();
    await officer.page.locator(".note-in textarea").fill(report);
    await officer.page.getByText("Recommendation: approve").waitFor();
    // The investor's own browser sends the secret check, without another signature.
    await officer.page.locator(".next", { hasText: "decides on the wallet" }).waitFor({ timeout: 2 * MINUTE });
    await officer.sign("decide", "officer");
    await turnOf(investor);
  });

  await t.test("nobody can sign for somebody on another device", async () => {
    await investor.sign("subscribe", "investor");
    await host.sign("close", "administrator");
    await host.page.locator("#propose-nav-seat").waitFor();
    await host.sign("propose-nav", "administrator");
    assert.match(await host.sign("approve-nav", "administrator"), /^Refused.*Only the reviewer/);
    await turnOf(reviewer);
    await reviewer.sign("approve-nav", "reviewer"); // with the fingerprint
    await turnOf(investor);
    await investor.press(/^Collect/);
    // A price far from the live one, so the manager's signature is not enough.
    const price = host.page.locator("#trade-price");
    await host.page.waitForFunction(() => document.querySelector("#trade-price")?.value, null, { timeout: MINUTE });
    await price.fill((Number(await price.inputValue()) * 1.015).toFixed(2));
    await host.sign("propose-payment", "manager");
    await turnOf(reviewer);
    await reviewer.sign("pay-1", "reviewer");
    await host.page.getByText("Earlier transactions").waitFor({ timeout: MINUTE });
  });

  await t.test("the host closes the page and comes back to the same seats", async () => {
    const [address, context] = [host.page.url(), host.page.context()];
    await host.page.close();
    const again = await context.newPage();
    await again.goto(address);
    await again.locator(".fund-head", { hasText: "the manager, the administrator and the screening agent" }).waitFor({ timeout: MINUTE });
    await again.locator(".next").waitFor();
  });

  await t.test("everybody sees the refusal, and no name reached the network", async () => {
    await reviewer.page.locator(".record .was-refused").first().waitFor({ timeout: MINUTE });
    for (const { errors, requests } of all()) {
      assert.deepEqual(errors, []);
      assert.ok(!requests.some((request) => request.includes("Quillon")));
    }
  });
});
