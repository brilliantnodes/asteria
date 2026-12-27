// What the browser tests share: the page, served as `npm run page` does, a browser, and the hands
// of a visitor. Uses the Chrome that is installed, or the one at CHROME_PATH.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { after, before } from "node:test";
import { chromium } from "playwright-core";
import { build, preview } from "vite";

export const MINUTE = 60_000;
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
export async function open(path = "", options = {}) {
  const context = await browser.newContext({ ignoreHTTPSErrors: Boolean(process.env.HTTPS_PROXY), ...options });
  const page = await context.newPage();
  page.setDefaultTimeout(MINUTE);
  const [errors, requests] = [[], []];
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("request", (request) => requests.push(request.url() + (request.postData() ?? "")));
  await page.goto(server.resolvedUrls.local[0] + path);
  return { page, errors, requests };
}

/**
 * Chrome's own stand-ins for fingerprint readers and security keys. What comes back adds one, and
 * then lays it down or picks it up again.
 */
export async function withDevices(page) {
  const devices = await page.context().newCDPSession(page);
  await devices.send("WebAuthn.enable");
  return async (transport) => {
    const { authenticatorId } = await devices.send("WebAuthn.addVirtualAuthenticator", { options: {
      protocol: "ctap2", transport, hasResidentKey: true, hasUserVerification: true,
      isUserVerified: true, automaticPresenceSimulation: true,
    } });
    return (enabled) => devices.send("WebAuthn.setAutomaticPresenceSimulation", { authenticatorId, enabled });
  };
}

export const wordsIn = async (found) => (await found.innerText()).replace(/\s+/g, " ").trim();

/** The hands of a visitor. */
export function visitor(page) {
  const settled = async () => {
    await page.waitForTimeout(300);
    await page.waitForFunction(() => !document.querySelector(".next .writing"), null, { timeout: 3 * MINUTE });
  };
  /** Whoever wants to try every seat needs the screen that has them all. */
  const everybody = async () => {
    const all = page.getByRole("button", { name: "Everybody", exact: true, pressed: false });
    if (await all.count()) await all.click();
  };
  const press = async (text) => {
    await everybody();
    await page.getByRole("button", { name: text }).first().click();
    await settled();
  };
  /** Signs a line from a seat, and returns what the page answers, or what it says comes next. */
  const sign = async (line, seat) => {
    await everybody();
    const form = page.locator(`form:has(#${line}-seat)`);
    const place = page.locator(`#${line}-seat`);
    if (await place.getAttribute("data-seat") !== seat) {
      const other = page.locator(`.sign-form:has(#${line}-seat), #${line}-seat.sign-form`).getByRole("button", { name: "Try as somebody else" });
      if (await other.count()) await other.click();
      await place.selectOption(seat);
    }
    await form.locator("button[type=submit]").click();
    await settled();
    const answer = form.locator(".stamp, .problem[role=alert], .done[role=status]");
    return wordsIn(await answer.count() ? answer.first() : page.locator(".next"));
  };
  const next = () => wordsIn(page.locator(".next"));
  return { press, sign, next, settled, everybody };
}
