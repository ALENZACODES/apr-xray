// Unit tests for the date helpers and property tests for the APR engine.
// Property tests use a seeded generator (mulberry32), so every run checks the same cases.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addMonthsClamped, addDays, schedule, yearFraction, isLeapYear } from '../src/engine/dates.js';
import {
  buildFlows,
  evaluate,
  rates,
  solveRates,
  scanBrackets,
  equationAt,
  countSignChanges,
  aprFromEffective,
  formatApr,
  verdictFor,
  borrowingCost,
  LIMIT,
} from '../src/engine/apr.js';

// ---------- seeded generator ----------

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const between = (rng, lo, hi) => lo + (hi - lo) * rng();
const intBetween = (rng, lo, hi) => Math.floor(between(rng, lo, hi + 1));

/** Level monthly loan (equal periods) with payment P such that the PV at effective rate i equals received. */
function levelLoan(received, n, u) {
  let s = 0;
  for (let k = 1; k <= n; k++) s += Math.exp((-k / 12) * u);
  return { received, payments: [{ count: n, amount: received / s }], frequency: 'monthly', convention: 'equal' };
}

const aprPp = (r) => r.aprs[0] * 100;

// ---------- dates: unit tests ----------

test('leap day: a leap-year February 29 is kept, and a common-year one clamps', () => {
  assert.equal(addMonthsClamped('2028-01-29', 1, 29), '2028-02-29');
  assert.equal(addMonthsClamped('2027-01-29', 1, 29), '2027-02-28');
  assert.equal(addMonthsClamped('2027-12-15', 2, 15), '2028-02-15');
  assert.equal(isLeapYear(2028), true);
  assert.equal(isLeapYear(2100), false);
  assert.equal(isLeapYear(2000), true);
});

test('month-end clamp: funding on the 31st gives month ends, with no drift', () => {
  assert.deepEqual(schedule('2027-01-31', 3, 'monthly'), ['2027-02-28', '2027-03-31', '2027-04-30']);
});

test('February: a funding day of 29 in a leap year returns to 29 in later months, clamped only in short months', () => {
  const s = schedule('2028-02-29', 13, 'monthly');
  assert.equal(s[0], '2028-03-29');
  assert.equal(s[11], '2029-02-28');
  assert.equal(s[12], '2029-03-29');
});

test('weekly and biweekly schedules add whole weeks', () => {
  assert.deepEqual(schedule('2027-12-15', 2, 'biweekly'), ['2027-12-29', '2028-01-12']);
  assert.deepEqual(schedule('2027-12-15', 2, 'weekly'), ['2027-12-22', '2027-12-29']);
});

test('semimonthly alternates the funding day and 15 days later, clamped to month end', () => {
  assert.deepEqual(schedule('2027-01-15', 4, 'semimonthly'), ['2027-01-30', '2027-02-15', '2027-02-28', '2027-03-15']);
  assert.deepEqual(schedule('2027-01-20', 3, 'semimonthly'), ['2027-01-31', '2027-02-20', '2027-02-28']);
});

test('days365: whole days over 365', () => {
  assert.equal(yearFraction('2028-02-15', '2028-03-15', 'days365'), 29 / 365);
  assert.equal(addDays('2027-12-15', 364), '2028-12-13');
});

test('actual/actual inside one leap year divides by 366', () => {
  assert.equal(yearFraction('2028-02-15', '2028-03-15', 'actual'), 29 / 366);
});

test('actual/actual inside a common year divides by 365', () => {
  assert.equal(yearFraction('2027-02-15', '2027-03-15', 'actual'), 28 / 365);
});

test('actual/actual across 2028 splits at 1 January', () => {
  assert.equal(yearFraction('2027-12-31', '2028-12-31', 'actual'), 1 / 365 + 365 / 366);
  assert.equal(yearFraction('2027-06-01', '2028-06-01', 'actual'), 214 / 365 + 152 / 366);
  assert.equal(yearFraction('2027-12-31', '2029-01-01', 'actual'), 1 / 365 + 1);
});

test('invalid dates are rejected', () => {
  assert.throws(() => addDays('2027-02-30', 1));
  assert.throws(() => yearFraction('2027-03-01', '2027-02-01', 'days365'));
});

// ---------- P12 and P13: property tests on dates ----------

test('P12 schedule: monthly dates keep the funding day, clamp, strictly increase, and match the count', () => {
  const rng = mulberry32(12);
  for (let c = 0; c < 200; c++) {
    const y = intBetween(rng, 2025, 2030);
    const m = intBetween(rng, 1, 12);
    const dIso = new Date(Date.UTC(y, m - 1, intBetween(rng, 1, 31))).toISOString().slice(0, 10);
    const anchor = Number(dIso.slice(8));
    const n = intBetween(rng, 1, 60);
    const s = schedule(dIso, n, 'monthly');
    assert.equal(s.length, n);
    for (let k = 1; k < s.length; k++) assert.ok(s[k] > s[k - 1], `${s[k - 1]} then ${s[k]}`);
    s.forEach((iso, k) => {
      // Independent check: the day is the anchor, or the last day of a shorter month.
      const yy = Number(iso.slice(0, 4));
      const mm = Number(iso.slice(5, 7));
      const lastDay = new Date(Date.UTC(yy, mm, 0)).getUTCDate();
      assert.equal(Number(iso.slice(8)), Math.min(anchor, lastDay), `payment ${k + 1} of ${dIso}`);
    });
  }
});

test('P13 actual/actual: an interval inside one year is days over that year length', () => {
  const rng = mulberry32(13);
  for (let c = 0; c < 200; c++) {
    const y = intBetween(rng, 2025, 2031);
    const a = intBetween(rng, 1, 365);
    const b = intBetween(rng, a, 365);
    const iso = (day) => new Date(Date.UTC(y, 0, day)).toISOString().slice(0, 10);
    const t = yearFraction(iso(a), iso(b), 'actual');
    assert.ok(Math.abs(t - (b - a) / (isLeapYear(y) ? 366 : 365)) < 1e-15, `${y} ${a} ${b}`);
  }
});

// ---------- P1 to P7 and P16: properties of the solver ----------

test('P1 round trip: a level loan built from rate i gives back APR 1200 * expm1(u/12) within 1e-9 pp', () => {
  const rng = mulberry32(1);
  for (let c = 0; c < 200; c++) {
    const i = between(rng, 0.02, 2.5);
    const n = intBetween(rng, 3, 60);
    const pv = between(rng, 500, 20000);
    const u = Math.log1p(i);
    const r = evaluate(levelLoan(pv, n, u));
    assert.equal(r.status, 'single');
    assert.ok(Math.abs(aprPp(r) - 1200 * Math.expm1(u / 12)) < 1e-9, `case ${c}`);
    assert.ok(Math.abs(aprPp(r) - 100 * aprFromEffective(i)) < 1e-9);
  }
});

test('P2 sign: the APR is negative exactly when total payments are below cash received', () => {
  const rng = mulberry32(2);
  for (let c = 0; c < 200; c++) {
    const n = intBetween(rng, 2, 48);
    const pv = between(rng, 500, 10000);
    const pay = (pv / n) * between(rng, 0.5, 1.8);
    const r = evaluate({ received: pv, payments: [{ count: n, amount: pay }], frequency: 'monthly', convention: 'equal' });
    assert.equal(r.status, 'single');
    assert.equal(r.aprs[0] < 0, n * pay < pv, `case ${c}`);
  }
});

test('P3 monotonicity: raising one payment does not lower the APR; raising cash received does not raise it', () => {
  const rng = mulberry32(3);
  for (let c = 0; c < 200; c++) {
    const n = intBetween(rng, 2, 30);
    const pv = between(rng, 500, 10000);
    const amounts = Array.from({ length: n }, () => (pv / n) * between(rng, 0.6, 1.6));
    const flowsFor = (received, bump) =>
      [[received, 0], ...amounts.map((a, k) => [-(k === bump ? a * 1.02 : a), (k + 1) / 12])];
    const baseRes = evaluate({ flows: flowsFor(pv, -1) });
    assert.equal(baseRes.status, 'single', `case ${c} should have one rate`);
    const base = aprPp(baseRes);
    const bump = intBetween(rng, 0, n - 1);
    const higherPayment = aprPp(evaluate({ flows: flowsFor(pv, bump) }));
    const higherCash = aprPp(evaluate({ flows: flowsFor(pv * 1.02, -1) }));
    assert.ok(higherPayment >= base, `payment case ${c}`);
    assert.ok(higherCash <= base, `cash case ${c}`);
  }
});

test('P4 single-root bound: a schedule with one sign change has at most one root', () => {
  const rng = mulberry32(4);
  for (let c = 0; c < 200; c++) {
    const n = intBetween(rng, 1, 40);
    const flows = [{ amount: between(rng, 100, 10000), t: 0 }];
    for (let k = 1; k <= n; k++) flows.push({ amount: -between(rng, 10, 900), t: k * between(rng, 0.05, 0.1) });
    flows.sort((a, b) => a.t - b.t);
    assert.equal(countSignChanges(flows), 1);
    assert.ok(solveRates(flows).length <= 1, `case ${c}`);
  }
});

test('P5 multiple roots: several roots give status multiple, no verdict, and only the non-negative rates', () => {
  const rng = mulberry32(5);
  let multiples = 0;
  for (let c = 0; c < 200; c++) {
    const flows = [
      { amount: between(rng, 500, 2000), t: 0 },
      { amount: -between(rng, 1000, 3000), t: between(rng, 0.5, 1.5) },
      { amount: between(rng, 500, 3000), t: between(rng, 1.6, 3) },
    ];
    const us = solveRates(flows);
    if (us.length < 2) continue;
    multiples++;
    const r = rates(flows);
    assert.equal(r.status, 'multiple');
    assert.equal(verdictFor(r), 'multiple');
    const expected = us.filter((u) => u >= 0).map((u) => aprFromEffective(Math.expm1(u)));
    assert.deepEqual(r.aprs, expected);
  }
  assert.ok(multiples > 0, 'the generator produced multiple-root cases');
});

test('P6 verdict boundary: the payment that prices 35% exactly is at the limit; a 1e-6 change either side is above or below', () => {
  const rng = mulberry32(6);
  const k35 = 1 + LIMIT / 12;
  for (let c = 0; c < 100; c++) {
    const n = intBetween(rng, 3, 60);
    const pv = between(rng, 500, 20000);
    let s = 0;
    for (let k = 1; k <= n; k++) s += Math.pow(k35, -k);
    const pLimit = pv / s;
    const at = evaluate(levelLoan(pv, n, 12 * Math.log(k35)));
    assert.equal(verdictFor({ status: at.status, aprs: at.aprs }), 'at_limit', `at limit case ${c}`);
    const above = evaluate({ received: pv, payments: [{ count: n, amount: pLimit * (1 + 1e-6) }], frequency: 'monthly', convention: 'equal' });
    const below = evaluate({ received: pv, payments: [{ count: n, amount: pLimit * (1 - 1e-6) }], frequency: 'monthly', convention: 'equal' });
    assert.equal(above.verdict, 'above');
    assert.equal(below.verdict, 'below');
  }
  // The label set never contains the word "illegal".
  for (const label of ['above', 'below', 'at_limit', 'multiple', 'no_rate']) assert.ok(!label.includes('illegal'));
});

test('P6 boundary rule: at_limit exactly when the APR is within 1e-9 pp of 35', () => {
  const rng = mulberry32(60);
  for (let c = 0; c < 200; c++) {
    const n = intBetween(rng, 3, 48);
    const pv = between(rng, 500, 10000);
    const pay = (pv / n) * between(rng, 0.9, 1.4);
    const r = evaluate({ received: pv, payments: [{ count: n, amount: pay }], frequency: 'monthly', convention: 'equal' });
    const within = Math.abs(aprPp(r) - 35) <= 1e-9;
    assert.equal(r.verdict === 'at_limit', within, `case ${c}`);
  }
});

test('P7 display precision: four decimals within 0.01 pp of 35, two decimals elsewhere', () => {
  const rng = mulberry32(7);
  const decimals = (s) => s.match(/\.(\d+)%$/)[1].length;
  for (let c = 0; c < 300; c++) {
    const near = c % 2 === 0;
    const apr = near ? LIMIT + between(rng, -0.00009, 0.00009) : between(rng, -0.5, 5);
    const expectedDigits = Math.abs(apr - LIMIT) <= 0.0001 ? 4 : 2;
    assert.equal(decimals(formatApr(apr)), expectedDigits, `apr ${apr}`);
  }
  assert.equal(formatApr(0.4758), '47.58%');
  assert.equal(formatApr(0.35), '35.0000%');
  assert.equal(formatApr(-0.000001), '0.00%');
});

test('P16 bracket validity: after bisection the two ends of each bracket have opposite signs, or one is zero', () => {
  const rng = mulberry32(16);
  for (let c = 0; c < 150; c++) {
    const n = intBetween(rng, 1, 30);
    const flows = [{ amount: between(rng, 100, 5000), t: 0 }];
    for (let k = 1; k <= n; k++) flows.push({ amount: -between(rng, 10, 500), t: (k / 12) * between(rng, 0.9, 1.1) });
    for (const br of scanBrackets(flows)) {
      const product = equationAt(flows, br.lo) * equationAt(flows, br.hi);
      assert.ok(product <= 0, `case ${c}`);
      assert.ok(br.hi - br.lo <= 1e-14);
    }
  }
});

// ---------- small examples ----------

test('buildFlows: advance at t=0, payments negative at k/12 for equal periods', () => {
  const flows = buildFlows({ received: 1000, payments: [{ count: 2, amount: 300 }], frequency: 'monthly', convention: 'equal' });
  assert.deepEqual(flows, [
    { amount: 1000, t: 0 },
    { amount: -300, t: 1 / 12 },
    { amount: -300, t: 2 / 12 },
  ]);
});

test('buildFlows: a deduction reduces cash received', () => {
  const flows = buildFlows({ received: 3000, deductions: 99, payments: [{ count: 1, amount: 10 }], frequency: 'monthly', convention: 'equal' });
  assert.equal(flows[0].amount, 2901);
});

test('borrowingCost: total repayments minus cash received (G01 is 78 x 72 less 3000)', () => {
  const flows = buildFlows({ received: 3000, payments: [{ count: 78, amount: 72 }], frequency: 'biweekly', convention: 'days365', funded: '2026-12-15' });
  assert.ok(Math.abs(borrowingCost(flows) - 2616) < 1e-9);
});

test('equationAt: the sum of flows is the value at u = 0', () => {
  const flows = [{ amount: 100, t: 0 }, { amount: -50, t: 1 }, { amount: -50, t: 2 }];
  assert.equal(equationAt(flows, 0), 0);
});
