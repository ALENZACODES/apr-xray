// Round 10: an unnamed "$200 fee" keeps a later contradictory sentence about "the fee",
// but only when the offer names no other fee.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findNumbers } from '../src/reader/find.js';
import { inclusionOf, settlementOf } from '../src/ui/extract.js';

const at = (text, t) => findNumbers(text).find((s) => s.text === t);
const BASE = 'Borrow $1,000. Make 12 monthly payments of $100. ';

test('R10: an unnamed fee that is included in one sentence and excluded in the next is a conflict', () => {
  const t = BASE + 'The $200 fee is included in the payments. The fee is not included in the payments.';
  assert.equal(inclusionOf(t, at(t, '$200')), 'conflict');
  assert.equal(settlementOf(t, at(t, '$200')), 'unknown');
});

test('R10: "this fee is paid at signing" after an inclusion statement is a conflict', () => {
  const t = BASE + 'A $200 fee is included in the payments. This fee is paid at signing.';
  assert.equal(inclusionOf(t, at(t, '$200')), 'conflict');
  assert.equal(settlementOf(t, at(t, '$200')), 'unknown');
});

test('R10: an unnamed fee does not borrow a sentence when the offer also names another fee', () => {
  const t = BASE + 'A $200 fee is paid at signing. A $50 service fee applies. The fee is included in the payments.';
  assert.notEqual(inclusionOf(t, at(t, '$200')), 'conflict');
  assert.equal(settlementOf(t, at(t, '$200')), 'paid_separately');
});

test('R10: the R9 relationship table still holds for unnamed fees', () => {
  const cases = [
    ['Payments include the $200 fee.', 'included', 'included_in_payments'],
    ['The $200 fee is included in the payments.', 'included', 'included_in_payments'],
    ['A $200 fee, including tax, is paid at signing.', null, 'paid_separately'],
    ['The $200 fee includes document preparation.', null, 'unknown'],
    ['Payments exclude the $200 fee.', 'excluded', 'unknown'],
    ['A $200 fee (HST included) is deducted from the advance.', null, 'deducted_from_advance'],
    ['A $200 fee, tax included, is paid separately.', null, 'paid_separately'],
  ];
  for (const [tail, inc, set] of cases) {
    const t = BASE + tail;
    assert.equal(inclusionOf(t, at(t, '$200')), inc, tail);
    assert.equal(settlementOf(t, at(t, '$200')), set, tail);
  }
});
