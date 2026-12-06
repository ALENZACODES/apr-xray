// "Not part of the payments", a monthly fee, and a later "the fee" must not drop a charge
// or treat a repeating fee as a single one. The same readings have to hold with the model
// and with the rules-only fallback.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { findNumbers, findFrequency } from '../src/reader/find.js';
import { hybridLabel } from '../src/reader/hybrid.js';
import { embed } from '../tools/embed_node.mjs';
import { extractFields, inclusionOf, settlementOf } from '../src/ui/extract.js';
import { compute } from '../src/ui/compute.js';
import { confirmationBlockers, markAllReviewed, tryConfirm, confirmationStatus, feeConflictSig, FEE_CONFLICT_STATUS } from '../src/ui/confirm.js';
import { buildReport } from '../src/ui/report.js';
import { comparisonHtml } from '../src/ui/compare.js';

const at = (text, t) => findNumbers(text).find((s) => s.text === t);
const heads = JSON.parse(readFileSync(new URL('../models/heads.json', import.meta.url), 'utf8'));

async function offerFrom(text, withModel, { settlement, timing } = {}) {
  const labelled = await hybridLabel(text, findNumbers(text), withModel ? embed : null, withModel ? heads : null);
  const fields = extractFields(text, labelled);
  const input = {
    advance: fields.advance?.value ?? null, payment: fields.payment?.value ?? null, count: fields.count?.value ?? null, frequency: fields.frequency,
    termDays: fields.termDays?.value ?? null, product: fields.product, fundingStart: '2026-12-15', assumeNew: true, conditions: {},
    charges: fields.charges.map((c) => ({ ...c, settlement: settlement ?? c.settlement, timing: timing ?? c.timing })),
    unsupported: fields.unsupported, shapeOk: null,
  };
  return { id: 'A', text, labelled, fields, input, reviewed: {} };
}

const A = 'Borrow $1,000. Make 12 monthly payments of $100. A $200 administration fee is not part of the payments.';
const B = 'Borrow $1,000. Make 12 monthly payments of $100. A monthly administration fee of $5 is paid separately.';
const B2 = 'Borrow $1,000. Make 12 monthly payments of $100. A $5 administration fee per month is paid separately.';
const C = 'Borrow $1,000. Make 12 monthly payments of $100. A $200 administration fee is included in the payments. The fee must be paid separately at signing.';
const OTHER = {
  id: 'B', input: { confirmed: true, charges: [] }, reviewed: {},
  result: { ready: true, scenarios: { without: { cash: 3000, repaid: 4860, cost: 1959 }, with: null }, point: { out: { aprs: [0.3456] }, in: null }, gridText: 'Below 35% in every scenario tested', fmt: (v) => `${(v * 100).toFixed(2)}%` },
};

test('negated "part of", "built into" and "already inside" exclude the fee and do not settle how it is paid', () => {
  for (const tail of [
    'A $200 administration fee is not part of the payments.',
    'A $200 administration fee is not built into the payments.',
    'A $200 administration fee is not already inside the payments.',
  ]) {
    const t = `Borrow $1,000. Make 12 monthly payments of $100. ${tail}`;
    assert.equal(inclusionOf(t, at(t, '$200')), 'excluded', tail);
    assert.equal(settlementOf(t, at(t, '$200')), 'unknown', tail);
  }
  const inside = 'Borrow $1,000. Make 12 monthly payments of $100. A $200 administration fee is part of the payments.';
  assert.equal(inclusionOf(inside, at(inside, '$200')), 'included');
  assert.equal(settlementOf(inside, at(inside, '$200')), 'included_in_payments');
  const built = 'Borrow $1,000. Make 12 monthly payments of $100. A $200 administration fee is built into the payments.';
  assert.equal(inclusionOf(built, at(built, '$200')), 'included');
});

test('a fee\'s own "monthly" is not the repayment schedule', () => {
  assert.equal(findFrequency('A monthly administration fee of $5 is paid separately. Make 26 biweekly payments of $50.'), 'biweekly');
  assert.equal(findFrequency('Pay $45 a week'), 'weekly');
  assert.equal(findFrequency('36 monthly payments'), 'monthly');
});

test('A: "not part of the payments" asks how the fee is paid, and paid on top costs $400', { timeout: 180000 }, async () => {
  for (const withModel of [false, true]) {
    const o = await offerFrom(A, withModel);
    assert.equal(o.fields.charges.length, 1, `model ${withModel}`);
    assert.equal(o.fields.charges[0].amount, 200);
    assert.equal(o.fields.charges[0].textSays, 'excluded');
    assert.equal(o.fields.charges[0].settlement, 'unknown');
    assert.notEqual(o.fields.charges[0].settlement, 'included_in_payments');
    markAllReviewed(o);
    assert.equal(tryConfirm(o).confirmed, false);
    assert.ok(confirmationBlockers(o).some((b) => /Say how the/i.test(b)));
    assert.notEqual(confirmationStatus(o), 'confirmed');
    const included = await offerFrom(A, withModel, { settlement: 'included_in_payments' });
    markAllReviewed(included);
    assert.equal(tryConfirm(included).confirmed, false);
    assert.ok(confirmationBlockers(included).some((b) => /not included/i.test(b)));
    const paid = await offerFrom(A, withModel, { settlement: 'paid_separately' });
    markAllReviewed(paid);
    const res = tryConfirm(paid);
    assert.equal(res.confirmed, true);
    assert.equal(confirmationStatus(paid), 'confirmed');
    paid.result = compute(paid.input);
    assert.equal(paid.result.scenarios.without.cost, 400);
    assert.equal(paid.result.scenarios.without.repaid, 1200);
    const report = buildReport([paid], { mask: true, includeText: false });
    assert.match(report, /Confirmation status: Confirmed by you\./);
    assert.match(report, /\$400/);
  }
});

test('B: a monthly fee paid separately recurs with monthly payments and costs $260', { timeout: 180000 }, async () => {
  for (const text of [B, B2]) {
    for (const withModel of [false, true]) {
      const o = await offerFrom(text, withModel);
      assert.equal(o.fields.frequency, 'monthly', text);
      assert.equal(o.fields.charges.length, 1, `${text} model ${withModel}`);
      assert.equal(o.fields.charges[0].amount, 5);
      assert.equal(o.fields.charges[0].timing, 'per_payment');
      assert.equal(o.fields.charges[0].settlement, 'paid_separately');
      const result = compute(o.input);
      assert.equal(result.ready, true);
      assert.equal(result.scenarios.without.cash, 1000);
      assert.equal(result.scenarios.without.repaid, 1260);
      assert.equal(result.scenarios.without.cost, 260);
      markAllReviewed(o);
      assert.equal(tryConfirm(o).confirmed, true);
      assert.equal(confirmationStatus(o), 'confirmed');
    }
  }
});

test('B: a monthly fee beside biweekly payments is a question, not one charge and not one per payment', { timeout: 180000 }, async () => {
  const leading = 'A monthly administration fee of $5 is paid separately. Borrow $1,000. Make 26 biweekly payments of $50.';
  const following = 'Borrow $1,000. Make 26 biweekly payments of $50. A monthly administration fee of $5 is paid separately.';
  for (const text of [leading, following]) {
    for (const withModel of [false, true]) {
      const o = await offerFrom(text, withModel);
      assert.equal(o.fields.frequency, 'biweekly', `${text} model ${withModel}`);
      assert.equal(o.fields.charges.length, 1);
      assert.equal(o.fields.charges[0].timing, 'unresolved');
      assert.equal(o.fields.charges[0].amount, 5);
      assert.equal(compute(o.input).ready, false);
      markAllReviewed(o);
      assert.equal(tryConfirm(o).confirmed, false);
      assert.ok(confirmationBlockers(o).some((b) => /when the/i.test(b)));
    }
  }
});

test('C: "the fee" keeps a later contradiction with the one named fee', { timeout: 180000 }, async () => {
  for (const withModel of [false, true]) {
    const o = await offerFrom(C, withModel);
    assert.equal(o.fields.charges.length, 1, `model ${withModel}`);
    assert.equal(o.fields.charges[0].amount, 200);
    assert.equal(o.fields.charges[0].textSays, 'conflict');
    assert.equal(o.fields.charges[0].settlement, 'unknown');
    const relations = (o.fields.charges[0].assertions || []).map((a) => a.relation);
    assert.ok(relations.includes('included'), relations.join(','));
    assert.ok(relations.includes('paid_separately'), relations.join(','));
    markAllReviewed(o);
    assert.equal(tryConfirm(o).confirmed, false);
    assert.notEqual(confirmationStatus(o), 'confirmed');
    o.input.charges[0].settlement = 'paid_separately';
    markAllReviewed(o);
    assert.equal(tryConfirm(o).confirmed, false);
    assert.ok(confirmationBlockers(o).some((b) => /fee wording still conflicts/i.test(b)));
    o.input.feeConflictAck = feeConflictSig(o.input.charges);
    const res = tryConfirm(o);
    assert.equal(res.confirmed, true);
    assert.equal(res.feeConflict, true);
    assert.equal(confirmationStatus(o), 'fee-conflict');
    o.result = compute(o.input);
    assert.equal(o.result.scenarios.without.cost, 400);
    assert.equal(o.result.scenarios.without.repaid, 1200);
    const report = buildReport([o], { mask: true, includeText: false });
    assert.match(report, new RegExp(FEE_CONFLICT_STATUS.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    assert.match(report, /included in the payments/i);
    assert.match(report, /paid separately/i);
    assert.doesNotMatch(report, /Confirmation status: Confirmed by you/);
    const html = comparisonHtml(o, OTHER);
    assert.match(html, new RegExp(FEE_CONFLICT_STATUS.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    assert.match(html, /\$400/);
  }
  const many = 'Borrow $1,000. Make 12 monthly payments of $100. A $200 administration fee is paid at signing, and a $50 service fee is paid at signing. The fee is included in the payments.';
  assert.notEqual(inclusionOf(many, at(many, '$200')), 'conflict');
  assert.equal(settlementOf(many, at(many, '$200')), 'paid_separately');
});
