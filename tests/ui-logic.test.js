import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findNumbers } from '../src/reader/find.js';
import { extractFields } from '../src/ui/extract.js';
import { compute } from '../src/ui/compute.js';
import { maskPersonal } from '../src/ui/mask.js';
import { buildReport } from '../src/ui/report.js';

const lab = (text, roles) => findNumbers(text).map((s, i) => ({ ...s, role: roles[i], confidence: 0.99, accepted: true, source: 'model' }));

test('Offer A from the concept, end to end', () => {
  const t = '$3,000 today. 78 biweekly payments of $72. Loan Protection Plan, $4 per payment.';
  const f = extractFields(t, lab(t, ['advance', 'count', 'payment', 'addon']));
  assert.equal(f.frequency, 'biweekly');
  assert.equal(f.charges[0].timing, 'per_payment');
  assert.equal(f.charges[0].name, 'Loan Protection Plan');
  const r = compute({ advance: 3000, payment: 72, count: 78, frequency: 'biweekly', product: f.product, charges: f.charges, fundingStart: '2026-12-15', assumeNew: true });
  assert.equal(r.fmt(r.point.out.aprs[0]), '47.58%');
  assert.equal(r.fmt(r.point.in.aprs[0]), '52.42%');
  assert.equal(r.grid.verdict, 'above_all');
  assert.equal(r.repaid.without, 5616);
  assert.equal(r.repaid.with, 5928);
  assert.equal(r.allInCost.with, 2928);
});
test('Offer B: the fee is up front and named from the words after it', () => {
  const t = '$3,000. 36 monthly payments of $135. $99 set-up fee deducted.';
  const f = extractFields(t, lab(t, ['advance', 'count', 'payment', 'fee']));
  assert.equal(f.charges[0].timing, 'upfront');
  assert.equal(f.charges[0].name, 'Set-up fee');
  const r = compute({ advance: 3000, payment: 135, count: 36, frequency: 'monthly', product: 'instalment', charges: f.charges, fundingStart: '2026-12-15', assumeNew: true });
  assert.equal(r.cashInHand, 2901);
  assert.equal(r.allInCost.without, 1959);
  assert.ok(r.grid.min > 0.3715 && r.grid.max < 0.374);
});
test('count is derived from a term only when the units line up', () => {
  const t = 'Borrow $8,000. Pay $262.17 per month for 60 months.';
  const f = extractFields(t, lab(t, ['advance', 'payment', 'term']));
  assert.equal(f.count.value, 60);
  assert.match(f.count.derivedFrom, /60 months/);
});
test('single repayment after N days becomes the payday shape', () => {
  const t = 'We lend you $500 today. Repay $570 on your next payday in 14 days.';
  const f = extractFields(t, lab(t, ['advance', 'payment', 'term']));
  assert.equal(f.frequency, 'single');
  assert.equal(f.product, 'payday');
  const r = compute({ advance: 500, payment: 570, count: 1, frequency: 'single', termDays: 14, product: 'payday', charges: [], fundingStart: '2027-01-04', assumeNew: true });
  assert.equal(r.fmt(r.point.out.aprs[0]), '395.20%');
  assert.ok(Math.abs(r.payday.per100 - 14) < 1e-9);
  assert.equal(r.legal.test, 'insufficient');
});
test('missing fields are listed instead of guessed', () => {
  const r = compute({ advance: 1000, payment: null, count: 12, frequency: null });
  assert.equal(r.ready, false);
  assert.deepEqual(r.missing, ['Payment amount', 'How often payments are made']);
});
test('masking hides names, emails, phones and account numbers', () => {
  const m = maskPersonal('Hi Sam Patel, account number 88213377, email sam@example.com, call 416-555-0142. Borrow $3,000.');
  assert.doesNotMatch(m, /Sam|88213377|example|0142/);
  assert.match(m, /\$3,000/);
});
test('the report ties fields to their source text and masks by default', () => {
  const t = 'Hi Sam, borrow $3,000 today. 36 monthly payments of $135.';
  const spans = lab(t, ['advance', 'count', 'payment']);
  const fields = extractFields(t, spans);
  const input = { advance: 3000, payment: 135, count: 36, frequency: 'monthly', product: 'instalment', charges: [], fundingStart: '2026-12-15', assumeNew: true };
  const html = buildReport([{ id: 'A', text: t, fields, input, result: compute(input) }], { date: new Date('2026-12-04T12:00:00') });
  assert.match(html, /\[name\]/);
  assert.doesNotMatch(html, /Sam/);
  assert.match(html, /"\$3,000" at character/);
  assert.match(html, /section-347\.html/);
});
