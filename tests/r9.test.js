// Round 9: "including tax" is not "included in the payments", and a chosen fee
// interpretation keeps the source conflict instead of becoming an ordinary confirmation.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { findNumbers } from '../src/reader/find.js';
import { hybridLabel } from '../src/reader/hybrid.js';
import { extractFields, inclusionOf, settlementOf } from '../src/ui/extract.js';
import { compute } from '../src/ui/compute.js';
import { confirmationBlockers, markAllReviewed, tryConfirm, confirmationStatus, feeConflictSig, FEE_CONFLICT_STATUS } from '../src/ui/confirm.js';
import { buildReport } from '../src/ui/report.js';
import { comparisonHtml } from '../src/ui/compare.js';
import { referenceFromExpected, scoreOutcome } from '../eval/financial.js';
import { shouldCacheModel, createModelGate } from '../src/ui/model-cache.js';
import { modelSuggestion, modelScoreDetail, separateChargeNote } from '../src/ui/wording.js';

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

const TAX = 'Borrow $1,000. Make 12 monthly payments of $100. A $200 administration fee, including tax, is paid at signing.';

test('R9: "including tax" paid at signing is a separate fee and the borrowing cost is $400', async () => {
  assert.equal(inclusionOf(TAX, at(TAX, '$200')), null);
  assert.equal(settlementOf(TAX, at(TAX, '$200')), 'paid_separately');
  const o = await offerFrom(TAX);
  assert.equal(o.fields.included.length, 0);
  assert.equal(o.fields.charges.length, 1);
  assert.equal(o.fields.charges[0].amount, 200);
  assert.equal(o.fields.charges[0].settlement, 'paid_separately');
  assert.notEqual(o.fields.charges[0].textSays, 'included');
  assert.equal(compute(o.input).scenarios.without.cost, 400);
  markAllReviewed(o);
  const res = tryConfirm(o);
  assert.equal(res.confirmed, true);
  assert.equal(confirmationStatus(o), 'confirmed');
  o.result = compute(o.input);
  const report = buildReport([o], { mask: true, includeText: false });
  assert.match(report, /Confirmation status: Confirmed by you\./);
  assert.match(report, /\$400/);
});

test('R9: inclusion connects a fee to the payments, and composition does not settle it', () => {
  const inside = 'Borrow $1,000. Payments include the $200 administration fee. Make 12 monthly payments of $100.';
  assert.equal(inclusionOf(inside, at(inside, '$200')), 'included');
  assert.equal(settlementOf(inside, at(inside, '$200')), 'included_in_payments');
  const passive = 'Borrow $1,000. The $200 administration fee is included in the payments. Make 12 monthly payments of $100.';
  assert.equal(settlementOf(passive, at(passive, '$200')), 'included_in_payments');
  const parts = 'Borrow $1,000. Make 12 monthly payments of $100. The $200 administration fee includes document preparation.';
  assert.equal(inclusionOf(parts, at(parts, '$200')), null);
  assert.equal(settlementOf(parts, at(parts, '$200')), 'unknown');
  const excl = 'Borrow $1,000. Make 12 monthly payments of $100. Payments exclude the $200 administration fee.';
  assert.equal(inclusionOf(excl, at(excl, '$200')), 'excluded');
  assert.equal(settlementOf(excl, at(excl, '$200')), 'unknown');
});

test('R9: a later sentence about the same fee is kept, and an ambiguous "the fee" is not', () => {
  const later = 'Borrow $1,000. Make 12 monthly payments of $100. A $200 administration fee, including tax, is paid at signing. The administration fee is included in the payments.';
  assert.equal(inclusionOf(later, at(later, '$200')), 'conflict');
  assert.equal(settlementOf(later, at(later, '$200')), 'unknown');
  const vague = 'Borrow $1,000. A $200 administration fee is paid at signing, and a $50 service fee is paid at signing. The fee is included in the payments. Make 12 monthly payments of $100.';
  assert.equal(settlementOf(vague, at(vague, '$200')), 'paid_separately');
  assert.notEqual(inclusionOf(vague, at(vague, '$200')), 'conflict');
});

test('R9: choosing a settlement does not erase a contradictory fee, and the conflict stays on the result, comparison and report', async () => {
  const t = 'Borrow $1,000. Make 12 monthly payments of $100. Total of payments: $1,200, which includes a $200 administration fee, though the fee is not included in the payments.';
  const o = await offerFrom(t);
  assert.equal(o.fields.charges[0].textSays, 'conflict');
  assert.equal(o.fields.charges[0].settlement, 'unknown');
  const quotes = (o.fields.charges[0].assertions || []).map((a) => a.relation);
  assert.ok(quotes.includes('included') && quotes.includes('excluded'));
  o.input.charges[0].settlement = 'paid_separately';
  markAllReviewed(o);
  assert.equal(tryConfirm(o).confirmed, false);
  assert.ok(confirmationBlockers(o).some((b) => /fee wording still conflicts/i.test(b)));
  assert.notEqual(confirmationStatus(o), 'confirmed');
  o.input.feeConflictAck = feeConflictSig(o.input.charges);
  const res = tryConfirm(o);
  assert.equal(res.confirmed, true);
  assert.equal(confirmationStatus(o), 'fee-conflict');
  o.result = compute(o.input);
  assert.equal(o.result.scenarios.without.cost, 400);
  const report = buildReport([o], { mask: true, includeText: false });
  assert.match(report, new RegExp(FEE_CONFLICT_STATUS.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.match(report, /includes a \$200 administration fee/i);
  assert.match(report, /not included/i);
  assert.doesNotMatch(report, /Confirmation status: Confirmed by you/);
  const other = {
    id: 'B', input: { confirmed: true, charges: [] }, reviewed: {},
    result: { ready: true, scenarios: { without: { cash: 3000, repaid: 4860, cost: 1959 }, with: null }, point: { out: { aprs: [0.3456] }, in: null }, gridText: 'Below 35% in every scenario tested', fmt: (v) => `${(v * 100).toFixed(2)}%` },
  };
  other.input.confirmed = true;
  const html = comparisonHtml(o, other);
  assert.match(html, /add-ons left out/i);
  assert.match(html, new RegExp(FEE_CONFLICT_STATUS.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.match(html, /\$400/);
});

test('R9: an included fee is described as already counted, not as no fee found', () => {
  const note = separateChargeNote([], [{ name: 'Administration fee', amount: 200 }]);
  assert.match(note, /already counted in the payments/i);
  assert.doesNotMatch(note, /No fee or add-on was found/);
  assert.match(separateChargeNote([], []), /No fee or add-on was found/);
});

test('R9: the main suggestion line does not advertise a confidence score', () => {
  const line = modelSuggestion('Amount advanced');
  assert.equal(line, 'Model suggestion: Amount advanced. Check the source before choosing.');
  assert.doesNotMatch(line, /confidence score/i);
  const detail = modelScoreDetail('99%');
  assert.match(detail, /99%/);
  assert.match(detail, /not a measure of how often the label is right/i);
  const app = readFileSync(new URL('../src/ui/app.js', import.meta.url), 'utf8');
  assert.doesNotMatch(app, /AI confidence score/);
});

test('R9: the financial reference is the labelled inputs, not the parser under test', () => {
  const expected = {
    advance: 1000, payment: 100, count: 12, frequency: 'monthly',
    charges: [{ name: 'administration fee', amount: 200, settlement: 'paid_separately', timing: 'upfront', kind: 'fee' }],
    conflicts: [{ kind: 'fee', name: 'administration fee' }],
  };
  const ref = referenceFromExpected(expected, '2026-12-15');
  assert.equal(ref.cost, 400);
  const wrong = scoreOutcome({
    advance: 1000, payment: 100, count: 12, frequency: 'monthly',
    charges: [{ name: 'administration fee', amount: 200, settlement: 'included_in_payments', timing: 'upfront' }],
    cost: 200, cash: 1000, conflicts: [],
  }, expected);
  assert.equal(wrong.ok, false);
  assert.equal(wrong.reference.cost, 400);
  assert.ok(wrong.issues.some((i) => /settlement|borrowing cost|dropped conflict/.test(i)));
  const src = readFileSync(new URL('../eval/financial.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /extractFields|inclusionOf|settlementOf/);
});

test('R9: a failed model load does not block caching after a later success', async () => {
  assert.equal(shouldCacheModel(true), true);
  const gate = createModelGate();
  const waiting = gate.ready(() => false);
  gate.finish(false);
  assert.equal(await waiting, false);
  assert.equal(await gate.ready(() => true), true, 'a model that is loaded now is cached even though the earlier attempt failed');
  const app = readFileSync(new URL('../src/ui/app.js', import.meta.url), 'utf8');
  assert.match(app, /modelGate\.ready\(\(\) => !!state\.model\)/);
  assert.doesNotMatch(app, /await modelDone && state\.model/);
});
