// Round 7: separately paid fees, percentage fees, net proceeds, product ranges, totals, payment-count spelling,
// payday wording, the conservative default, stated-total conflicts and the sample funding date.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findNumbers } from '../src/reader/find.js';
import { hybridLabel, conservativeDecide, decide, singlePayment } from '../src/reader/hybrid.js';
import { extractFields, checkStatedTotals } from '../src/ui/extract.js';
import { compute } from '../src/ui/compute.js';
import { confirmationBlockers, markAllReviewed, totalsSig, tryConfirm, confirmButtonState, confirmationStatus, CONFLICT_STATUS, reviewItems } from '../src/ui/confirm.js';
import { buildReport } from '../src/ui/report.js';
import { SAMPLES, SAMPLE_FUNDING } from '../src/ui/samples.js';

const fakeModel = (text, labels) => findNumbers(text).map((s) => ({ ...s, ...(labels[s.text] || { role: 'other', confidence: 0.9 }) }));
const pick = (out, t) => out.find((s) => s.text === t);

// The same steps the app takes after Read: label, extract fields, build the input.
async function offerFrom(text, { settlement, fundingStart = '2026-12-15' } = {}) {
  const labelled = await hybridLabel(text, findNumbers(text), null, null);
  const f = extractFields(text, labelled);
  const input = {
    advance: f.advance?.value ?? null, payment: f.payment?.value ?? null, count: f.count?.value ?? null, frequency: f.frequency,
    termDays: f.termDays?.value ?? null, product: f.product, fundingStart, assumeNew: true, conditions: {},
    charges: f.charges.map((c) => ({ ...c, settlement: settlement ?? c.settlement })), unsupported: f.unsupported, shapeOk: null,
  };
  return { id: 'A', text, labelled, fields: f, input, reviewed: {} };
}

const SEPARATE = 'Borrow $1,000. Make 12 monthly payments of $100. Total of payments: $1,200. An application fee of $200 is paid separately at signing.';
const INCLUDED = 'Borrow $1,000. Make 12 monthly payments of $100. Total of payments: $1,200, which includes a $200 administration fee.';

test('R7 1A: a $200 fee paid separately is a charge, not a cost inside the $1,200 (borrowing cost $400)', async () => {
  const o = await offerFrom(SEPARATE);
  assert.equal(o.fields.included.length, 0, 'not treated as already inside the repayment');
  assert.equal(o.fields.charges.length, 1);
  assert.equal(o.fields.charges[0].amount, 200);
  assert.equal(o.fields.charges[0].settlement, 'paid_separately');
  const r = compute(o.input);
  assert.equal(r.ready, true);
  assert.equal(r.scenarios.without.cost, 400);
  // The old hybrid policy uses the same document check, so it no longer suppresses the fee either.
  const legacy = decide(SEPARATE, findNumbers(SEPARATE), null);
  assert.notEqual(pick(legacy, '$200').source, 'document');
});

test('R7 1A pair: the same arithmetic with explicit "includes" wording keeps the cost inside the repayment ($200)', async () => {
  const o = await offerFrom(INCLUDED);
  assert.equal(o.fields.charges.length, 0);
  assert.equal(o.fields.included.length, 1);
  assert.equal(compute(o.input).scenarios.without.cost, 200);
  // Leaving a fee out is a decision the user reviews.
  assert.ok(reviewItems(o).some((x) => /already inside the repayment/.test(x.label)));
});

test('R7 1A: matching arithmetic with no wording keeps the fee and asks how it is paid', async () => {
  const t = 'Borrow $1,000. Make 12 monthly payments of $100. Total of payments: $1,200. Application fee: $200.';
  const o = await offerFrom(t);
  assert.equal(o.fields.charges.length, 1);
  assert.equal(o.fields.charges[0].settlement, 'unknown');
  assert.match(pick(o.labelled, '$200').reason, /does not say this fee is included/);
  markAllReviewed(o);
  assert.ok(confirmationBlockers(o).some((b) => /Say how the/.test(b)));
});

test('R7 1B: percentage origination fees stay fees on both sides of the wording', async () => {
  for (const [t, p] of [
    ['Loan amount $5,000 with a 6% origination fee, interest rate 19.99%, 36 monthly payments of $195.', 6],
    ['Origination fee: 5%, interest rate 12%. Loan amount $10,000.', 5],
    ['An origination fee of 4.75% applies. Annual interest rate 9.5%.', 4.75],
  ]) {
    const o = await offerFrom(t);
    const fee = o.fields.charges.find((c) => c.amountType === 'percentage');
    assert.ok(fee, t);
    assert.equal(fee.percent, p);
    assert.equal(fee.basis, 'unknown', 'the percentage is kept until the user says what it is charged on');
    assert.ok(!o.labelled.some((s) => s.value === p && s.role === 'rate'), t);
  }
});

test('R7 1B: "you will receive" is cash received, not the amount borrowed, and is cross-checked', async () => {
  const t = 'You borrow $2,000 and you will receive $1,900 after the $100 fee is deducted. 24 monthly payments of $110.';
  const o = await offerFrom(t);
  assert.equal(pick(o.labelled, '$1,900').semantic, 'net_proceeds');
  assert.equal(o.input.advance, 2000);
  const ok = checkStatedTotals(o.input, o.fields.stated).find((x) => x.kind === 'proceeds');
  assert.equal(ok.ok, true);
  // Remove the deducted fee and the stated cash no longer matches: confirmation is blocked.
  const missing = { ...o, input: { ...o.input, charges: [] } };
  assert.equal(checkStatedTotals(missing.input, o.fields.stated).find((x) => x.kind === 'proceeds').ok, false);
  markAllReviewed(missing);
  assert.ok(confirmationBlockers(missing).some((b) => /stated total/.test(b)));
  const alone = await offerFrom('You will receive $950 in your account. 12 monthly payments of $95.');
  assert.equal(alone.input.advance, null, 'net proceeds never fill the amount borrowed');
});

test('R7 1B: rate, term and amount ranges are not filled as this loan', async () => {
  const o = await offerFrom('Rates from 9.99% to 46.96%. Terms from 24 to 84 months. Borrow $500 to $15,000. Loans between $1,000 and $5,000.');
  assert.equal(o.input.advance, null);
  assert.equal(o.input.count, null);
  assert.equal(o.input.termDays, null);
  assert.ok(o.labelled.every((s) => s.role === 'other' && s.semantic === 'product_range'), JSON.stringify(o.labelled.map((s) => [s.text, s.role, s.semantic])));
  // A representative example after the range is still read within its own wording.
  const ex = await offerFrom('Terms from 24 to 84 months. Example: borrow $5,000, 36 monthly payments of $180.');
  assert.equal(ex.input.advance, 5000);
  assert.equal(ex.input.count, 36);
});

test('R7 1B: plural "total repayments" and "total payments" are totals, not instalments', async () => {
  const o = await offerFrom('Borrow $2,000. Total repayments of $2,640 over 24 monthly installments of $110.');
  assert.equal(o.input.payment, 110);
  assert.equal(o.input.count, 24);
  assert.equal(o.fields.stated.repay.value, 2640);
  const o2 = await offerFrom('Borrow $1,500. Total payments: $1,980. 18 monthly payments of $110.');
  assert.equal(o2.input.payment, 110);
  assert.equal(o2.fields.stated.repay.value, 1980);
});

test('R7 1B: US "installments" keeps the payment count; "payday" alone is not one repayment', async () => {
  const o = await offerFrom('Payday loan: borrow $300, 6 biweekly installments of $60.');
  assert.equal(o.input.count, 6);
  assert.equal(o.input.frequency, 'biweekly');
  assert.equal(singlePayment('Payday loan. Borrow $300. Repay $345.'), false);
  assert.equal(singlePayment('Borrow $300 and repay $345 on your next payday.'), true);
  assert.equal(singlePayment('Borrow $300 for 14 days and repay $345.'), true);
});

test('R7 2: conservative default: a model suggestion never enters the calculation without a click', () => {
  const t = '$3,000. 36 monthly payments of $135.';
  const model = fakeModel(t, { '$3,000': { role: 'advance', confidence: 0.99 }, 36: { role: 'count', confidence: 0.99 }, '$135': { role: 'payment', confidence: 0.99 } });
  const out = conservativeDecide(t, findNumbers(t), model);
  const adv = pick(out, '$3,000');
  assert.equal(adv.accepted, false);
  assert.equal(adv.source, 'suggestion');
  assert.equal(adv.suggested, 'advance');
  assert.equal(adv.readings.model.role, 'advance', 'the suggestion stays visible');
  assert.equal(extractFields(t, out).advance, null);
  // Explicit wording fills on its own, even when a reader disagrees with it.
  const pay = pick(conservativeDecide(t, findNumbers(t), fakeModel(t, { '$135': { role: 'fee', confidence: 0.99 } })), '$135');
  assert.equal(pay.role, 'payment');
  assert.equal(pay.accepted, true);
  // The app's read uses the conservative policy unless the old hybrid is asked for.
  assert.equal(conservativeDecide.length, 3);
});

test('R7 3: a stated-total mismatch can only be kept as "User-selected figures; stated total still conflicts"', () => {
  const offer = {
    id: 'A', text: '', labelled: [], fields: { conflicts: [], stated: { repay: { value: 1300 } }, included: [] },
    input: { advance: 1000, payment: 100, count: 12, frequency: 'monthly', product: 'instalment', charges: [], fundingStart: '2026-12-15', assumeNew: true, conditions: {} },
  };
  markAllReviewed(offer);
  assert.equal(tryConfirm(offer).confirmed, false);
  offer.input.totalsAck = totalsSig(checkStatedTotals(offer.input, offer.fields.stated));
  const ui = confirmButtonState(offer);
  assert.equal(ui.conflict, true);
  assert.match(ui.label, /stated total still conflicts/);
  const res = tryConfirm(offer);
  assert.equal(res.confirmed, true);
  assert.equal(res.conflict, true);
  assert.equal(confirmationStatus(offer), 'conflict', 'never an ordinary confirmation');
  offer.result = compute(offer.input);
  const report = buildReport([offer], { mask: true, includeText: false });
  assert.ok(report.includes(CONFLICT_STATUS), 'the conflict is kept in the report');
  // Fixing the figures turns it into an ordinary confirmation.
  offer.input.payment = 1300 / 12;
  markAllReviewed(offer);
  tryConfirm(offer);
  assert.equal(confirmationStatus(offer), 'confirmed');
});

test('R7 5: the fictional samples reproduce their documented funding date and figures', async () => {
  assert.equal(SAMPLE_FUNDING, '2026-12-15');
  const b = await offerFrom(SAMPLES.B, { fundingStart: SAMPLE_FUNDING });
  assert.equal(b.input.advance, 3000);
  assert.equal(b.input.payment, 135);
  assert.equal(b.input.count, 36);
  assert.equal(b.fields.charges[0].amount, 99);
  assert.equal(b.fields.charges[0].settlement, 'deducted_from_advance');
  const withFee = compute(b.input);
  const noFee = compute({ ...b.input, charges: [] });
  assert.equal(noFee.fmt(noFee.point.out.aprs[0]), '34.56%');
  assert.equal(withFee.fmt(withFee.point.out.aprs[0]), '37.26%');
  const a = await offerFrom(SAMPLES.A, { fundingStart: SAMPLE_FUNDING });
  assert.equal(a.input.advance, 3000);
  assert.equal(a.input.count, 78);
  assert.equal(a.fields.charges[0].amount, 4);
  assert.equal(a.fields.charges[0].timing, 'per_payment');
});
