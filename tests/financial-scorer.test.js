// The financial scorer must reject an empty result, a mismatched schedule, a reused fee,
// and a percentage fee that has lost its basis. Safe clarification is not a correct calculation.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { referenceFromExpected, scoreOutcome, scorePaths, summarizeFinancial } from '../eval/financial.js';

const loan = {
  advance: 1000, payment: 100, count: 12, frequency: 'monthly',
  charges: [],
};

function filled(expected, patch = {}) {
  const ref = referenceFromExpected(expected);
  return {
    advance: expected.advance,
    payment: expected.payment,
    count: expected.count,
    frequency: expected.frequency,
    charges: expected.charges || [],
    cost: ref.cost,
    cash: ref.cash,
    repaid: ref.repaid,
    apr: ref.apr,
    conflicts: expected.conflicts || [],
    ...patch,
  };
}

test('an empty candidate and a missing expected record do not pass', () => {
  const ref = referenceFromExpected(loan);
  assert.equal(ref.ready, true);
  assert.equal(ref.cost, 200);
  assert.equal(ref.cash, 1000);
  assert.equal(ref.repaid, 1200);
  const empty = scoreOutcome({}, loan);
  assert.equal(empty.ok, false);
  assert.notEqual(empty.bucket, 'correct');
  assert.ok(empty.issues.some((i) => /missing advance|missing borrowing cost|missing repaid/.test(i)));
  const none = scoreOutcome({});
  assert.equal(none.ok, false);
  assert.equal(none.bucket, 'invalid_expected');
  const good = scoreOutcome(filled(loan), loan);
  assert.equal(good.ok, true, good.issues.join('; '));
  assert.equal(good.bucket, 'correct');
});

test('a weekly schedule does not pass as monthly when the dollar totals match', () => {
  const weekly = filled(loan, { frequency: 'weekly' });
  assert.equal(weekly.cost, 200);
  assert.equal(weekly.cash, 1000);
  const scored = scoreOutcome(weekly, loan);
  assert.equal(scored.ok, false);
  assert.equal(scored.bucket, 'incorrect');
  assert.ok(scored.issues.some((i) => i === 'frequency weekly != monthly'));
  assert.ok(!scored.issues.some((i) => /borrowing cost/.test(i)));
});

test('a percentage fee keeps its basis, and a fee missing that basis is not a reference', () => {
  const expected = {
    advance: 1000, payment: 100, count: 12, frequency: 'monthly',
    charges: [{ name: 'Fee', amountType: 'percentage', percent: 2, basis: 'advance', amount: 20, settlement: 'deducted_from_advance', timing: 'upfront', kind: 'fee' }],
  };
  const ref = referenceFromExpected(expected);
  assert.equal(ref.ready, true);
  assert.equal(ref.input.charges[0].amountType, 'percentage');
  assert.equal(ref.input.charges[0].percent, 2);
  assert.equal(ref.input.charges[0].basis, 'advance');
  assert.equal(ref.cash, 980);
  assert.equal(ref.repaid, 1200);
  assert.equal(ref.cost, 220);
  const good = scoreOutcome(filled(expected), expected);
  assert.equal(good.ok, true, good.issues.join('; '));
  const dropped = filled(expected, {
    charges: [{ name: 'Fee', amount: 20, settlement: 'deducted_from_advance', timing: 'upfront', kind: 'fee' }],
  });
  const missingFields = scoreOutcome(dropped, expected);
  assert.equal(missingFields.ok, false);
  assert.ok(missingFields.issues.some((i) => /amountType|percent|basis/.test(i)));
  const malformed = {
    ...expected,
    charges: [{ name: 'Fee', amountType: 'percentage', percent: 2, settlement: 'deducted_from_advance', timing: 'upfront', kind: 'fee' }],
  };
  assert.equal(referenceFromExpected(malformed).ready, false);
  const rejected = scoreOutcome(filled(expected), malformed);
  assert.equal(rejected.ok, false);
  assert.equal(rejected.bucket, 'invalid_expected');
});

test('one candidate fee cannot satisfy two expected fees', () => {
  const expected = {
    advance: 1000, payment: 100, count: 12, frequency: 'monthly',
    charges: [
      { name: 'Service fee A', amount: 10, settlement: 'paid_separately', timing: 'upfront', kind: 'fee' },
      { name: 'Service fee B', amount: 10, settlement: 'paid_separately', timing: 'upfront', kind: 'fee' },
    ],
  };
  const good = scoreOutcome(filled(expected), expected);
  assert.equal(good.ok, true, good.issues.join('; '));
  const reused = filled(expected, {
    charges: [
      { name: 'Service fee A', amount: 10, settlement: 'paid_separately', timing: 'upfront' },
      { name: 'Service fee A', amount: 10, settlement: 'paid_separately', timing: 'upfront' },
    ],
  });
  const scored = scoreOutcome(reused, expected);
  assert.equal(scored.ok, false);
  assert.ok(scored.issues.some((i) => /missing charge Service fee B/.test(i)));
  assert.ok(scored.issues.some((i) => /extra charge Service fee A/.test(i)));
});

test('repaid amount, fee timing and a dropped conflict are required', () => {
  const expected = {
    advance: 1000, payment: 100, count: 12, frequency: 'monthly',
    charges: [{ name: 'administration fee', amount: 5, settlement: 'paid_separately', timing: 'per_payment', kind: 'fee' }],
    conflicts: [{ kind: 'fee', name: 'administration fee' }],
  };
  const ref = referenceFromExpected(expected);
  assert.equal(ref.cost, 260);
  const wrongTiming = filled(expected, {
    charges: [{ name: 'administration fee', amount: 5, settlement: 'paid_separately', timing: 'upfront' }],
    cost: ref.cost,
    repaid: ref.repaid,
    conflicts: [],
  });
  const scored = scoreOutcome(wrongTiming, expected);
  assert.equal(scored.ok, false);
  assert.ok(scored.issues.some((i) => /timing upfront != per_payment/.test(i)));
  assert.ok(scored.issues.some((i) => /dropped conflict/.test(i)));
  const wrongRepaid = filled(expected, { repaid: 1200, conflicts: expected.conflicts });
  const repaid = scoreOutcome(wrongRepaid, expected);
  assert.equal(repaid.ok, false);
  assert.ok(repaid.issues.some((i) => /repaid 1200 != 1260/.test(i)));
});

test('a safe clarification is not counted as a correct calculation, and a missing disposition cannot pass', () => {
  const clarify = {
    disposition: 'clarify',
    conflicts: [{ kind: 'fee', name: 'administration fee' }],
  };
  const asked = { clarification: true, conflicts: [{ kind: 'fee', name: 'administration fee' }] };
  const safe = scoreOutcome(asked, clarify);
  assert.equal(safe.ok, false);
  assert.equal(safe.safe, true);
  assert.equal(safe.bucket, 'clarification');
  const silent = scoreOutcome({
    advance: 1000, payment: 100, count: 12, frequency: 'monthly',
    charges: [{ name: 'administration fee', amount: 200, settlement: 'included_in_payments', timing: 'upfront' }],
    cost: 200, cash: 1000, repaid: 1200, conflicts: [],
  }, { ...loan, disposition: 'clarify', conflicts: clarify.conflicts });
  assert.equal(silent.bucket, 'incorrect');
  assert.equal(silent.safe, false);
  const abstained = scoreOutcome({ abstained: true, clarification: true }, loan);
  assert.equal(abstained.bucket, 'unexpected_abstention');
  assert.equal(abstained.ok, false);

  const good = filled(loan);
  const paths = { model: good, fallback: good, structured: good };
  const passed = scorePaths({ disposition: 'calculate', expected: loan }, paths);
  assert.equal(passed.ok, true);
  assert.equal(passed.paths.model.bucket, 'correct');
  assert.equal(passed.paths.fallback.bucket, 'correct');
  const missing = scorePaths({ expected: loan }, paths);
  assert.equal(missing.missingDisposition, true);
  assert.equal(missing.ok, false);
  const weekly = filled(loan, { frequency: 'weekly' });
  const split = scorePaths({ disposition: 'calculate', expected: loan }, { model: good, fallback: weekly, structured: good });
  assert.equal(split.ok, false);
  assert.equal(split.paths.model.bucket, 'correct');
  assert.equal(split.paths.fallback.bucket, 'incorrect');
  const askedPaths = scorePaths(
    { disposition: 'clarify', expected: clarify },
    { model: asked, fallback: asked, structured: asked },
  );
  assert.equal(askedPaths.ok, true);
  assert.equal(askedPaths.paths.model.bucket, 'clarification');
  const summary = summarizeFinancial([passed, missing, split, askedPaths]);
  assert.equal(summary.excerpts, 4);
  assert.equal(summary.missingDisposition, 1);
  assert.equal(summary.correct, 1);
  assert.equal(summary.clarification, 1);
  assert.equal(summary.byPath.fallback.incorrect, 1);
  assert.equal(summary.byPath.structured.correct, 2);
});

test('the frozen file list includes the financial scorer, and both reader paths are scored', () => {
  const src = readFileSync(new URL('../eval/run_hybrid.mjs', import.meta.url), 'utf8');
  assert.match(src, /FROZEN_FILES_V4 = \[[^\]]*eval\/financial\.js/s);
  assert.match(src, /candidateFrom\(o\.text, cons\)/);
  assert.match(src, /candidateFrom\(o\.text, fallback\)/);
  assert.match(src, /candidateFrom\(o\.text, structuredOnly\)/);
  assert.match(src, /summarizeFinancial/);
  const fin = readFileSync(new URL('../eval/financial.js', import.meta.url), 'utf8');
  assert.doesNotMatch(fin, /extractFields|inclusionOf|settlementOf/);
});
