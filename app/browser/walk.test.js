// Clicks through the whole page in a real browser, against the test network: a practice fund
// from its opening to an investor who leaves, with the wrong person signing on the way. Then a
// stranger opens the same fund and has to see the same refusals. Takes about four minutes.
import assert from "node:assert/strict";
import { test } from "node:test";
import { MINUTE, open, visitor, wordsIn } from "./visitor.js";

const NAME = "Quillon Vantrease"; // must never leave the browser

/**
 * The page counts the shares a second time in Stellar's public list of accounts. That list can be
 * down while the network runs. Then the page has to say so, and this asks the list itself first.
 */
async function sharesCounted(page) {
  const counted = page.getByText("Stellar counts the same number of shares");
  const silent = page.getByText("Stellar's public list of accounts does not answer now");
  await counted.or(silent).waitFor({ timeout: 2 * MINUTE });
  if (await counted.count() > 0) return;
  const { status } = await fetch("https://horizon-testnet.stellar.org/assets?limit=1");
  assert.ok(status >= 500, `the list answers (${status}), but the page says that it does not`);
}

test("a fund's whole life, clicked through in a browser", { timeout: 15 * MINUTE }, async (t) => {
  const { page, errors, requests } = await open();
  const { press, sign, next } = visitor(page);
  const refusals = [];
  const refused = async (line, seat, why) => {
    const answer = await sign(line, seat);
    assert.match(answer, /^Refused/, `${line} as ${seat}`);
    assert.match(answer, why);
    refusals.push(answer);
  };

  await t.test("opens, and seats a practice investor", async () => {
    await page.getByRole("button", { name: "Open a practice fund" }).click();
    await page.getByRole("button", { name: "A practice investor" }).click({ timeout: 3 * MINUTE });
    await page.locator("#ask-seat").waitFor();
  });

  await t.test("a name in other letters cannot be sent", async () => {
    await page.locator("#screening input").fill("Аdа Ехаmрlе");
    assert.ok(await page.getByRole("button", { name: "Ask to be screened" }).isDisabled());
    await page.locator("#screening input").fill(NAME);
  });

  await t.test("nobody is approved without the check and the proof", async () => {
    await sign("ask", "investor");
    await refused("too-soon", "officer", /has not screened/);
    await press("Let the agent check");
    await refused("decide", "officer", /has not been proved/);
    await press("Prove the name is on no sanctions list");
    await refused("decide", "agent", /Only the compliance officer/);
    await sign("decide", "officer");
    assert.match(await wordsIn(page.locator("#screening")), /is approved until/);
  });

  await t.test("a price needs two people and has to be near the feed", async () => {
    await sign("subscribe", "investor");
    await sign("close", "administrator");
    await page.locator("#propose-nav-seat").waitFor();
    await refused("propose-nav", "manager", /administrator/);
    await sign("propose-nav", "administrator");
    // The first price is of an empty fund. The page has to say where the investor's money is.
    assert.match(await wordsIn(page.locator(".coming-in")), /New money comes in 500\.00 New shares for it at 10\.00 each 50 .*50 shares 500\.00/);
    await refused("approve-nav", "administrator", /Only the reviewer/);
    await sign("approve-nav", "reviewer");
    await press(/^Collect/);
  });

  await t.test("the contract note carries both signatures and leads to the ledger", async () => {
    await page.getByRole("button", { name: "Contract note" }).first().click();
    const paper = page.locator(".paper[open]");
    assert.match(await wordsIn(paper), /Lantern Practice Fund.*Contract note 1.*Paid in 500\.00 TUSD.*Shares bought 50.*Administrator.*proposed the price.*Reviewer.*approved it/);
    assert.equal(await paper.getByRole("link", { name: /^Transaction/ }).count(), 2);
    assert.match(await paper.getByRole("link", { name: "the transaction that dealt this order" }).getAttribute("href"), /\/tx\/[0-9a-f]{64}$/);
    const pages = (await page.pdf({ format: "A4" })).toString("latin1").match(/\/Type\s*\/Page\b/g);
    assert.equal(pages.length, 1);
    await paper.getByRole("button", { name: "Close" }).click();
  });

  await t.test("a payment needs two people and a payee in the terms", async () => {
    await sign("propose-payment", "manager");
    await refused("pay-1", "manager", /Only the reviewer/);
    await sign("pay-1", "reviewer");
    await page.locator("#payments select").first().selectOption("friend");
    await refused("propose-payment", "manager", /not in the fund's terms/);
  });

  await t.test("the books and Stellar agree all along", async () => {
    await sharesCounted(page);
  });

  await t.test("the investor leaves with a slice of everything, alone", async () => {
    await sign("redeem", "investor");
    await sign("close", "administrator");
    await page.locator("#propose-nav-seat").waitFor();
    await sign("propose-nav", "administrator");
    await sign("approve-nav", "reviewer");
    await page.locator("button:enabled", { hasText: "Take it in kind" }).click({ timeout: 4 * MINUTE });
    await page.getByText(/You left with/).waitFor({ timeout: 2 * MINUTE });
    // Fewer shares are left now. That must not look like shares made by hand.
    await sharesCounted(page);
    assert.equal(await page.locator(".factsheet .problem").count(), 0);
  });

  await t.test("a stranger and a frozen wallet get no shares", async () => {
    await press("Send 1 share to a stranger");
    assert.match(await wordsIn(page.locator("#safety .stamp").first()), /paymentNotAuthorized/);
    await sign("freeze", "officer");
    assert.match(await next(), /lifts the freeze/);
    await sign("freeze", "officer");
  });

  await t.test("the name and the secret number never left the browser", async () => {
    const kept = await page.evaluate(() => JSON.stringify(Object.values(sessionStorage)));
    const secret = /secret[\\":]+([0-9a-f]{62})/.exec(kept)?.[1];
    assert.ok(secret, "the page keeps the secret number in this tab");
    for (const private_ of ["Quillon", "Vantrease", secret]) {
      assert.ok(!requests.some((request) => request.includes(private_)), private_);
    }
  });

  await t.test("somebody else sees every refusal, with its transaction", async () => {
    const other = await open(new URL(page.url()).hash);
    await other.page.locator(".record .was-refused").first().waitFor({ timeout: 2 * MINUTE });
    const shown = await other.page.locator(".record .was-refused").count();
    assert.equal(shown, refusals.length + 1); // and the payment to the stranger
    assert.equal(await other.page.locator(".record .was-refused a").count(), shown);
    assert.match(await wordsIn(other.page.locator(".seal")), /it matches/);
    assert.deepEqual(other.errors, []);
  });

  assert.deepEqual(errors, []);
});
