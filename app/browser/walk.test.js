// Clicks through the whole page in a real browser, against the test network: a practice fund
// from its opening to an investor who leaves, with the wrong person signing on the way. Then a
// stranger opens the same fund and has to see the same refusals. Takes about five minutes.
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
  const { press, sign, next, settled } = visitor(page);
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

  await t.test("nobody is approved without the check, and a listed name not at all", async () => {
    await page.getByRole("button", { name: "Orlan Vexley" }).click(); // on our own list of made-up names
    await sign("ask", "investor");
    await refused("too-soon", "officer", /has not screened/);
    await press("Let the agent check");
    await page.getByText("this name cannot pass the sanctions check").waitFor({ timeout: 2 * MINUTE });
    assert.match(await wordsIn(page.locator(".private")), /Recommendation: refuse/);
    await refused("decide", "officer", /has not been proved/);
    await press("Refuse as the officer");
  });

  await t.test("one signature, and the browser sends the secret check by itself", async () => {
    await page.locator("#screening input").fill(NAME);
    await sign("ask", "investor");
    await press("Let the agent check");
    await page.getByText("Passed the sanctions check, name kept secret.").waitFor({ timeout: 2 * MINUTE });
    await settled();
    await refused("decide", "agent", /Only the compliance officer/);
    await sign("decide", "officer");
    assert.match(await wordsIn(page.locator("#screening")), /is approved until/);
  });

  await t.test("a NAV needs two people", async () => {
    await sign("subscribe", "investor");
    await sign("close", "administrator");
    await page.locator("#propose-nav-seat").waitFor();
    await refused("propose-nav", "manager", /administrator/);
    await sign("propose-nav", "administrator");
    // The first NAV is of an empty fund. The page has to say what the investor's money makes of it.
    assert.match(await wordsIn(page.locator("#valuation .worked")), /Net assets \$0\.00 .*New money comes in \$500\.00 Net assets then \$500\.00 New shares .* 50 NAV per share .* \$10\.00/);
    await refused("approve-nav", "administrator", /Only the reviewer/);
    await sign("approve-nav", "reviewer");
    await press(/^Collect/);
  });

  await t.test("the contract note carries both signatures and leads to the ledger", async () => {
    await page.getByRole("button", { name: "Contract note" }).first().click();
    const paper = page.locator(".paper[open]");
    assert.match(await wordsIn(paper), /Lantern Practice Fund.*Contract note 1.*Paid in 500\.00 TUSD.*Shares bought 50.*Administrator.*proposed the NAV.*Reviewer.*approved it/);
    assert.equal(await paper.getByRole("link", { name: /^Transaction/ }).count(), 2);
    assert.match(await paper.getByRole("link", { name: "the transaction that dealt this order" }).getAttribute("href"), /\/tx\/[0-9a-f]{64}$/);
    const pages = (await page.pdf({ format: "A4" })).toString("latin1").match(/\/Type\s*\/Page\b/g);
    assert.equal(pages.length, 1);
    await paper.getByRole("button", { name: "Close" }).click();
  });

  await t.test("the manager trades alone near the live price, and only with the reviewer away from it", async () => {
    const price = page.locator("#trade-price");
    const suggested = async () => {
      await page.waitForFunction(() => document.querySelector("#trade-price")?.value, null, { timeout: MINUTE });
      return Number(await price.inputValue());
    };
    await suggested();
    assert.match(await sign("propose-payment", "manager"), /Transaction 1 is done.*The reviewer does not need to countersign/);
    await price.fill((await suggested() * 1.015).toFixed(2));
    assert.match(await sign("propose-payment", "manager"), /A reviewer needs to countersign the transaction/);
    await refused("pay-2", "manager", /Only the reviewer/);
    await sign("pay-2", "reviewer");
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
    await refused("wrong-nav", "administrator", /not exactly the closing price/); // 3% too high
    await sign("propose-nav", "administrator");
    assert.match(await wordsIn(page.locator("#valuation .compared")), /Gold .*0\.00%/);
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
    assert.equal(shown, refusals.length + 1); // and the transfer to the stranger
    assert.equal(await other.page.locator(".record .was-refused a").count(), shown);
    assert.match(await wordsIn(other.page.locator(".seal")), /it matches/);
    assert.deepEqual(other.errors, []);
  });

  assert.deepEqual(errors, []);
});
