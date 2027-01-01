// Goes from screen to screen, the way the page itself points: each person of a practice fund finds
// their own work there and nobody else's. Takes about three minutes.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { checksOf, readAuditFile } from "../lib/audit.js";
import { MINUTE, open, visitor, wordsIn } from "./visitor.js";

const PLACES = {
  Investor: ["screening", "dealing", "account", "safety"],
  "Screening agent": ["screening"],
  "Compliance officer": ["screening", "investors", "safety"],
  Administrator: ["valuation", "books"],
  Reviewer: ["valuation", "payments"],
  Manager: ["performance", "holdings", "payments"],
  Everybody: ["screening", "investors", "dealing", "account", "valuation", "books", "performance", "holdings", "payments", "safety"],
};

test("each person has a screen of their own", { timeout: 8 * MINUTE }, async (t) => {
  const { page, errors } = await open();
  const { settled, next } = visitor(page);
  const bar = page.locator(".screens");
  const onMap = async (step) => assert.match(await page.locator(".cycle svg[role=img]").getAttribute("aria-label"), step);
  const shown = () => page.locator(".work > section[id]").evaluateAll((all) => all.map(({ id }) => id));
  /** Goes to the screen of whoever is next, if another one is open, and presses the button there. */
  const act = async (who, button) => {
    const go = page.locator(".next button.go");
    if (await go.count()) await go.click();
    assert.match(await wordsIn(bar.locator("[aria-pressed=true]")), new RegExp(`^${who}`));
    await page.locator(".work").getByRole("button", { name: button }).first().click();
    await settled();
  };

  await t.test("opens on the investor's screen", async () => {
    await page.getByRole("button", { name: "Open a practice fund" }).click();
    await page.getByRole("button", { name: "A practice investor" }).click({ timeout: 3 * MINUTE });
    await page.locator("#ask-seat").waitFor();
    assert.deepEqual(await shown(), PLACES.Investor);
  });

  await t.test("every screen has only its person's work", async () => {
    for (const [who, places] of Object.entries(PLACES)) {
      await bar.getByRole("button", { name: who }).click();
      assert.deepEqual(await shown(), places, who);
      const wrong = await page.getByRole("button", { name: "Try as somebody else" }).count();
      assert.equal(wrong > 0, who === "Everybody", who);
      // The whole fund's statements are not on the investor's screen, and its file for an auditor is only on the manager's.
      const papers = (name) => page.getByRole("button", { name }).count();
      assert.equal(await papers("Monthly and annual statements"), who === "Investor" ? 0 : 1, who);
      assert.equal(await papers("File for an auditor"), who === "Manager" ? 1 : 0, who);
    }
    // Who tries to sign for somebody else on the screen with everybody does not follow to a person's own screen.
    const others = page.locator("select[id$='-seat']");
    await page.getByRole("button", { name: "Try as somebody else" }).first().click();
    assert.equal(await others.count(), 1);
    await bar.getByRole("button", { name: "Investor" }).click();
    assert.equal(await others.count(), 0);
    assert.equal(await page.locator("#ask-seat").getAttribute("data-seat"), "investor");
  });

  await t.test("the page leads from person to person, up to the first NAV", async () => {
    await onMap(/^Step 1 of 10: Investor/);
    await act("Investor", "Ask to be screened");
    await onMap(/^Step 2 of 10: Screening agent/);
    await act("Screening agent", "Let the agent check");
    await page.locator(".lists-used", { hasText: "same copy" }).waitFor({ timeout: MINUTE });
    assert.match(await wordsIn(page.locator(".lists-used")), /US Treasury.*UN Security Council/);
    // The investor's browser sends the secret check by itself, so the investor signs only once.
    await page.locator(".next", { hasText: "The compliance officer decides on the wallet" }).waitFor({ timeout: 2 * MINUTE });
    await onMap(/^Step 3 of 10: Compliance officer/);
    await act("Compliance officer", "Approve this wallet");
    const inAYear = new Date(Date.now() + (365 * 24 - 1) * 60 * MINUTE).getUTCFullYear();
    await page.locator("#investors", { hasText: new RegExp(`Ada Example.*Approved.*${inAYear}`) }).waitFor({ timeout: MINUTE });
    await page.locator(".next button.go").click();
    assert.equal(await page.locator(".private").count(), 0); // the agent's file is for the officer
    await act("Investor", "Subscribe");
    await act("Administrator", /^Close period/);
    await page.locator("#propose-nav-seat").waitFor();
    const firstNav = /Net assets \$0\.00 NAV divider per share fixed in the terms 10 New money comes in \$500\.00 Net assets then \$500\.00 New shares \$500\.00 ÷ 10 50 NAV per share \$500\.00 ÷ 50 shares \$10\.00/;
    assert.match(await wordsIn(page.locator("#valuation")), firstNav);
    await act("Administrator", "Propose a NAV of 10.00 per share");
    await act("Reviewer", "Reject as the reviewer");
    await bar.getByRole("button", { name: "Administrator" }).click();
    assert.match(await wordsIn(page.locator("#valuation .rejected")), /rejected your NAV\. Reason: “/);
    await page.locator("#propose-nav-seat").waitFor();
    await act("Administrator", "Propose a NAV of 10.00 per share");
    await onMap(/^Step 7 of 10: Reviewer/);
    await page.locator(".next button.go").click();
    assert.match(await wordsIn(page.locator("#valuation")), firstNav);
    assert.match(await wordsIn(page.locator("#valuation")), /the investors get 50 shares, and the net assets are exactly 500\.00 dollars/);
    await act("Reviewer", "Approve a NAV of 10.00 per share");
    await onMap(/^Step 8 of 10: Investor/);
    await act("Investor", /^Collect/);
    await onMap(/^Step 9 of 10: Manager/);
  });

  await t.test("the investor has a portfolio, and papers to save as PDF files", async () => {
    await page.locator(".portfolio", { hasText: /500\.00 dollars.*50 shares at 10\.00.*You put in ?500\.00/ }).waitFor({ timeout: MINUTE });
    for (const [button, words, pages] of [
      ["Fund Factsheet", /Fund Factsheet, .*NAV per share 10\.00 dollars Assets under management 500\.00 .*Past performance does not guarantee future results.*Main risks/, 2],
      ["Monthly or annual statement", /Statement, .*Money put in 500\.00/, 1],
      ["Tax information", /Tax information .*not tax advice.*Form 8949/, 2],
    ]) {
      await page.getByRole("button", { name: button }).click();
      const paper = page.locator(".paper");
      await paper.locator(".proof").waitFor();
      assert.match(await wordsIn(paper), words);
      assert.equal(await paper.getByLabel("Whose").count(), 0); // an investor sees no other statement than their own
      const [file] = await Promise.all([page.waitForEvent("download"), paper.getByRole("button", { name: "Save as PDF" }).click()]);
      const bytes = readFileSync(await file.path()).toString("latin1");
      assert.match(bytes, /^%PDF-/);
      const count = bytes.match(/\/Type\s*\/Page\b/g).length;
      assert.ok(count <= pages, `${button}: ${count} pages`);
      await paper.getByRole("button", { name: "Close" }).click();
    }
  });

  /** Proposes to buy gold for 60 dollars, this many percent above the page's own suggestion. */
  const buyGold = async (above) => {
    const price = page.locator("#trade-price");
    await page.waitForFunction(() => document.querySelector("#trade-price")?.value, null, { timeout: MINUTE });
    await page.locator("#payments form input").first().fill("60");
    if (above) await price.fill((Number(await price.inputValue()) * (1 + above / 100)).toFixed(2));
    await page.locator("#payments form button[type=submit]").first().click();
    await settled();
    return wordsIn(page.locator("#payments"));
  };

  await t.test("a trade near the live price needs only the manager", async () => {
    await page.locator(".next button.go").click();
    assert.match(await buyGold(0), /Transaction 1 is done.*The reviewer does not need to countersign this transaction/);
    assert.match(await buyGold(0.7), /Transaction 2 is done/);
    await bar.getByRole("button", { name: "Reviewer" }).click();
    const notice = page.getByRole("alert").filter({ hasText: "This transaction had a deviation of" });
    assert.match(await wordsIn(notice), /a deviation of 0\.\d\d% from the live price at the time of the transaction\. Transaction 2: Buy gold/);
    await notice.getByRole("button", { name: "I have seen it" }).click();
    assert.equal(await notice.count(), 0);
  });

  await t.test("a trade far from it waits for the reviewer, and both of them read why", async () => {
    await bar.getByRole("button", { name: "Manager" }).click();
    assert.match(await buyGold(1.5), /A reviewer needs to countersign the transaction/);
    assert.match(await wordsIn(page.locator(".notice")), /A reviewer needs to countersign the transaction\. Transaction 3: Buy gold .*1\.\d\d% above the live price/);
    await onMap(/^Step 10 of 10: Reviewer/);
    await act("Reviewer", "Reject as the reviewer");
    assert.match(await wordsIn(bar), /Manager ?1 rejected/);
    await bar.getByRole("button", { name: "Manager" }).click();
    const warning = page.getByRole("alert").filter({ hasText: "rejected" });
    assert.match(await wordsIn(warning), /Transaction 3: Buy gold for 60\.00 dollars.*Reason: “The price is too far from the market”/);
    await warning.getByRole("button", { name: "I have seen it" }).click();
    assert.equal(await warning.count(), 0);
    await buyGold(1.5);
    await act("Reviewer", "Countersign and trade");
    assert.match(await wordsIn(page.locator("#payments")), /Done, 0\.0\d+ oz came in ?signed by the manager and the reviewer/);
  });

  await t.test("each person reads what they need about the fund", async () => {
    assert.match(await next(), /The investor hands some shares in/);
    await onMap(/^Step 4 of 10: Investor/); // the next period
    assert.match(await wordsIn(page.locator(".cycle")), /now period 2/i);
    await bar.getByRole("button", { name: "Investor" }).click();
    const record = page.locator(".record");
    assert.match(await wordsIn(record), /Your record.*Reviewer Approved the NAV/);
    assert.equal(await record.locator("li", { hasText: /transaction|Closed|Proposed|Rejected/ }).count(), 0);
    await bar.getByRole("button", { name: "Administrator" }).click();
    assert.match(await wordsIn(record), /The record.*Reviewer Countersigned a transaction/);
    await page.locator("#books .register", { hasText: /Ada Example.*500\.00.*50.*100\.0%.*Total/ }).waitFor({ timeout: MINUTE });
    assert.match(await wordsIn(page.locator("#books .nav-history")), /10\.00 first 500\.00 0\.00 50 500\.00/);
    await bar.getByRole("button", { name: "Manager" }).click();
    await page.locator("#holdings", { hasText: /Gold ?0\.\d+ oz.*Total.*Buy gold/ }).waitFor({ timeout: MINUTE });
    await page.locator("#performance", { hasText: /NAV per share.*Now.*Today ?This month ?This year.*Gold.*Profit or loss/ }).waitFor({ timeout: MINUTE });
    await page.getByRole("slider", { name: "NAV per share" }).press("Home");
    assert.match(await wordsIn(page.locator("#performance figcaption")), /10\.00 dollars Period 1,/);
  });

  await t.test("an investor hands an auditor their own orders, and the manager the whole fund's", async () => {
    const form = page.locator(".for-auditor");
    const lastYear = new Date().getUTCFullYear() - 1;
    const saved = async (button) => {
      const [download] = await Promise.all([page.waitForEvent("download"), form.getByRole("button", { name: button }).click()]);
      return [download.suggestedFilename(), readFileSync(await download.path())];
    };
    for (const [who, about, name] of [
      ["Investor", /your own orders, shares and record/, /^lantern-practice-fund-audit-one-investor-.*\.xlsx$/],
      ["Manager", /every transaction of the fund/, /^lantern-practice-fund-audit-\d.*\.xlsx$/],
    ]) {
      await bar.getByRole("button", { name: who }).click();
      await page.getByRole("button", { name: "File for an auditor" }).click();
      assert.equal(await page.locator(".documents", { hasText: "Saved as" }).count(), 0); // what the other one saved
      assert.match(await wordsIn(form), about);
      // The fund is younger than a fiscal year, and the page says so instead of saving an empty file.
      await form.getByLabel(`Fiscal year ${lastYear}`).check();
      assert.match(await wordsIn(form), new RegExp(`no figures for ${lastYear}`));
      assert.ok(await form.getByRole("button", { name: "Save the file (Excel)" }).isDisabled());
      await form.getByLabel("Custom period").check();
      const [called, workbook] = await saved("Save the file (Excel)");
      assert.match(called, name);
      assert.equal(workbook.subarray(0, 2).toString(), "PK"); // an Excel file is a zip of its sheets
      assert.equal(await form.getByRole("button", { name: "a copy for a computer" }).count(), who === "Manager" ? 1 : 0);
    }
    const file = readAuditFile((await saved("a copy for a computer"))[1].toString("utf8"));
    assert.ok(checksOf(file).every(([good]) => good));
  });

  await t.test("a reload stays on the same screen", async () => {
    await page.reload();
    await bar.waitFor();
    assert.match(await wordsIn(bar.locator("[aria-pressed=true]")), /^Manager/);
  });

  assert.deepEqual(errors, []);
});
