// Sensitivity grid tests: Offer A (concept G01 to G05), the line-priced sample,
// the G27 boundary, and one example per verdict label the grid can return.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runGrid } from '../src/engine/grid.js';

const OFFER_A = { received: 3000, payments: [{ count: 78, amount: 72 }], frequency: 'biweekly' };
const LOSS_PLAN = [{ name: 'Loan Protection Plan', perPayment: 4 }];
const TOL_PP = 1e-4;

// Seeded generator (mulberry32), the same one used in engine.test.js.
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

test('Offer A grid: min 47.4444%, max 52.5137%, above 35% under every assumption', () => {
  const g = runGrid(OFFER_A, { fundingStart: '2026-12-15', toggles: LOSS_PLAN });
  assert.equal(g.verdict, 'above_all');
  assert.ok(Math.abs(g.min * 100 - 47.4444) < TOL_PP, `min ${g.min * 100}`);
  assert.ok(Math.abs(g.max * 100 - 52.5137) < TOL_PP, `max ${g.max * 100}`);
  assert.equal(g.count, 2 * (1 + 2 * 365), 'each scenario with and without the plan: one equal, then 365 dates for each dated convention');
});

test('Offer A grid: lowest scenario is equal periods without the plan (G02)', () => {
  const g = runGrid(OFFER_A, { fundingStart: '2026-12-15', toggles: LOSS_PLAN });
  assert.equal(g.minScenario.convention, 'equal');
  assert.deepEqual(g.minScenario.toggles, []);
});

test('Offer A grid: highest scenario is actual/actual on 2027-12-14 with the plan (G05)', () => {
  const g = runGrid(OFFER_A, { fundingStart: '2026-12-15', toggles: LOSS_PLAN });
  assert.equal(g.maxScenario.convention, 'actual');
  assert.equal(g.maxScenario.funded, '2027-12-14');
  assert.deepEqual(g.maxScenario.toggles, ['Loan Protection Plan']);
});

test('line-priced case (36 monthly x 135.70): verdict depends, naming convention and funding date', () => {
  const offer = { received: 3000, payments: [{ count: 36, amount: 135.7 }], frequency: 'monthly' };
  const g = runGrid(offer, { fundingStart: '2026-12-15' });
  assert.equal(g.verdict, 'depends');
  assert.ok(g.dependsOn.includes('time convention'));
  assert.ok(g.dependsOn.includes('funding date'));
  assert.ok(g.min < 0.35 && g.max > 0.35, 'the range straddles 35%');
});

test('below_all: the equal-periods scenario alone is below 35% (G06 style offer)', () => {
  const offer = { received: 3000, payments: [{ count: 36, amount: 135 }], frequency: 'monthly' };
  const g = runGrid(offer, { conventions: ['equal'] });
  assert.equal(g.verdict, 'below_all');
  assert.equal(g.count, 1);
});

test('above_all: a single above scenario gives above_all', () => {
  const offer = { received: 2901, payments: [{ count: 36, amount: 135 }], frequency: 'monthly' };
  const g = runGrid(offer, { conventions: ['equal'] });
  assert.equal(g.verdict, 'above_all');
});

test('at_limit: the unrounded G27 payment gives at the limit, not above it', () => {
  const offer = { received: 3000, payments: [{ count: 36, amount: 135.7081239653066 }], frequency: 'monthly' };
  const g = runGrid(offer, { conventions: ['equal'] });
  assert.equal(g.verdict, 'at_limit');
  assert.ok(Math.abs(g.min * 100 - 35) < 1e-9);
});

test('insufficient: more than four toggles names the charges', () => {
  const toggles = ['A', 'B', 'C', 'D', 'E'].map((name) => ({ name, perPayment: 1 }));
  const g = runGrid(OFFER_A, { fundingStart: '2026-12-15', toggles });
  assert.equal(g.verdict, 'insufficient');
  assert.deepEqual(g.charges, ['A', 'B', 'C', 'D', 'E']);
  assert.equal(g.count, 0);
});

test('above_all holds only when every scenario is above: the grid minimum is above 35% (P8)', () => {
  const rng = mulberry32(8);
  for (let c = 0; c < 40; c++) {
    const n = intBetween(rng, 6, 60);
    const offer = { received: between(rng, 500, 10000), payments: [{ count: n, amount: between(rng, 20, 400) }], frequency: 'monthly' };
    const g = runGrid(offer, { fundingStart: '2026-12-15', days: 30, toggles: [{ name: 'Plan', perPayment: between(rng, 0, 5) }] });
    if (g.verdict === 'insufficient' || g.verdict === 'multiple') continue;
    assert.equal(g.verdict === 'above_all', g.min > 0.35 + 1e-11, `case ${c}: verdict ${g.verdict}, min ${g.min}`);
  }
});

test('grid consistency: min is the lowest scenario and max the highest', () => {
  const g = runGrid(OFFER_A, { fundingStart: '2026-12-15', toggles: LOSS_PLAN });
  assert.ok(g.min > 0.35);
  assert.equal(g.min, g.minScenario.apr);
  assert.equal(g.max, g.maxScenario.apr);
});
