// A visitor reads a fund that already has a history: its statements, on the screen and on paper,
// and the auditor's file. Signs nothing. Takes about half a minute.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { checksOf, readAuditFile } from "../lib/audit.js";
import { MINUTE, open, wordsIn } from "./visitor.js";

const { history } = JSON.parse(readFileSync(new URL("../page/example.json", import.meta.url)));

test("a visitor's statements and the auditor's file", { timeout: 5 * MINUTE }, async (t) => {
  const { page, errors } = await open(`#/fund/${history}`);
  const paper = page.locator(".paper");
  const choose = (which, value) => paper.locator("select").nth(which).selectOption(value);

  await t.test("a month and a year, for the fund and for an investor", async () => {
    await page.getByRole("button", { name: "Monthly and annual statements" }).click();
    await paper.locator(".proof").waitFor();
    assert.match(await wordsIn(paper), /The whole fund, all investors together/);
    // This fund ran for less than an hour, so a year's fee came to a tenth of a cent.
    assert.match(await wordsIn(paper), /Management fee, 1% a year under 0\.01/);
    await choose(0, { index: 1 });
    await choose(1, "2026");
    assert.match(await wordsIn(paper), /Statement, year 2026.*Money put in 800\.00.*Month by month.*December.*What happened/);
  });

  await t.test("it fits on paper, without empty pages", async () => {
    const pages = (await page.pdf({ format: "A4" })).toString("latin1").match(/\/Type\s*\/Page\b/g);
    assert.ok(pages.length <= 2, `${pages.length} pages`);
  });

  await t.test("its link works the same figures out again", async () => {
    const link = await paper.getByRole("link", { name: "Open this statement" }).getAttribute("href");
    const again = await open(new URL(link).hash);
    await again.page.locator(".proof").waitFor();
    const figures = async (from) => wordsIn(from.locator(".paper dl").first());
    assert.equal(await figures(again.page), await figures(page));
    assert.deepEqual(again.errors, []);
  });

  await t.test("a changed link shows no figures", async () => {
    const who = new URL(page.url()).hash.split("/")[2];
    const { page: other } = await open(`#/fund/${who}/statement/fund/period-8@1798146300`);
    const refused = other.locator(".paper", { hasText: "This link names no statement of this fund" });
    await refused.waitFor();
    assert.equal(await refused.locator("dl").count(), 0);
    await refused.getByRole("button", { name: "Show the fund's newest statement" }).click();
    await other.locator(".paper .proof").waitFor();
  });

  await t.test("a paper saves itself as a PDF", async () => {
    const saving = page.waitForEvent("download");
    await paper.getByRole("button", { name: "Save as PDF" }).click();
    const download = await saving;
    assert.match(download.suggestedFilename(), /^lantern-eight-period-fund-statement-.*\.pdf$/);
    assert.equal(readFileSync(await download.path()).subarray(0, 5).toString(), "%PDF-");
    await paper.getByRole("button", { name: "Close" }).click();
  });

  await t.test("the factsheet has the NAV, the size of the fund and what a reader has to know", async () => {
    await page.getByRole("button", { name: "Fund Factsheet" }).click();
    await paper.locator(".proof").waitFor();
    assert.match(await wordsIn(paper), /Fund Factsheet, December 2026.*NAV per share.*Assets under management.*Past performance does not guarantee future results/);
    await paper.getByRole("button", { name: "Close" }).click();
  });

  await t.test("the auditor's file holds everything", async () => {
    await page.getByRole("button", { name: "File for an auditor" }).click();
    const form = page.locator(".for-auditor");
    const lastYear = new Date().getUTCFullYear() - 1;
    // The fund is younger than a fiscal year, and the page says so instead of an empty file.
    await form.getByLabel(`Fiscal year ${lastYear}`).check();
    assert.match(await wordsIn(form), new RegExp(`no figures for ${lastYear}`));
    assert.ok(await form.getByRole("button", { name: "Save the file (Excel)" }).isDisabled());
    await form.getByLabel("Custom period").check();
    const saved = async (button) => {
      const saving = page.waitForEvent("download");
      await page.getByRole("button", { name: button }).click();
      const download = await saving;
      return [download.suggestedFilename(), readFileSync(await download.path())];
    };
    const [name, workbook] = await saved("Save the file (Excel)");
    assert.match(name, /^lantern-eight-period-fund-audit-.*\.xlsx$/);
    assert.equal(workbook.subarray(0, 2).toString(), "PK"); // an Excel file is a zip of its sheets

    const file = readAuditFile((await saved("a copy for a computer"))[1].toString("utf8"));
    assert.equal(file.fund, history);
    assert.ok(checksOf(file).every(([good]) => good));
  });
  assert.deepEqual(errors, []);
});
