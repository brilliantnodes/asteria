// Goes from screen to screen, the way the page itself points: each person of a practice fund finds
// their own work there and nobody else's. Takes about two minutes.
import assert from "node:assert/strict";
import { test } from "node:test";
import { MINUTE, open, visitor, wordsIn } from "./visitor.js";

const PLACES = {
  Investor: ["screening", "dealing", "safety"],
  "Screening agent": ["screening"],
  "Compliance officer": ["screening", "investors", "safety"],
  Administrator: ["valuation"],
  Reviewer: ["valuation", "payments"],
  Manager: ["payments"],
  Everybody: ["screening", "investors", "dealing", "valuation", "payments", "safety"],
};

test("each person has a screen of their own", { timeout: 8 * MINUTE }, async (t) => {
  const { page, errors } = await open();
  const { settled, next } = visitor(page);
  const bar = page.locator(".screens");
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
      // The whole fund's statements and the auditor's file are not on the investor's screen.
      const whole = await page.getByRole("button", { name: /^(Monthly and annual statements|File for an auditor)$/ }).count();
      assert.equal(whole, who === "Investor" ? 0 : 2, who);
    }
    await bar.getByRole("button", { name: "Investor" }).click();
  });

  await t.test("the page leads from person to person, up to the first payment", async () => {
    await act("Investor", "Ask to be screened");
    await act("Screening agent", "Let the agent check");
    await page.locator(".lists-used", { hasText: "same copy" }).waitFor({ timeout: MINUTE });
    assert.match(await wordsIn(page.locator(".lists-used")), /US Treasury.*UN Security Council/);
    await act("Investor", "Prove the name is on no sanctions list");
    assert.equal(await page.locator(".private").count(), 0); // the agent's file is for the officer
    await act("Compliance officer", "Approve this wallet");
    await page.locator("#investors", { hasText: /Ada Example.*Approved.*2027/ }).waitFor({ timeout: MINUTE });
    await act("Investor", "Subscribe");
    await act("Administrator", /^Close period/);
    await page.locator("#propose-nav-seat").waitFor();
    await act("Administrator", "Propose this NAV");
    await act("Reviewer", "Approve and deal");
    await act("Investor", /^Collect/);
    await page.getByRole("button", { name: "Monthly or annual statement" }).click();
    const paper = page.locator(".paper");
    await paper.locator(".proof").waitFor();
    assert.match(await wordsIn(paper), /Money put in 500\.00/);
    assert.equal(await paper.getByLabel("Whose").count(), 0); // an investor sees no other statement than their own
    await paper.getByRole("button", { name: "Close" }).click();
    await act("Manager", "Propose");
    await act("Reviewer", "Countersign and pay");
    assert.match(await wordsIn(page.locator("#payments")), /Paid, got/);
    assert.match(await next(), /The investor hands some shares in/);
  });

  await t.test("a reload stays on the same screen", async () => {
    await page.reload();
    await bar.waitFor();
    assert.match(await wordsIn(bar.locator("[aria-pressed=true]")), /^Reviewer/);
  });

  assert.deepEqual(errors, []);
});
