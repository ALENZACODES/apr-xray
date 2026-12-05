// Round 8: negated inclusion wording, one clause per charge, provenance of included charges, contradictions,
// the scoped 35% conclusion when the stated total conflicts, and the report wording.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findNumbers } from '../src/reader/find.js';
import { hybridLabel, SEMANTIC_TYPES } from '../src/reader/hybrid.js';
import { extractFields, inclusionOf, settlementOf, chargeWindow } from '../src/ui/extract.js';
import { compute } from '../src/ui/compute.js';
import { confirmationBlockers, markAllReviewed, tryConfirm, confirmationStatus, scopedVerdict, totalsSig } from '../src/ui/confirm.js';
import { checkStatedTotals } from '../src/ui/extract.js';
import { buildReport } from '../src/ui/report.js';

const pick = (out, t) => out.find((s) => s.text === t);
const at = (text, t) => findNumbers(text).find((s) => s.text === t);

async function offerFrom(text, { settlement } = {}) {
  const labelled = await hybridLabel(text, findNumbers(text), null, null);
  const f = extractFields(text, labelled);
  const input = {
    advance: f.advance?.value ?? null, payment: f.payment?.value ?? null, count: f.count?.value ?? null, frequency: f.frequency,
    termDays: f.termDays?.value ?? null, product: f.product, fundingStart: '2026-12-15', assumeNew: true, conditions: {},
    charges: f.charges.map((c) => ({ ...c, settlement: settlement ?? c.settlement })), unsupported: f.unsupported, shapeOk: null,
  };
  return { id: 'A', text, labelled, fields: f, input, reviewed: {} };
}
function confirmAndReport(o) {
  markAllReviewed(o);
  const res = tryConfirm(o);
  o.result = compute(o.input);
  return { res, report: buildReport([o], { mask: true, includeText: false }) };
}

const NEGATED = 'Borrow $1,000. Make 12 monthly payments of $100. Total of payments: $1,200, which does not include a $200 administration fee.';
const INCLUDED = 'Borrow $1,000. Make 12 monthly payments of $100. Total of payments: $1,200, which includes a $200 administration fee.';

test('R8 1: "does not include a $200 administration fee" keeps the fee as a charge and asks how it is paid', async () => {
  const o = await offerFrom(NEGATED);
  assert.equal(o.fields.included.length, 0, 'not placed inside the repayment');
  assert.equal(o.fields.charges.length, 1);
  assert.equal(o.fields.charges[0].amount, 200);
  assert.equal(o.fields.charges[0].settlement, 'unknown');
  assert.equal(o.fields.charges[0].textSays, 'excluded');
  assert.notEqual(pick(o.labelled, '$200').source, 'document');
  assert.match(pick(o.labelled, '$200').reason, /says this fee is not included/);
  // No ordinary confirmation while the settlement is open.
  const { res } = confirmAndReport(o);
  assert.equal(res.confirmed, false);
  assert.ok(res.blockers.some((b) => /Say how the administration fee is paid/i.test(b)));
  assert.notEqual(confirmationStatus(o), 'confirmed');
});

test('R8 1: once the negated fee is marked as paid on top, cost is $400 and the report says "Confirmed by you"', async () => {
  const o = await offerFrom(NEGATED, { settlement: 'paid_separately' });
  const { res, report } = confirmAndReport(o);
  assert.equal(res.confirmed, true);
  assert.equal(o.result.scenarios.without.cost, 400);
  assert.match(report, /Confirmation status: Confirmed by you\./);
  assert.ok(!/Already inside the repayment/.test(report));
});

test('R8 1: choosing "already in the payments" against "does not include" wording is blocked', async () => {
  const o = await offerFrom(NEGATED, { settlement: 'included_in_payments' });
  markAllReviewed(o);
  assert.ok(confirmationBlockers(o).some((b) => /says the administration fee is not included/i.test(b)));
  assert.equal(tryConfirm(o).confirmed, false);
});

test('R8 1 pair: "includes" keeps the fee inside the repayment, labelled as an included charge, not a stated total cost', async () => {
  const o = await offerFrom(INCLUDED);
  const fee = pick(o.labelled, '$200');
  assert.equal(fee.semantic, 'included_charge');
  assert.equal(fee.meta.total, undefined);
  assert.ok(SEMANTIC_TYPES.includes('included_charge'));
  assert.equal(o.fields.stated.cost, undefined, 'no stated cost total is invented');
  assert.equal(o.fields.included.length, 1);
  const { res, report } = confirmAndReport(o);
  assert.equal(res.confirmed, true);
  assert.equal(o.result.scenarios.without.cost, 200);
  assert.match(report, /Already inside the repayment \(not added again\)/);
  assert.match(report, /not a stated total cost of borrowing/);
});

test('R8 1: other negations ("not included", "excluding", "exclusive of", "doesn\'t include") read as excluded', () => {
  const cases = [
    ['Total of payments: $1,200. A $200 administration fee is not included in the payments.', '$200'],
    ['Total of payments: $1,200, excluding a $200 fee.', '$200'],
    ['Payments of $100 are exclusive of the $200 setup fee.', '$200'],
    ["The total of $1,200 doesn't include the $200 fee.", '$200'],
  ];
  for (const [t, n] of cases) assert.equal(inclusionOf(t, at(t, n)), 'excluded', t);
  assert.equal(inclusionOf(INCLUDED, at(INCLUDED, '$200')), 'included');
});

test('R8 1: "not included ... paid at signing" is paid separately; deducted and financed stay distinct', () => {
  const t1 = 'Borrow $1,000. Total of payments: $1,200. A $200 administration fee is not included in the payments and is paid at signing.';
  assert.equal(settlementOf(t1, at(t1, '$200')), 'paid_separately');
  const t2 = 'Borrow $1,000. A $200 fee is deducted from your advance. Make 12 monthly payments of $100.';
  assert.equal(settlementOf(t2, at(t2, '$200')), 'deducted_from_advance');
  const t3 = 'Borrow $1,000. A $200 fee is added to your loan balance. Make 12 monthly payments of $100.';
  assert.equal(settlementOf(t3, at(t3, '$200')), 'financed_into_principal');
});

test('R8 1: two fees in one sentence each keep their own treatment', () => {
  const t = 'Borrow $1,000. A $200 application fee is paid separately, and a $5 service fee is included in the payments.';
  assert.equal(settlementOf(t, at(t, '$200')), 'paid_separately');
  assert.equal(settlementOf(t, at(t, '$5')), 'included_in_payments');
  assert.ok(!/service fee/.test(chargeWindow(t, at(t, '$200'))));
  const r = 'Borrow $1,000. A $5 service fee is included in the payments, but the $200 application fee is not included.';
  assert.equal(inclusionOf(r, at(r, '$5')), 'included');
  assert.equal(inclusionOf(r, at(r, '$200')), 'excluded');
});

test('R8 1: contradictory statements about one fee ask the user and block an ordinary confirmation', async () => {
  const t = 'Borrow $1,000. Make 12 monthly payments of $100. Total of payments: $1,200, which includes a $200 administration fee, though the fee is not included in the payments.';
  const o = await offerFrom(t);
  assert.equal(o.fields.included.length, 0);
  assert.equal(o.fields.charges[0].textSays, 'conflict');
  assert.equal(o.fields.charges[0].settlement, 'unknown');
  markAllReviewed(o);
  assert.ok(confirmationBlockers(o).some((b) => /both that the administration fee is included and that it is not/i.test(b)));
  assert.equal(tryConfirm(o).confirmed, false);
});

test('R8 2: the 35% conclusion is scoped to the user\'s figures while the stated total conflicts', () => {
  const offer = {
    id: 'A', text: '', labelled: [], fields: { conflicts: [], stated: { repay: { value: 1300 } }, included: [] },
    input: { advance: 1000, payment: 100, count: 12, frequency: 'monthly', product: 'instalment', charges: [], fundingStart: '2026-12-15', assumeNew: true, conditions: {} },
  };
  const v = scopedVerdict(offer, 'Below 35% in every scenario tested');
  assert.equal(v, "For your selected figures only: below 35% in every scenario tested. The offer's stated total still conflicts.");
  markAllReviewed(offer);
  offer.input.totalsAck = totalsSig(checkStatedTotals(offer.input, offer.fields.stated));
  tryConfirm(offer);
  offer.result = compute(offer.input);
  const report = buildReport([offer], { mask: true, includeText: false });
  assert.match(report, /Grid result: For your selected figures only: /);
  // Matching figures leave the conclusion unscoped.
  offer.input.payment = 1300 / 12;
  assert.equal(scopedVerdict(offer, 'Below 35% in every scenario tested'), 'Below 35% in every scenario tested');
});
