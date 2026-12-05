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
  assert.ok(unknown.missing.length >= 5);
  assert.match(unknown.missing.join(), /Total cost/);
  assert.match(unknown.missing.join(), /guarantee|security on property/i);
  assert.match(unknown.missing.join(), /dishonoured-payment|s\.3\(2\)/i);
  const all = { isPaydayForm: true, noSecurity: true, notBank: true, licensed: true, designated: true, dishonourLimit: true };
  assert.equal(legalPath({ product: 'payday', assumeNew: true, advance: 500, termDays: 14, conditions: all }).test, 'insufficient');
  assert.match(legalPath({ product: 'payday', assumeNew: true, advance: 500, termDays: 14, conditions: all }).missing.join(), /Total cost/);
  assert.equal(legalPath({ product: 'payday', assumeNew: true, advance: 500, termDays: 14, conditions: all, totalCost: 70 }).test, 'payday14');
  assert.equal(legalPath({ product: 'payday', assumeNew: true, advance: 2000, termDays: 14, conditions: all, totalCost: 70 }).test, 'apr35');
  assert.equal(legalPath({ product: 'payday', assumeNew: true, advance: 500, termDays: 90, conditions: all, totalCost: 70 }).test, 'apr35');
  assert.equal(legalPath({ product: 'payday', assumeNew: true, advance: 500, termDays: 14, conditions: { ...all, licensed: false }, totalCost: 70 }).test, 'apr35');
});
test('payday cost test: $14 per $100 is within the limit, $15 is not', () => {
  const a = paydayTest(500, 70, 14);
  assert.ok(Math.abs(a.per100 - 14) < 1e-9);
  assert.ok(a.within);
  assert.ok(Math.abs(a.simpleAnnualized - 3.65) < 1e-9);
  assert.equal(paydayTest(500, 75, 14).within, false);
});
test('payday exemption fails when the cost exceeds $14 per $100, even at the exact $500 / $575 example', () => {
  const all = { isPaydayForm: true, noSecurity: true, notBank: true, licensed: true, designated: true, dishonourLimit: true };
  const over = legalPath({ product: 'payday', assumeNew: true, advance: 500, termDays: 14, conditions: all, totalCost: 75 });
  assert.equal(over.test, 'apr35');
  assert.match(over.reason, /s\.347\.1\(2\)\(a\.1\)|14/);
  // Cost alone is enough to refuse the exemption when the other conditions are still unknown.
  const unknown = legalPath({ product: 'payday', assumeNew: true, advance: 500, termDays: 14, conditions: {}, totalCost: 75 });
  assert.equal(unknown.test, 'apr35');
  // Exactly at the cap remains eligible if the other conditions are met.
  assert.equal(legalPath({ product: 'payday', assumeNew: true, advance: 500, termDays: 14, conditions: all, totalCost: 70 }).test, 'payday14');
  // One cent over the cap is not exempt.
  const penny = legalPath({ product: 'payday', assumeNew: true, advance: 500, termDays: 14, conditions: all, totalCost: 70.01 });
  assert.equal(penny.test, 'apr35');
  // A range that sits on both sides of the cap is not a final exemption.
  const mid = legalPath({ product: 'payday', assumeNew: true, advance: 500, termDays: 14, conditions: all, totalCost: { min: 70, max: 75 } });
  assert.equal(mid.test, 'insufficient');
  assert.match(mid.missing.join(), /unclassified add-ons/i);
});
test('an unclassified up-front add-on is shown both ways, not only the higher APR reading', () => {
  const unknown = applyCharges({ ...base, charges: [{ kind: 'addon', amount: 99, timing: 'upfront', required: null, name: 'Protection' }] });
  assert.equal(unknown.aprOffer.received, 3000);
  assert.deepEqual(unknown.toggles, [{ name: 'Protection', upfront: 99 }]);
  assert.equal(unknown.cashInHand, 2901);
  const req = applyCharges({ ...base, charges: [{ kind: 'addon', amount: 99, timing: 'upfront', required: true }] });
  assert.equal(req.aprOffer.received, 2901);
  const opt = applyCharges({ ...base, charges: [{ kind: 'addon', amount: 99, timing: 'upfront', required: false }] });
  assert.equal(opt.aprOffer.received, 3000);
});

test('a payday loan given for security or a guarantee is not treated as exempt', () => {
  const all = { isPaydayForm: true, noSecurity: true, notBank: true, licensed: true, designated: true, dishonourLimit: true };
  const secured = legalPath({ product: 'payday', assumeNew: true, advance: 500, termDays: 14, conditions: { ...all, noSecurity: false }, totalCost: 70 });
  assert.equal(secured.test, 'apr35');
  assert.match(secured.reason, /guarantee|security on property/i);
  const unknownSec = legalPath({ product: 'payday', assumeNew: true, advance: 500, termDays: 14, conditions: { ...all, noSecurity: null }, totalCost: 70 });
  assert.equal(unknownSec.test, 'insufficient');
  assert.match(unknownSec.missing.join(), /guarantee|security on property/i);
});
test('an unknown or non-qualifying dishonoured-payment charge blocks the payday exemption below the cap', () => {
  const all = { isPaydayForm: true, noSecurity: true, notBank: true, licensed: true, designated: true, dishonourLimit: true };
  const unknown = legalPath({ product: 'payday', assumeNew: true, advance: 500, termDays: 14, conditions: { ...all, dishonourLimit: null }, totalCost: 70 });
  assert.equal(unknown.test, 'insufficient');
  assert.match(unknown.missing.join(), /20/);
  const over = legalPath({ product: 'payday', assumeNew: true, advance: 500, termDays: 14, conditions: { ...all, dishonourLimit: null }, totalCost: 75 });
  assert.equal(over.test, 'apr35');
  const nsf = legalPath({ product: 'payday', assumeNew: true, advance: 500, termDays: 14, conditions: { ...all, dishonourLimit: false }, totalCost: 70 });
  assert.equal(nsf.test, 'insufficient');
  assert.match(nsf.reason, /20|s\.3\(2\)/);
  assert.equal(legalPath({ product: 'payday', assumeNew: true, advance: 500, termDays: 14, conditions: all, totalCost: 70 }).test, 'payday14');
});
