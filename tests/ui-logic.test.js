import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findNumbers } from '../src/reader/find.js';
import { extractFields } from '../src/ui/extract.js';
import { compute, validateInput } from '../src/ui/compute.js';
import { confirmationBlockers, confirmButtonState, tryConfirm, markAllReviewed } from '../src/ui/confirm.js';
import { paymentForApr, LIMIT } from '../src/engine/apr.js';
import { maskPersonal, redactionPreview } from '../src/ui/mask.js';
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
  assert.ok(r.threshold.out != null && r.threshold.out < 72);
  assert.ok(r.threshold.in != null);
  const back = paymentForApr({ received: 3000, payments: [{ count: 78, amount: r.threshold.out }], frequency: 'biweekly', convention: 'days365', funded: '2026-12-15' }, LIMIT);
  assert.ok(Math.abs(back - r.threshold.out) < 0.02);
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
test('masking also hides a labelled borrower name', () => {
  const m = maskPersonal('Borrower: Jane Smith. Advance $500, repay $575 in 14 days.');
  assert.doesNotMatch(m, /Jane|Smith/);
  assert.match(m, /\[name\]/);
  assert.match(m, /\$500/);
  const preview = redactionPreview('Borrower: Jane Smith. Borrow $500.');
  assert.equal(preview.changed, true);
  assert.match(preview.masked, /\[name\]/);
});
test('the report leaves offer text out by default and marks unconfirmed figures provisional', () => {
  const t = 'Hi Sam, borrow $3,000 today. 36 monthly payments of $135.';
  const spans = lab(t, ['advance', 'count', 'payment']);
  const fields = extractFields(t, spans);
  const input = { advance: 3000, payment: 135, count: 36, frequency: 'monthly', product: 'instalment', charges: [], fundingStart: '2026-12-15', assumeNew: true };
  const html = buildReport([{ id: 'A', text: t, fields, input, result: compute(input) }], { date: new Date('2026-12-04T12:00:00') });
  assert.match(html, /left out of this report/i);
  assert.doesNotMatch(html, /Sam/);
  assert.doesNotMatch(html, /Hi Sam/);
  assert.match(html, /Provisional/);
  assert.match(html, /"\$3,000" at character/);
  assert.match(html, /section-347\.html/);
  const included = buildReport([{ id: 'A', text: t, fields, input, result: compute({ ...input, confirmed: true }) }], { date: new Date('2026-12-04T12:00:00'), includeText: true, mask: true });
  assert.match(included, /\[name\]/);
  assert.doesNotMatch(included, /Sam/);
  assert.doesNotMatch(included, /Provisional/);
});
test('conflicting accepted numbers are surfaced instead of keeping the highest-confidence label', () => {
  const t = 'Amount advanced $500. Principal $550. Repay $575 in 14 days.';
  const spans = [
    { text: '$500', value: 500, start: t.indexOf('$500'), end: t.indexOf('$500') + 4, role: 'advance', confidence: 0.99, accepted: true, source: 'model' },
    { text: '$550', value: 550, start: t.indexOf('$550'), end: t.indexOf('$550') + 4, role: 'advance', confidence: 0.80, accepted: true, source: 'model' },
    { text: '$575', value: 575, start: t.indexOf('$575'), end: t.indexOf('$575') + 4, role: 'payment', confidence: 0.95, accepted: true, source: 'model' },
    { text: '14', value: 14, start: t.indexOf('14'), end: t.indexOf('14') + 2, role: 'term', confidence: 0.9, accepted: true, source: 'model' },
  ];
  const f = extractFields(t, spans);
  assert.equal(f.advance, null);
  assert.equal(f.conflicts.length, 1);
  assert.equal(f.conflicts[0].role, 'advance');
  assert.deepEqual(f.conflicts[0].values, [500, 550]);
  assert.equal(f.payment.value, 575);
});
test('a $500 advance repaid at $575 is not treated as an exempt payday loan', () => {
  const all = { isPaydayForm: true, noSecurity: true, notBank: true, licensed: true, designated: true, defaultAuthorized: true, defaultInFigures: false, dishonourQualifies: true, dishonourInFigures: false };
  const r = compute({ advance: 500, payment: 575, count: 1, frequency: 'single', termDays: 14, product: 'payday', charges: [], fundingStart: '2027-01-04', assumeNew: true, conditions: all, confirmed: true });
  assert.ok(Math.abs(r.payday.per100 - 15) < 1e-9);
  assert.equal(r.payday.within, false);
  assert.equal(r.legal.test, 'apr35');
  assert.equal(r.provisional, false);
});
test('unclassified recurring add-ons are shown as a payday cost range, not dropped', () => {
  const r = compute({
    advance: 500, payment: 570, count: 1, frequency: 'single', termDays: 14, product: 'payday',
    charges: [{ kind: 'addon', amount: 10, timing: 'per_payment', required: null, name: 'Plan' }],
    fundingStart: '2027-01-04', assumeNew: true, conditions: { isPaydayForm: true, noSecurity: true, notBank: true, licensed: true, designated: true, defaultAuthorized: true, defaultInFigures: false, dishonourQualifies: true, dishonourInFigures: false },
  });
  assert.ok(r.payday.with);
  assert.ok(Math.abs(r.payday.without.per100 - 14) < 1e-9);
  assert.ok(Math.abs(r.payday.with.per100 - 16) < 1e-9);
  assert.equal(r.legal.test, 'insufficient');
  assert.equal(r.provisional, true);
});
test('unclassified up-front add-ons change the APR both ways', () => {
  const r = compute({
    advance: 3000, payment: 135, count: 36, frequency: 'monthly', product: 'instalment',
    charges: [{ kind: 'addon', amount: 99, timing: 'upfront', required: null, name: 'Protection' }],
    fundingStart: '2026-12-15', assumeNew: true,
  });
  assert.ok(r.toggles.some((t) => t.upfront === 99));
  assert.equal(r.point.out.aprs.length, 1);
  assert.equal(r.point.in.aprs.length, 1);
  assert.ok(r.point.in.aprs[0] > r.point.out.aprs[0]);
  assert.equal(r.fmt(r.point.out.aprs[0]), '34.56%');
  assert.ok(r.point.in.aprs[0] > 0.37);
  assert.equal(r.allInCost.without, 1860);
  assert.equal(r.allInCost.with, 1959);
});
test('the result is provisional until the figures are confirmed', () => {
  const input = { advance: 3000, payment: 135, count: 36, frequency: 'monthly', product: 'instalment', charges: [], fundingStart: '2026-12-15', assumeNew: true };
  assert.equal(compute(input).provisional, true);
  assert.equal(compute({ ...input, confirmed: true }).provisional, false);
});
test('compute reports the 35% payment line under the headline assumptions', () => {
  const r = compute({ advance: 3000, payment: 135, count: 36, frequency: 'monthly', product: 'instalment', charges: [{ kind: 'fee', amount: 99, timing: 'upfront' }], fundingStart: '2026-12-15', assumeNew: true, confirmed: true });
  assert.ok(r.threshold.out != null);
  assert.ok(r.threshold.out < 135);
  const back = paymentForApr({ received: 2901, payments: [{ count: 36, amount: r.threshold.out }], frequency: 'monthly', convention: 'days365', funded: '2026-12-15' }, LIMIT);
  assert.ok(Math.abs(back - r.threshold.out) < 0.02);
});

test('invalid inputs are rejected with a clear error instead of a silent verdict', () => {
  const base = { advance: 3000, payment: 135, count: 36, frequency: 'monthly', product: 'instalment', charges: [], fundingStart: '2026-12-15', assumeNew: true, confirmed: true };
  const frac = compute({ ...base, count: 36.5 });
  assert.equal(frac.ready, false);
  assert.equal(frac.invalid, true);
  assert.match(frac.errors.join(' '), /whole number/);
  const badDate = compute({ ...base, fundingStart: '2026-13-40' });
  assert.equal(badDate.ready, false);
  assert.match(badDate.errors.join(' '), /valid calendar date/);
  const leap = compute({ ...base, fundingStart: '2027-02-29' });
  assert.equal(leap.ready, false);
  assert.match(leap.errors.join(' '), /valid calendar date/);
  const neg = compute({ ...base, charges: [{ kind: 'fee', amount: -99, timing: 'upfront', name: 'Set-up fee' }] });
  assert.equal(neg.ready, false);
  assert.match(neg.errors.join(' '), /negative/);
  const single = compute({ advance: 500, payment: 575, count: 3, frequency: 'single', termDays: 14, product: 'payday', charges: [], fundingStart: '2027-01-04', assumeNew: true });
  assert.equal(single.ready, false);
  assert.match(single.errors.join(' '), /exactly one payment/);
  const fracDays = compute({ advance: 500, payment: 575, count: 1, frequency: 'single', termDays: 14.5, product: 'payday', charges: [], fundingStart: '2027-01-04', assumeNew: true });
  assert.equal(fracDays.ready, false);
  assert.match(fracDays.errors.join(' '), /whole number/);
  assert.deepEqual(validateInput({ count: 2.5, fundingStart: 'not-a-date', charges: [{ amount: -1 }] }).length, 3);
});
test('confirmation stays off while a number question or conflict is open', () => {
  const input = { advance: 3000, payment: 135, count: 36, frequency: 'monthly', product: 'instalment', charges: [], fundingStart: '2026-12-15', assumeNew: true, confirmed: false };
  const open = {
    labelled: [{ start: 0, text: '$3,000', role: 'advance', accepted: false }],
    fields: { conflicts: [] },
    input: { ...input },
  };
  const refused = tryConfirm(open);
  assert.equal(refused.confirmed, false);
  assert.equal(open.input.confirmed, false);
  assert.match(refused.blockers.join(' '), /number still needs a label/);
  const conflict = {
    labelled: [{ start: 0, text: '$500', role: 'advance', accepted: true }],
    fields: { conflicts: [{ role: 'advance', values: [500, 550], spans: [] }] },
    input: { ...input, advance: null },
  };
  const blocked = confirmationBlockers(conflict);
  assert.match(blocked.join(' '), /advance figure/i);
  assert.equal(tryConfirm(conflict).confirmed, false);
  const ready = {
    labelled: [{ start: 0, text: '$3,000', role: 'advance', accepted: true }],
    fields: { conflicts: [] },
    input: { ...input },
  };
  // Every figure must also be ticked as checked against the offer.
  assert.equal(tryConfirm(ready).confirmed, false);
  markAllReviewed(ready);
  const ok = tryConfirm(ready);
  assert.equal(ok.confirmed, true);
  assert.equal(ready.input.confirmed, true);
});

test('unclassified up-front add-ons are shown as a payday cost range, not only recurring add-ons', () => {
  const r = compute({
    advance: 500, payment: 570, count: 1, frequency: 'single', termDays: 14, product: 'payday',
    charges: [{ kind: 'addon', amount: 10, timing: 'upfront', required: null, name: 'Broker fee' }],
    fundingStart: '2027-01-04', assumeNew: true, conditions: { isPaydayForm: true, noSecurity: true, notBank: true, licensed: true, designated: true, defaultAuthorized: true, defaultInFigures: false, dishonourQualifies: true, dishonourInFigures: false },
  });
  assert.ok(r.toggles.some((t) => t.upfront === 10));
  assert.ok(r.payday.with);
  assert.ok(Math.abs(r.payday.without.per100 - 14) < 1e-9);
  assert.ok(Math.abs(r.payday.with.per100 - 16) < 1e-9);
  assert.equal(r.allInCost.without, 70);
  assert.equal(r.allInCost.with, 80);
  assert.equal(r.legal.test, 'insufficient');
});

test('resolving a conflict or fixing an invalid field clears confirmation blockers', () => {
  const readyInput = { advance: 500, payment: 575, count: 1, frequency: 'single', termDays: 14, product: 'payday', charges: [], fundingStart: '2027-01-04', assumeNew: true };
  const conflict = {
    labelled: [{ start: 0, text: '$500', role: 'advance', accepted: true }],
    fields: { conflicts: [{ role: 'advance', values: [500, 550], spans: [] }] },
    input: { ...readyInput, advance: null },
  };
  const before = confirmButtonState(conflict);
  assert.equal(before.disabled, true);
  assert.match(before.blockers.join(' '), /advance figure/i);
  assert.match(before.blockText, /advance figure/i);
  conflict.input.advance = 500;
  markAllReviewed(conflict);
  const afterConflict = confirmButtonState(conflict);
  assert.equal(afterConflict.disabled, false);
  assert.deepEqual(afterConflict.blockers, []);
  assert.equal(afterConflict.label, 'Confirm these figures');

  const invalid = {
    labelled: [{ start: 0, text: '$500', role: 'advance', accepted: true }],
    fields: { conflicts: [] },
    input: { ...readyInput, count: 1.5 },
  };
  const bad = confirmButtonState(invalid);
  assert.equal(bad.disabled, true);
  assert.match(bad.blockers.join(' '), /whole number/);
  assert.match(bad.blockText, /whole number/);
  invalid.input.count = 1;
  markAllReviewed(invalid);
  const fixed = confirmButtonState(invalid);
  assert.equal(fixed.disabled, false);
  assert.deepEqual(fixed.blockers, []);
});

// Round 4: scenarios that never mix cash, repayment and cost across add-on assumptions.
test('payday $500 repaid at $570 with an uncertain $10 up-front add-on gives two consistent scenarios', () => {
  const r = compute({ advance: 500, payment: 570, count: 1, frequency: 'single', termDays: 14, product: 'payday', fundingStart: '2027-01-04', assumeNew: true,
    charges: [{ kind: 'addon', amount: 10, timing: 'upfront', required: null, name: 'Membership' }] });
  assert.deepEqual([r.scenarios.without.cash, r.scenarios.without.repaid, r.scenarios.without.cost], [500, 570, 70]);
  assert.deepEqual([r.scenarios.with.cash, r.scenarios.with.repaid, r.scenarios.with.cost], [490, 570, 80]);
  assert.equal(r.cash.without, 500);
  assert.equal(r.cash.with, 490);
});
test('a per-payment uncertain add-on changes repayment but not cash in either scenario', () => {
  const r = compute({ advance: 3000, payment: 72, count: 78, frequency: 'biweekly', product: 'instalment', fundingStart: '2026-12-15', assumeNew: true,
    charges: [{ kind: 'addon', amount: 4, timing: 'per_payment', required: null, name: 'Loan Protection Plan' }] });
  assert.deepEqual([r.scenarios.without.cash, r.scenarios.without.repaid, r.scenarios.without.cost], [3000, 5616, 2616]);
  assert.deepEqual([r.scenarios.with.cash, r.scenarios.with.repaid, r.scenarios.with.cost], [3000, 5928, 2928]);
  assert.equal(r.cash.with, null);
});
test('no uncertain add-ons means a single scenario', () => {
  const r = compute({ advance: 3000, payment: 135, count: 36, frequency: 'monthly', product: 'instalment', fundingStart: '2026-12-15', assumeNew: true,
    charges: [{ kind: 'fee', amount: 99, timing: 'upfront', required: null, name: 'Set-up fee' }] });
  assert.equal(r.scenarios.with, null);
  assert.deepEqual([r.scenarios.without.cash, r.scenarios.without.repaid, r.scenarios.without.cost], [2901, 4860, 1959]);
});
test('a charge typed in by the user is priced like a found one', () => {
  const base = { advance: 3000, payment: 135, count: 36, frequency: 'monthly', product: 'instalment', fundingStart: '2026-12-15', assumeNew: true };
  const found = compute({ ...base, charges: [{ kind: 'fee', amount: 99, timing: 'upfront', required: null, name: 'Set-up fee', span: { start: 0 } }] });
  const typed = compute({ ...base, charges: [{ kind: 'fee', amount: 99, timing: 'upfront', required: null, name: 'Missed charge', manual: true }] });
  assert.equal(typed.grid.min, found.grid.min);
  assert.equal(typed.scenarios.without.cost, found.scenarios.without.cost);
});
test('a charge with no amount blocks the result instead of counting as zero', () => {
  const r = compute({ advance: 3000, payment: 135, count: 36, frequency: 'monthly', product: 'instalment', fundingStart: '2026-12-15', assumeNew: true,
    charges: [{ kind: 'fee', amount: null, timing: 'upfront', name: 'Missed charge', manual: true }] });
  assert.equal(r.ready, false);
  assert.match(r.errors.join(' '), /Enter an amount for each charge/);
});
test('the 35% line says whether it is the base instalment or the payment counted for the APR', () => {
  const plain = compute({ advance: 3000, payment: 135, count: 36, frequency: 'monthly', product: 'instalment', fundingStart: '2026-12-15', assumeNew: true, charges: [] });
  assert.match(plain.threshold.basis, /^base instalment/);
  assert.equal(plain.threshold.baseInstalment.out, plain.threshold.out);
  const withFee = compute({ advance: 3000, payment: 135, count: 36, frequency: 'monthly', product: 'instalment', fundingStart: '2026-12-15', assumeNew: true,
    charges: [{ kind: 'fee', amount: 5, timing: 'per_payment', name: 'Admin fee' }] });
  assert.match(withFee.threshold.basis, /^total payment counted for the APR/);
  assert.equal(withFee.threshold.aprPerPaymentExtra, 5);
  assert.ok(Math.abs(withFee.threshold.baseInstalment.out - (withFee.threshold.out - 5)) < 1e-9);
  // Pricing the base instalment line plus the fee must land on 35%.
  const back = compute({ advance: 3000, payment: withFee.threshold.baseInstalment.out, count: 36, frequency: 'monthly', product: 'instalment', fundingStart: '2026-12-15', assumeNew: true,
    charges: [{ kind: 'fee', amount: 5, timing: 'per_payment', name: 'Admin fee' }] });
  assert.ok(Math.abs(back.point.out.aprs[0] - 0.35) < 1e-6);
});
