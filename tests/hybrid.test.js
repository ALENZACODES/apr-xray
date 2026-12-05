import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findNumbers } from '../src/reader/find.js';
import { structuredRole, decide, termOf, singlePayment, KEY_ROLES } from '../src/reader/hybrid.js';
import { extractFields, resolveCharge, checkStatedTotals, unsupportedShapes, termKey } from '../src/ui/extract.js';
import { compute, validateInput } from '../src/ui/compute.js';
import { confirmationBlockers, markAllReviewed } from '../src/ui/confirm.js';

const span = (text, t, n = 0) => {
  const all = findNumbers(text).filter((s) => s.text === t);
  assert.ok(all[n], `no span "${t}"`);
  return all[n];
};
const roleOf = (text, t, n) => structuredRole(text, span(text, t, n))?.role ?? null;
// A model that answers whatever the test tells it to, so the decision step can be tested without the 23 MB model.
const fakeModel = (text, labels) => findNumbers(text).map((s) => ({ ...s, ...(labels[s.text] || { role: 'other', confidence: 0.9 }) }));

test('"$14 per $100 borrowed" is a cost ratio: neither number is a fee or an advance', () => {
  const t = 'We charge $14 per $100 borrowed.';
  assert.equal(roleOf(t, '$14'), 'other');
  assert.equal(roleOf(t, '$100'), 'other');
  const t2 = 'Our cost per $100 borrowed is $15.00.';
  assert.equal(roleOf(t2, '$15.00'), 'other');
});

test('"total cost of borrowing is $X" is a stated cost total, not a payment or a fee', () => {
  const t = 'On a $500 loan, the total cost of borrowing is $70.';
  const s = structuredRole(t, span(t, '$70'));
  assert.equal(s.role, 'other');
  assert.equal(s.meta.total, 'cost');
  assert.equal(roleOf('Total cost is $231.94.', '$231.94'), 'other');
});

test('"total amount payable" is a repayment total on an instalment loan and the single repayment on a payday loan', () => {
  const inst = 'a $1,000 loan with 12 monthly payments of $99.67, a total amount payable of $1,196.02.';
  const s = structuredRole(inst, span(inst, '$1,196.02'));
  assert.equal(s.role, 'other');
  assert.equal(s.meta.total, 'repay');
  const pd = 'On a $500 loan for 14 days, the total cost of borrowing is $70, with a total amount owing of $570.';
  assert.equal(singlePayment(pd), true);
  assert.equal(roleOf(pd, '$570'), 'payment');
  assert.equal(singlePayment(inst), false);
});

test('unit-based terms are recognized and "2 weeks (14 days)" is one term, not a conflict', () => {
  const t = 'repay on their next pay date in 2 weeks (14 days).';
  assert.deepEqual(termOf(t, span(t, '2')), { unit: 'weeks', days: 14, months: null });
  assert.equal(roleOf(t, '14'), 'term');
  assert.equal(roleOf('a 12-month term', '12'), 'term');
  assert.equal(roleOf('cancel within 2 business days', '2'), null);
  assert.equal(termKey(t, span(t, '2')), termKey(t, span(t, '14')));
  const spans = findNumbers(t).map((s) => ({ ...s, role: 'term', accepted: true, confidence: 1 }));
  const f = extractFields(t, spans);
  assert.equal(f.conflicts.length, 0);
  assert.equal(f.termDays.value, 14);
  const clash = extractFields('over 2 weeks or 21 days', findNumbers('over 2 weeks or 21 days').map((s) => ({ ...s, role: 'term', accepted: true, confidence: 1 })));
  assert.equal(clash.conflicts.length, 1);
});

test('a percentage after fee wording is a percentage fee, and a percentage after rate wording is a rate', () => {
  const t = 'Processing fee: 1.99% of the loan. Interest rate 12% APR.';
  const fee = structuredRole(t, span(t, '1.99%'));
  assert.equal(fee.role, 'fee');
  assert.equal(fee.meta.percentFee, true);
  assert.equal(roleOf(t, '12%'), 'rate');
});

test('"36 monthly payments of $135" gives the count and the payment together', () => {
  const t = '$3,000. 36 monthly payments of $135. $99 set-up fee deducted.';
  assert.equal(roleOf(t, '36'), 'count');
  assert.equal(roleOf(t, '$135'), 'payment');
  assert.equal(roleOf(t, '$99'), 'fee');
  assert.equal(roleOf('Amount borrowed $300.00 Transaction fee $0.95', '$300.00'), 'advance');
  assert.equal(roleOf('Amount borrowed $300.00 Transaction fee $0.95', '$0.95'), 'fee');
});

test('a protection plan priced per payment is not read as the payment', () => {
  const t = '$3,000 today. 78 biweekly payments of $72. Loan Protection Plan, $4 per payment.';
  assert.notEqual(roleOf(t, '$4'), 'payment');
});

test('when the model and the keyword rules disagree on a loan term, the app asks and keeps both readings', () => {
  const t = 'Cash today $800.';
  const sp = findNumbers(t);
  const rulesRole = decide(t, sp, null)[0].readings.rules.role;
  const other = rulesRole === 'payment' ? 'advance' : 'payment';
  const out = decide(t, sp, fakeModel(t, { '$800': { role: other, confidence: 0.99 } }), 0.5);
  // A 99% confident model is not enough when the rules say something else.
  assert.equal(out[0].accepted, false);
  assert.equal(out[0].source, 'disagree');
  assert.equal(out[0].readings.model.role, other);
  assert.equal(out[0].readings.rules.role, rulesRole);
  const agree = decide(t, sp, fakeModel(t, { '$800': { role: rulesRole, confidence: 0.4 } }), 0.5)[0];
  assert.equal(agree.source, 'agree');
});

test('agreement fills a field, a type mismatch does not, and structured wording wins without a model', () => {
  const t = 'You borrow $1,000.';
  const agreeRole = decide(t, findNumbers(t), null)[0];
  assert.equal(agreeRole.role, 'advance');
  assert.equal(agreeRole.source, 'structured');
  const t2 = 'Price 7.';
  const out = decide(t2, findNumbers(t2), fakeModel(t2, { 7: { role: 'payment', confidence: 0.99 } }));
  assert.equal(out[0].accepted, false, 'a payment must be a dollar amount');
  assert.ok(KEY_ROLES.includes('fee'));
});

test('a percentage fee never becomes a dollar amount on its own (1.99% is not $1.99)', () => {
  const t = 'Loan of $5,000. Processing fee: 1.99%.';
  // The wording says fee; a reader agreeing with it lets the structured reading fill the label.
  const spans = decide(t, findNumbers(t), fakeModel(t, { '1.99%': { role: 'fee', confidence: 0.9 }, '$5,000': { role: 'advance', confidence: 0.9 } }));
  const f = extractFields(t, spans);
  const c = f.charges.find((x) => x.percent === 1.99);
  assert.ok(c, 'percentage fee found');
  assert.equal(c.amountType, 'percentage');
  assert.equal(c.basis, 'unknown');
  assert.equal(c.amount, null);
  assert.equal(c.requiresConfirmation, true);
  assert.equal(resolveCharge(c, { advance: 5000 }).amount, null);
  assert.equal(resolveCharge({ ...c, basis: 'advance' }, { advance: 5000 }).amount, 99.5);
  assert.equal(resolveCharge({ ...c, basis: 'payment' }, { payment: 200 }).timing, 'per_payment');
  assert.equal(resolveCharge({ ...c, basis: 'dollar', dollarAmount: 101 }, {}).amount, 101);
});

test('confirmation is blocked until the basis of a percentage fee is given, then the fee is priced on that basis', () => {
  const charge = { kind: 'fee', name: 'Processing fee', amountType: 'percentage', percent: 1.99, basis: 'unknown', dollarAmount: null, amount: null, timing: 'upfront', requiresConfirmation: true, settlement: 'deducted_from_advance' };
  const input = { advance: 5000, payment: 235, count: 24, frequency: 'monthly', product: 'instalment', charges: [charge], fundingStart: '2026-12-15', assumeNew: true };
  const b = confirmationBlockers({ input, labelled: [], fields: { conflicts: [] } });
  assert.ok(b.some((x) => /1\.99% Processing fee is a percentage of/.test(x)), b.join('; '));
  assert.equal(compute(input).ready, false);
  const ok = compute({ ...input, charges: [{ ...charge, basis: 'advance' }] });
  assert.equal(ok.ready, true);
  assert.equal(ok.cashInHand, 5000 - 99.5);
  assert.deepEqual(confirmationBlockers(markAllReviewed({ input: { ...input, charges: [{ ...charge, basis: 'advance' }] }, labelled: [], fields: { conflicts: [] } })), []);
});

test('a percentage fee is not double-counted: priced once on the advance, it is up front only', () => {
  const charge = { kind: 'fee', name: 'Fee', amountType: 'percentage', percent: 2, basis: 'advance', amount: null, timing: 'per_payment' };
  const r = compute({ advance: 1000, payment: 100, count: 12, frequency: 'monthly', product: 'instalment', charges: [charge], fundingStart: '2026-12-15', assumeNew: true });
  assert.equal(r.cashInHand, 980);
  assert.equal(r.scenarios.without.repaid, 1200);
});

test('stated totals are checked against what the payments add up to', () => {
  const ok = checkStatedTotals({ advance: 1000, payment: 99.67, count: 12, charges: [] }, { repay: { value: 1196.02 }, cost: { value: 196.02 } });
  assert.equal(ok.length, 2);
  assert.ok(ok.every((x) => x.ok));
  const bad = checkStatedTotals({ advance: 1000, payment: 99.67, count: 10, charges: [] }, { repay: { value: 1196.02 } });
  assert.equal(bad[0].ok, false);
  assert.equal(bad[0].calculated, 996.7);
  const t = 'a $1,000 loan with 12 monthly payments of $99.67. The cost of borrowing would be $196.02, a total amount payable of $1,196.02.';
  const f = extractFields(t, decide(t, findNumbers(t), null));
  assert.equal(f.stated.repay.value, 1196.02);
  assert.equal(f.stated.cost.value, 196.02);
});

test('loan shapes the app does not model are named, and the app abstains until the user says the loan is plain', () => {
  assert.deepEqual(unsupportedShapes('Interest-only for 12 months, then a balloon payment.'), ['a balloon or lump-sum final payment', 'interest-only payments']);
  assert.deepEqual(unsupportedShapes('$3,000. 36 monthly payments of $135.'), []);
  const input = { advance: 3000, payment: 135, count: 36, frequency: 'monthly', product: 'instalment', charges: [], fundingStart: '2026-12-15', assumeNew: true, unsupported: ['a variable interest rate'] };
  const r = compute(input);
  assert.equal(r.ready, false);
  assert.ok(r.errors.some((e) => /does not model/.test(e)));
  assert.ok(confirmationBlockers({ input, labelled: [], fields: { conflicts: [] } }).includes('Answer the loan-shape question'));
  assert.equal(compute({ ...input, shapeOk: true }).ready, true);
});

test('unreasonable payment counts and up-front charges that swallow the advance are refused', () => {
  assert.ok(validateInput({ count: 5000 }).some((e) => /1,000 payments/.test(e)));
  assert.ok(validateInput({ advance: 100, charges: [{ kind: 'fee', amount: 100, timing: 'upfront' }] }).some((e) => /as large as the amount advanced/.test(e)));
  assert.ok(validateInput({ charges: [{ kind: 'fee', amountType: 'percentage', percent: 150, basis: 'advance' }] }).some((e) => /between 0% and 100%/.test(e)));
});
