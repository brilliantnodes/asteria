// Clicks through the whole page in a real browser, against the test network: a practice fund
// from its opening to an investor who leaves, with the wrong person signing on the way. Then a
// stranger opens the same fund and has to see the same refusals.
//
// Uses the Chrome that is installed, or the one at CHROME_PATH. Takes about four minutes.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { after, before, test } from "node:test";
import { chromium } from "playwright-core";
import { build, preview } from "vite";

const NAME = "Quillon Vantrease"; // must never leave the browser
const MINUTE = 60_000;
const outDir = mkdtempSync(join(tmpdir(), "asteria-walk-"));
let server;
let browser;

before(async () => {
  const page = {
    root: fileURLToPath(new URL("../page", import.meta.url)),
    logLevel: "error",
    build: { outDir },
    preview: { port: 0 },
  };
  await build(page);
  server = await preview(page);
  const { CHROME_PATH: executablePath, HTTPS_PROXY: proxy } = process.env;
  browser = await chromium.launch({
    ...(executablePath ? { executablePath } : { channel: "chrome" }),
    ...(proxy && { proxy: { server: proxy, bypass: "localhost" } }),
  });
});

after(async () => {
  await browser?.close();
  await server?.close();
  rmSync(outDir, { recursive: true, force: true });
});

/** A window of its own, which notes every request and every error of the page. */
async function open(path = "") {
  const context = await browser.newContext({ ignoreHTTPSErrors: Boolean(process.env.HTTPS_PROXY) });
  const page = await context.newPage();
  page.setDefaultTimeout(MINUTE);
  const [errors, requests] = [[], []];
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("request", (request) => requests.push(request.url() + (request.postData() ?? "")));
  await page.goto(server.resolvedUrls.local[0] + path);
  return { page, errors, requests };
}

const wordsIn = async (found) => (await found.innerText()).replace(/\s+/g, " ").trim();

/** The hands of a visitor. */
function visitor(page) {
  const settled = async () => {
    await page.waitForTimeout(300);
    await page.waitForFunction(() => !document.querySelector(".next .writing"), null, { timeout: 3 * MINUTE });
  };
  const press = async (text) => {
    await page.getByRole("button", { name: text }).first().click();
    await settled();
  };
  /** Signs a line from a seat, and returns what the page answers, or what it says comes next. */
  const sign = async (line, seat) => {
    const form = page.locator(`form:has(#${line}-seat)`);
    await form.locator(`#${line}-seat`).selectOption(seat);
    await form.locator("button[type=submit]").click();
    await settled();
    const answer = form.locator(".stamp, .problem[role=alert], .done[role=status]");
    return wordsIn(await answer.count() ? answer.first() : page.locator(".next"));
  };
  const next = () => wordsIn(page.locator(".next"));
  return { press, sign, next, settled };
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
    await press("Prove it without the name");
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
    await refused("approve-nav", "administrator", /Only the reviewer/);
    await sign("approve-nav", "reviewer");
    await press(/^Collect/);
  });

  await t.test("a payment needs two people and a payee in the terms", async () => {
    await sign("propose-payment", "manager");
    await refused("pay-1", "manager", /Only the reviewer/);
    await sign("pay-1", "reviewer");
    await page.locator("#payments select").first().selectOption("friend");
    await refused("propose-payment", "manager", /not in the fund's terms/);
  });

  await t.test("the books and Stellar agree all along", async () => {
    await page.getByText("Stellar counts the same number of shares").waitFor({ timeout: 2 * MINUTE });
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
    await page.getByText("Stellar counts the same number of shares").waitFor({ timeout: 2 * MINUTE });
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
