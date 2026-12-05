import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyCharges, CHARGE_RULES } from '../src/legal/charges.js';
import { legalPath, paydayTest } from '../src/legal/path.js';

const base = { advance: 3000, payment: 135, count: 36, frequency: 'monthly' };
test('an up-front fee lowers the credit advanced and counts in the all-in cost', () => {
  const r = applyCharges({ ...base, charges: [{ kind: 'fee', amount: 99, timing: 'upfront' }] });
  assert.equal(r.aprOffer.received, 2901);
  assert.equal(r.cashInHand, 2901);
  assert.equal(r.allInCost, 4860 - 2901);
});
test('a per-payment fee raises the APR payment', () => {
  const r = applyCharges({ ...base, charges: [{ kind: 'fee', amount: 5, timing: 'per_payment' }] });
  assert.equal(r.aprOffer.payments[0].amount, 140);
  assert.equal(r.totalRepaid, 140 * 36);
});
test("lender's-risk insurance is left out of the APR but kept in the all-in cost", () => {
  const r = applyCharges({ ...base, charges: [{ kind: 'lender_insurance', amount: 4, timing: 'per_payment' }] });
  assert.equal(r.aprOffer.payments[0].amount, 135);
  assert.equal(r.totalRepaid, 139 * 36);
});
test('an add-on is shown both ways until the user says whether it is required', () => {
  const unknown = applyCharges({ ...base, charges: [{ kind: 'addon', amount: 4, timing: 'per_payment', required: null, name: 'Plan' }] });
  assert.deepEqual(unknown.toggles, [{ name: 'Plan', perPayment: 4 }]);
  const req = applyCharges({ ...base, charges: [{ kind: 'addon', amount: 4, timing: 'per_payment', required: true }] });
  assert.equal(req.aprOffer.payments[0].amount, 139);
  const opt = applyCharges({ ...base, charges: [{ kind: 'addon', amount: 4, timing: 'per_payment', required: false }] });
  assert.equal(opt.aprOffer.payments[0].amount, 135);
  assert.equal(opt.toggles.length, 0);
});
test('official fees are excluded; a required deposit is netted and not usable', () => {
  const r = applyCharges({ ...base, charges: [{ kind: 'official_fee', amount: 40, timing: 'upfront' }, { kind: 'deposit', amount: 300, timing: 'upfront' }] });
  assert.equal(r.aprOffer.received, 3000 - 40 - 300);
  assert.equal(r.unusableDeposit, 300);
  assert.equal(r.cashInHand, 2660);
});
test('every charge row cites section 347', () => {
  for (const rule of Object.values(CHARGE_RULES)) assert.match(rule.source.url, /section-347\.html$/);
});
test('legal path: each row of the decision table', () => {
  assert.equal(legalPath({ product: 'instalment', assumeNew: true }).test, 'apr35');
  assert.equal(legalPath({ product: 'line_of_credit', assumeNew: true }).test, 'out_of_scope');
  assert.equal(legalPath({ product: 'tax_rebate', assumeNew: true }).test, 'out_of_scope');
  assert.equal(legalPath({ product: null }).test, 'insufficient');
  assert.equal(legalPath({ product: 'instalment', signedBefore2025: true }).test, 'insufficient');
  const unknown = legalPath({ product: 'payday', assumeNew: true, advance: 500, termDays: 14, conditions: {} });
  assert.equal(unknown.test, 'insufficient');
  assert.equal(unknown.missing.length, 4);
  const all = { isPaydayForm: true, notBank: true, licensed: true, designated: true };
  assert.equal(legalPath({ product: 'payday', assumeNew: true, advance: 500, termDays: 14, conditions: all }).test, 'payday14');
  assert.equal(legalPath({ product: 'payday', assumeNew: true, advance: 2000, termDays: 14, conditions: all }).test, 'apr35');
  assert.equal(legalPath({ product: 'payday', assumeNew: true, advance: 500, termDays: 90, conditions: all }).test, 'apr35');
  assert.equal(legalPath({ product: 'payday', assumeNew: true, advance: 500, termDays: 14, conditions: { ...all, licensed: false } }).test, 'apr35');
});
test('payday cost test: $14 per $100 is within the limit, $15 is not', () => {
  const a = paydayTest(500, 70, 14);
  assert.ok(Math.abs(a.per100 - 14) < 1e-9);
  assert.ok(a.within);
  assert.ok(Math.abs(a.simpleAnnualized - 3.65) < 1e-9);
  assert.equal(paydayTest(500, 75, 14).within, false);
});
