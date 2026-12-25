import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { checksOf, readAuditFile } from "../lib/audit.js";
import { FUND, movedOutside, play, spansOf, statementOf } from "../lib/statements.js";

// The auditor's file of a real fund on the test network: three investors, eight periods, a full gate.
const text = readFileSync(new URL("files/eight-periods.json", import.meta.url), "utf8");
const real = () => readAuditFile(text);
const sum = (numbers) => numbers.reduce((total, n) => total + n, 0n);
const DAY = 86_400;

/** The same fund, as if its afternoon had taken from 10 November 2024 to early 2026. */
function overYears() {
  const ledger = real();
  const [first, last] = [ledger.steps[0], ledger.steps.at(-1)].map(({ at }) => Number(at));
  const start = Date.UTC(2024, 10, 10) / 1000;
  const then = (at) => BigInt(start + Math.floor(((Number(at) - first) * 450 * DAY) / (last - first)));
  ledger.steps.forEach((step) => { step.at = then(step.at); });
  ledger.navs.forEach((nav) => { nav.approved_at = then(nav.approved_at); });
  return { ledger, now: start + 455 * DAY };
}

test("a real fund, played again, ends where the contract does", () => {
  const ledger = real();
  const accounts = play(ledger);
  assert.equal(accounts.get(FUND).points.at(-1).value, ledger.book.net_assets);
  assert.equal(accounts.size, 4);
  for (const [who, account] of accounts) {
    if (who !== FUND) assert.equal(movedOutside(ledger, who, account), 0n);
  }
});

test("months and years follow the calendar, and the running ones say so", () => {
  const { ledger, now } = overYears();
  const { months, years, periods } = spansOf(ledger, now);
  assert.deepEqual(years.map(({ id }) => id), ["2026", "2025", "2024"]);
  assert.equal(months.length, 16);
  assert.equal(months.at(-1).name, "November 2024");
  assert.deepEqual([...months, ...years].filter(({ unfinished }) => unfinished).map(({ id }) => id), ["2026-02", "2026"]);
  assert.equal(years[1].months.length, 12);
  assert.equal(periods.length, 8);
});

test("the months of a year add up to the year, and each begins where the last one ended", () => {
  const { ledger, now } = overYears();
  const accounts = play(ledger);
  const { months, years } = spansOf(ledger, now);
  for (const account of accounts.values()) {
    for (const year of years) {
      const whole = statementOf(account, year);
      const parts = year.months.map((month) => statementOf(account, month));
      for (const field of ["paidIn", "paidOut", "gain", "fees", "expenses"]) {
        assert.equal(sum(parts.map((part) => part[field])), whole[field], `${year.id} ${field}`);
      }
      assert.equal(whole.opening.value + whole.paidIn - whole.paidOut + whole.gain, whole.closing.value);
    }
    const inOrder = months.toReversed().map((month) => statementOf(account, month));
    inOrder.slice(1).forEach((month, i) => assert.deepEqual(month.opening, inOrder[i].closing));
  }
  assert.ok(years.filter((year) => statementOf(accounts.get(FUND), year).lines.length > 0).length > 1);
});

test("the investors' statements add up to the fund's", () => {
  const { ledger, now } = overYears();
  const accounts = play(ledger);
  const investors = [...accounts].filter(([who]) => who !== FUND).map(([, account]) => account);
  for (const span of Object.values(spansOf(ledger, now)).flat()) {
    const whole = statementOf(accounts.get(FUND), span);
    const parts = investors.map((account) => statementOf(account, span));
    assert.equal(sum(parts.map(({ paidIn }) => paidIn)), whole.paidIn);
    // Each holding is rounded down to a ten-millionth of a dollar.
    for (const total of [whole.closing.value - sum(parts.map(({ closing }) => closing.value)),
      whole.paidOut - sum(parts.map(({ paidOut }) => paidOut))]) {
      assert.ok(total >= -100n && total <= 100n, `${span.id}: ${total}`);
    }
  }
});

test("a changed order, price or payment gives no statement", () => {
  const changes = [
    (ledger) => { ledger.notes[0].order.amount += 10_000_000n; },
    (ledger) => { ledger.navs[3].nav += 10_000_000n; },
    (ledger) => { ledger.navs[5].share_price += 1n; },
    (ledger) => { ledger.navs[5].shares -= 100_000n; },
    (ledger) => { ledger.navs[6].lines[0].price += 10n ** 14n; },
    (ledger) => { ledger.steps.splice(20, 30); },
  ];
  for (const change of changes) {
    const ledger = real();
    change(ledger);
    assert.throws(() => play(ledger));
  }
});

test("the auditor's file stands on its own, and shows when it was changed", () => {
  const holds = (file) => checksOf(file).map(([good]) => good);
  assert.deepEqual(holds(real()), [true, true, true, true]);
  assert.deepEqual(holds(readAuditFile(text.replace('"what": "fund_opened"', '"what": "nav_approved"'))), [false, true, true, true]);
  const shorter = real();
  shorter.steps.pop();
  assert.equal(holds(shorter)[1], false);
  assert.throws(() => readAuditFile("{}"), /not an auditor's file/);
});
