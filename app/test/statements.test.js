import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { auditFile, checksOf, comparedWith, readAuditFile } from "../lib/audit.js";
import { sealOf } from "../lib/history.js";
import { unhex } from "../lib/network.js";
import { FUND, movedOutside, play, readAsked, spanAsked, spansOf, statementOf } from "../lib/statements.js";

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
  ledger.navs.forEach((nav) => { for (const when of ["closed_at", "proposed_at", "approved_at"]) nav[when] = then(nav[when]); });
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
    // The price of a share is rounded to a ten-millionth of a dollar, so a holding is out by that for each share.
    for (const total of [whole.closing.value - sum(parts.map(({ closing }) => closing.value)),
      whole.paidOut - sum(parts.map(({ paidOut }) => paidOut))]) {
      assert.ok(total >= -1_000n && total <= 1_000n, `${span.id}: ${total}`);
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
    (ledger) => { ledger.notes[0].due += 10_000_000n; },
    (ledger) => { ledger.notes.push({ ...ledger.notes[0], number: 99 }); },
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

test("a link names a statement that exists, or none", () => {
  const ledger = real();
  const [first, now] = [Number(ledger.steps[0].at), Number(ledger.steps.at(-1).at) + 60];
  const { investor } = ledger.notes[0];
  const found = (asked) => {
    const wanted = readAsked(asked);
    return wanted && spanAsked(ledger, wanted, now)?.chosen.id;
  };
  assert.equal(found(FUND), "2026-12");
  assert.equal(found(`${investor}/2026`), "2026");
  assert.equal(found(`${investor}/period-8`), "period-8");
  assert.equal(found(`${investor}/2026-12@${now - 1}`), "2026-12");
  // A time before the period began once put its end before its beginning, and showed a false gain.
  for (const asked of [`${investor}/period-8@${first + 60}`, `${investor}/2026-12@5`, `${investor}/2027-08@1819000000`,
    `${investor}/2026-12@99999999999`, `${investor}/2025-03`, `${investor}/period-9`, `${investor}/`,
    `${investor.slice(0, -1)}/2026`, `${"G".repeat(3000)}`, "<img src=x>", ""]) {
    assert.ok(!found(asked), asked.slice(0, 80));
  }
});

test("dollars that wait for a price are named, as they were at the end of the statement", () => {
  const ledger = real();
  const accounts = play(ledger);
  const { investor, order } = ledger.notes.find((note) => note.order.kind === 0 && note.order.period > 1);
  const until = (to) => statementOf(accounts.get(investor), { from: 0, to }).waiting;
  assert.equal(until(Number(order.placed_at)), 0n);
  assert.equal(until(Number(order.placed_at) + 1), order.amount);
  assert.equal(until(Number(ledger.navs[order.period - 1].approved_at) + 1), 0n);
});

test("shares that came without the fund are noticed", () => {
  const ledger = real();
  const accounts = play(ledger);
  const { investor } = ledger.notes[0];
  ledger.balances[investor] += 50_000_000n;
  assert.equal(movedOutside(ledger, investor, accounts.get(investor)), 50_000_000n);
});

test("next to the ledger, a changed file shows, also when the fund has gone on since", () => {
  const holds = (file) => comparedWith(file, real()).map(([good]) => good);
  assert.deepEqual(holds(real()), [true, true, true, true, true]);
  /** The file as it was one step earlier, before the last order was collected. */
  const earlier = () => {
    const file = real();
    file.steps.pop();
    file.book.steps = file.steps.length;
    file.book.seal = unhex(sealOf(file.steps));
    const last = file.notes.at(-1);
    last.order.status = 0;
    last.to_collect = last.due;
    last.order.collected = 0n;
    return file;
  };
  assert.deepEqual(holds(earlier()), [true, true, true, true, true, undefined]);
  const changes = [
    [1, (file) => { file.name = "Another fund"; }],
    [1, (file) => { file.terms.fee_payee = file.terms.payees[0]; }],
    [2, (file) => { file.navs[2].nav += 1n; }],
    [3, (file) => { file.payments[3].amount *= 1000n; }],
    [3, (file) => { file.payments[3].memo = "gift"; }],
    [4, (file) => { file.notes[0].order.amount += 1n; }],
    [4, (file) => { file.notes[0].due += 1n; }],
  ];
  for (const [line, change] of changes) {
    const file = earlier();
    change(file);
    assert.equal(holds(file)[line], false, String(change));
  }
});

test("words that look like numbers stay words in the file", () => {
  const { steps, fund, name, code, ...ledger } = real();
  const memo = ["007n", "-0n", "0xab", "'quoted'"];
  memo.forEach((words, i) => { ledger.payments[i].memo = words; });
  const again = readAuditFile(auditFile({ fund, name, code }, { ...ledger, steps: steps.map(({ raw, shown }) => ({ raw, ...shown })) }, 0));
  assert.deepEqual(again.payments.slice(0, 4).map((payment) => payment.memo), memo);
  assert.ok(checksOf(again).every(([good]) => good));
});
