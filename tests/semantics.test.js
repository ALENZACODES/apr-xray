// Round 6: semantic types, document-level checks, routing structured readings through agreement,
// charge settlement, stated-total blocking, per-value review and stale results.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findNumbers } from '../src/reader/find.js';
import { structuredRole, decide, singlePayment, SEMANTIC_TYPES, SEMANTIC_ROLE, categoryChangesApr } from '../src/reader/hybrid.js';
import { extractFields, checkStatedTotals, settlementOf } from '../src/ui/extract.js';
import { compute, validateInput } from '../src/ui/compute.js';
import { applyCharges } from '../src/legal/charges.js';
import { confirmationBlockers, markAllReviewed, markReviewed, reviewItems, isReviewed, totalsSig, tryConfirm } from '../src/ui/confirm.js';
import { buildReport } from '../src/ui/report.js';

const span = (text, t, n = 0) => {
  const all = findNumbers(text).filter((s) => s.text === t);
  assert.ok(all[n], `no span "${t}"`);
  return all[n];
};
const semOf = (text, t, n) => structuredRole(text, span(text, t, n))?.semantic ?? null;
const fakeModel = (text, labels) => findNumbers(text).map((s) => ({ ...s, ...(labels[s.text] || { role: 'other', confidence: 0.9 }) }));
const pick = (out, t) => out.find((s) => s.text === t);

test('every semantic type maps back to an evaluation label', () => {
  assert.equal(SEMANTIC_TYPES.length, 16);
  assert.equal(SEMANTIC_ROLE.net_proceeds, 'other');
  assert.equal(SEMANTIC_ROLE.product_range, 'other');
  for (const t of SEMANTIC_TYPES) assert.ok(t in SEMANTIC_ROLE, t);
  assert.equal(SEMANTIC_ROLE.contingent_charge, 'other');
  assert.equal(SEMANTIC_ROLE.regulatory_limit, 'other');
});

test('NSF and deferral fees are contingent charges, not scheduled borrowing costs', () => {
  const t = "Our APR is 23%. As a representative example: a $500 loan repays approximately $750 in total over 90–150 days. An NSF fee of $45 applies for failed payments. A deferral fee of $25 applies with 48 hours' notice.";
  assert.equal(semOf(t, '$45'), 'contingent_charge');
  assert.equal(semOf(t, '$25'), 'contingent_charge');
  const out = decide(t, findNumbers(t), null);
  const f = extractFields(t, out);
  assert.equal(f.charges.length, 0);
  assert.deepEqual(f.contingent.map((c) => c.amount), [45, 25]);
  assert.equal(semOf('A late payment fee of $35 may be charged.', '$35'), 'contingent_charge');
});

test('a "Total Repayment" cell is a total, not the regular payment', () => {
  const t = 'Loan Amount $1,000.00 Number of Payments 8 bi-weekly Payment Amount $139.38 Total Repayment $1,115.04 Total Cost of Borrowing $115.04';
  assert.equal(singlePayment('34.99% APR $1,000 loan over 120 days. ' + t), false);
  assert.equal(semOf(t, '$1,115.04'), 'stated_total_repayment');
  assert.notEqual(semOf(t, '$139.38'), 'stated_total_repayment', 'the next cell label is not a "total" for this number');
  assert.equal(semOf(t, '$115.04'), 'stated_total_cost');
});

test('"$750 total" is not taken as one payment, and needs a reader to agree before it fills anything', () => {
  const t = 'Choose weekly, bi-weekly, or monthly installments to match your pay schedule. A $500 loan repays at approximately $750 total at 23% APR.';
  const st = structuredRole(t, span(t, '$750'));
  assert.equal(st.semantic, 'stated_total_repayment');
  assert.equal(st.meta.weak, true);
  const out = decide(t, findNumbers(t), fakeModel(t, { '$750': { role: 'payment', confidence: 0.95 }, '$500': { role: 'advance', confidence: 0.9 } }));
  const s = pick(out, '$750');
  assert.equal(s.role, 'other');
  assert.equal(s.accepted, true, 'a total keeps the number out of the calculation unless a reader calls it a loan term');
});

test('legal limits are not loan terms: "14% of the principal", "$1,500 or less", "cannot exceed 62 days", "up to $14"', () => {
  assert.equal(semOf('The maximum fee allowed for a short-term loan in BC is 14% of the principal.', '14%'), 'regulatory_limit');
  assert.equal(semOf('The limit on the cost of borrowing is 14%.', '14%'), 'regulatory_limit');
  const ab = 'A payday loan is a loan of $1,500 or less. The term of the loan cannot exceed 62 days.';
  assert.equal(semOf(ab, '$1,500'), 'regulatory_limit');
  assert.equal(semOf(ab, '62'), 'regulatory_limit');
  assert.equal(semOf('If you took a two-week loan for $100, it could cost you up to $14.', '$14'), 'regulatory_limit');
  assert.equal(semOf('If you took a two-week loan for $100, it could cost you up to $14.', '$100'), 'loan_advance');
  // An ordinary rate is still a rate.
  assert.equal(semOf('Nominal annual rate: 31.00%, compounded daily APR: 34.50%', '34.50%'), 'contractual_rate');
});

test('"the fee is $42, so you repay $342": the offer\'s own arithmetic shows the fee is already inside the repayment', () => {
  const t = 'Borrow $300 for 14 days and the fee is $42, so you repay $342.';
  const out = decide(t, findNumbers(t), fakeModel(t, { '$300': { role: 'advance', confidence: 0.9 }, '$42': { role: 'fee', confidence: 0.9 }, '$342': { role: 'payment', confidence: 0.9 } }));
  const fee = pick(out, '$42');
  assert.equal(fee.role, 'other');
  // Round 8: an included fee is labelled as an included charge, not as a stated total cost of borrowing.
  assert.equal(fee.semantic, 'included_charge');
  assert.equal(fee.source, 'document');
  assert.equal(fee.meta.total, undefined);
  assert.match(fee.reason, /\$300 \+ \$42 = \$342/);
  const f = extractFields(t, out);
  assert.equal(f.charges.length, 0, 'not added again as a fee');
  assert.equal(f.included[0].amount, 42);
  assert.equal(f.payment.value, 342);
});

test('instalment x count = a stated figure: that figure is a total, not a payment', () => {
  const t = 'Repayment: 4 bi-weekly instalments of $257.48. Repayment $1,029.92.';
  const out = decide(t, findNumbers(t), fakeModel(t, { 4: { role: 'count', confidence: 0.9 }, '$257.48': { role: 'payment', confidence: 0.9 }, '$1,029.92': { role: 'payment', confidence: 0.9 } }));
  const tot = pick(out, '$1,029.92');
  assert.equal(tot.role, 'other');
  assert.equal(tot.semantic, 'stated_total_repayment');
  assert.equal(tot.source, 'document');
  assert.equal(extractFields(t, out).payment.value, 257.48);
});

test('structured readings that put a number into the calculation go through the agreement check', () => {
  const t = '$3,000. 36 monthly payments of $135. $99 set-up fee deducted.';
  // Both readers say "not a loan term" for $135: the wording alone no longer fills it.
  const lone = decide(t, findNumbers(t), fakeModel(t, { '$3,000': { role: 'advance', confidence: 0.9 }, 36: { role: 'count', confidence: 0.9 }, '$99': { role: 'fee', confidence: 0.9 }, '$135': { role: 'other', confidence: 0.9 } }));
  const p = pick(lone, '$135');
  if (p.readings.rules.role !== 'payment') {
    assert.equal(p.accepted, false);
    assert.equal(p.source, 'structured-check');
    assert.equal(p.readings.structured.role, 'payment');
  }
  const agreed = decide(t, findNumbers(t), fakeModel(t, { '$3,000': { role: 'advance', confidence: 0.9 }, 36: { role: 'count', confidence: 0.9 }, '$99': { role: 'fee', confidence: 0.9 }, '$135': { role: 'payment', confidence: 0.9 } }));
  const q = pick(agreed, '$135');
  assert.equal(q.accepted, true);
  assert.equal(q.source, 'structured');
  assert.ok(q.confidence < 1, 'no structured reading is reported at confidence 1');
});

test('a charge category the readers disagree on is only accepted when it does not change the APR', () => {
  assert.equal(categoryChangesApr('fee', 'addon'), true);
  assert.equal(categoryChangesApr('lender_insurance', 'official_fee'), false);
});

test('settlement is read from the charge\'s own sentence', () => {
  const t = '$3,000. 36 monthly payments of $135. $99 set-up fee deducted.';
  assert.equal(settlementOf(t, span(t, '$99'), false), 'deducted_from_advance');
  const a = '$3,000 today. 78 biweekly payments of $72. Loan Protection Plan, $4 per payment.';
  assert.equal(settlementOf(a, span(a, '$4'), true), 'unknown');
  const inc = 'Monthly payments of $210 include a $5 account fee.';
  assert.equal(settlementOf(inc, span(inc, '$5'), true), 'included_in_payments');
  const fin = 'A $150 administration fee is added to your loan balance.';
  assert.equal(settlementOf(fin, span(fin, '$150'), false), 'financed_into_principal');
});

test('settlement decides where a charge goes, so an included fee is never counted twice', () => {
  const base = { advance: 3000, payment: 135, count: 36, frequency: 'monthly' };
  const deducted = applyCharges({ ...base, charges: [{ kind: 'fee', amount: 99, timing: 'upfront', settlement: 'deducted_from_advance' }] });
  assert.equal(deducted.aprOffer.received, 2901);
  const included = applyCharges({ ...base, charges: [{ kind: 'fee', amount: 99, timing: 'upfront', settlement: 'included_in_payments' }] });
  assert.equal(included.aprOffer.received, 3000);
  assert.equal(included.totalRepaid, 4860);
  const cont = applyCharges({ ...base, charges: [{ kind: 'fee', amount: 45, timing: 'upfront', settlement: 'contingent' }] });
  assert.equal(cont.aprOffer.received, 3000);
  assert.equal(cont.contingent.length, 1);
  // An unclassified add-on already inside each payment: out of the APR payment, back in for the "with" scenario.
  const plan = applyCharges({ advance: 3000, payment: 72, count: 78, frequency: 'biweekly', charges: [{ kind: 'addon', amount: 4, timing: 'per_payment', required: null, settlement: 'included_in_payments', name: 'Plan' }] });
  assert.equal(plan.aprOffer.payments[0].amount, 68);
  assert.equal(plan.totalRepaid, 72 * 78);
  assert.deepEqual(plan.toggles, [{ name: 'Plan', perPayment: 4, included: true }]);
  const r = compute({ advance: 3000, payment: 72, count: 78, frequency: 'biweekly', product: 'instalment', fundingStart: '2026-12-15', assumeNew: true, charges: [{ kind: 'addon', amount: 4, timing: 'per_payment', required: null, settlement: 'included_in_payments', name: 'Plan' }] });
  assert.equal(r.scenarios.with.repaid, 5616);
  assert.equal(r.scenarios.without.repaid, 68 * 78);
});

test('a fee financed into the loan balance gives insufficient information, not a guess', () => {
  const input = { advance: 3000, payment: 135, count: 36, frequency: 'monthly', product: 'instalment', fundingStart: '2026-12-15', assumeNew: true, charges: [{ kind: 'fee', name: 'Admin fee', amount: 150, timing: 'upfront', settlement: 'financed_into_principal' }] };
  const r = compute(input);
  assert.equal(r.ready, false);
  assert.match(r.errors.join(' '), /Insufficient information/);
  assert.ok(validateInput(input).length > 0);
});

test('stated totals respect settlement, and a mismatch blocks confirmation until fixed or acknowledged', () => {
  const included = checkStatedTotals({ advance: 1000, payment: 100, count: 12, charges: [{ kind: 'addon', amount: 5, timing: 'per_payment', settlement: 'included_in_payments' }] }, { repay: { value: 1200 } });
  assert.equal(included[0].ok, true);
  const offer = {
    labelled: [], fields: { conflicts: [], stated: { repay: { value: 1300 } } },
    input: { advance: 1000, payment: 100, count: 12, frequency: 'monthly', product: 'instalment', charges: [], fundingStart: '2026-12-15', assumeNew: true },
  };
  markAllReviewed(offer);
  const b = confirmationBlockers(offer);
  assert.ok(b.some((x) => /stated total/.test(x)), b.join('; '));
  assert.equal(tryConfirm(offer).confirmed, false);
  offer.input.totalsAck = totalsSig(checkStatedTotals(offer.input, offer.fields.stated));
  assert.deepEqual(confirmationBlockers(offer), []);
  // The acknowledgement covers only the difference the user saw.
  offer.input.payment = 101;
  markAllReviewed(offer);
  assert.ok(confirmationBlockers(offer).some((x) => /stated total/.test(x)));
});

test('each value is reviewed against the offer on its own, and changing a value clears its tick', () => {
  const offer = {
    labelled: [], fields: { conflicts: [], stated: {} },
    input: { advance: 3000, payment: 135, count: 36, frequency: 'monthly', product: 'instalment', fundingStart: '2026-12-15', assumeNew: true, charges: [{ kind: 'fee', name: 'Set-up fee', amount: 99, timing: 'upfront', settlement: 'unknown', span: { start: 40 } }] },
  };
  assert.deepEqual(reviewItems(offer).map((x) => x.key), ['advance', 'schedule', 'c40']);
  let b = confirmationBlockers(offer);
  assert.ok(b.some((x) => /checked the amount borrowed/.test(x)));
  assert.ok(b.some((x) => /checked the Set-up fee/.test(x)));
  assert.ok(b.some((x) => /Say how the Set-up fee is paid/.test(x)));
  offer.input.charges[0].settlement = 'deducted_from_advance';
  markAllReviewed(offer);
  assert.deepEqual(confirmationBlockers(offer), []);
  offer.input.charges[0].amount = 109;
  assert.equal(isReviewed(offer, reviewItems(offer)[2]), false);
  assert.ok(confirmationBlockers(offer).some((x) => /Set-up fee against/.test(x)));
  markReviewed(offer, 'c40');
  offer.input.advance = 3100;
  assert.deepEqual(confirmationBlockers(offer), ['Tick that you checked the amount borrowed against your offer']);
});

test('an offer whose text was edited after reading cannot be confirmed until it is read again', () => {
  const offer = markAllReviewed({ labelled: [], fields: { conflicts: [], stated: {} }, input: { advance: 3000, payment: 135, count: 36, frequency: 'monthly', product: 'instalment', fundingStart: '2026-12-15', assumeNew: true, charges: [] } });
  assert.deepEqual(confirmationBlockers(offer), []);
  offer.stale = true;
  assert.match(confirmationBlockers(offer)[0], /changed after it was read/);
});

test('the report records how each charge is settled and what was kept out', () => {
  const t = '$3,000. 36 monthly payments of $135. $99 set-up fee deducted.';
  const input = { advance: 3000, payment: 135, count: 36, frequency: 'monthly', product: 'instalment', fundingStart: '2026-12-15', assumeNew: true, charges: [{ kind: 'fee', name: 'Set-up fee', amount: 99, timing: 'upfront', settlement: 'deducted_from_advance', amountType: 'dollar' }, { kind: 'fee', name: 'NSF fee', amount: 45, timing: 'upfront', settlement: 'contingent', amountType: 'dollar' }], confirmed: true };
  const o = { id: 'B', text: t, input, fields: { advance: null, payment: null, count: null }, result: compute(input), reviewed: {} };
  markAllReviewed(o);
  const h = buildReport([o], { date: new Date('2026-12-05') });
  assert.match(h, /Taken off the amount advanced/);
  assert.match(h, /Only if something goes wrong/);
  assert.match(h, /checked against the offer/i);
});
