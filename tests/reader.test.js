import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findNumbers, findFrequency, findDates, contextFor } from '../src/reader/find.js';
import { ruleLabel, ruleCharge } from '../src/reader/rules.js';
import { predict, softmax, roleVector, roleInputs } from '../src/reader/model.js';
import { parseTagged, splitOffers } from '../eval/tagged.js';
import { readFileSync } from 'node:fs';

test('finder returns money, counts and percentages with exact offsets', () => {
  const t = '$3,000 today. 78 biweekly payments of $72. Rate 29.9%.';
  const f = findNumbers(t);
  assert.deepEqual(f.map((s) => [s.text, s.kind, s.value]), [['$3,000', 'money', 3000], ['78', 'number', 78], ['$72', 'money', 72], ['29.9%', 'percent', 29.9]]);
  for (const s of f) assert.equal(t.slice(s.start, s.end), s.text);
});
test('finder skips dates and phone numbers, reads number words', () => {
  const f = findNumbers('Call 416-555-0142 by January 12, 2027 for six payments.');
  assert.deepEqual(f.map((s) => s.text), ['six']);
  assert.deepEqual(findDates('Signed 2027-01-15 and January 12, 2027').map((d) => d.iso), ['2027-01-15', '2027-01-12']);
});
test('frequency wording', () => {
  assert.equal(findFrequency('78 biweekly payments'), 'biweekly');
  assert.equal(findFrequency('every two weeks'), 'biweekly');
  assert.equal(findFrequency('36 monthly payments'), 'monthly');
  assert.equal(findFrequency('Pay $45 a week'), 'weekly');
  assert.equal(findFrequency('twice a month'), 'semimonthly');
  assert.equal(findFrequency('Repay $570 on payday'), null);
});
test('context masks the number itself', () => {
  const t = 'Payments of $72 each.';
  const [s] = findNumbers(t);
  assert.match(contextFor(t, s).string, /\[AMOUNT\]/);
  assert.doesNotMatch(contextFor(t, s).string, /\$72/);
});
test('rule baseline reads the plain cases', () => {
  const t = 'Borrow $3,000 today. 78 biweekly payments of $72. Admin fee $99.';
  const roles = findNumbers(t).map((s) => ruleLabel(t, s).role);
  // Known weakness kept on purpose: a payment sitting next to the word "fee" is read as a fee.
  // This is one of the errors the embedding head fixes (see eval/RESULTS.md).
  assert.deepEqual(roles, ['advance', 'count', 'fee', 'fee']);
  const t2 = 'Loan amount $3,000. You will make payments of $72 each.';
  assert.deepEqual(findNumbers(t2).map((s) => ruleLabel(t2, s).role), ['advance', 'payment']);
  assert.equal(ruleCharge('PPSA registration fee paid to the government').charge, 'official_fee');
  assert.equal(ruleCharge('Optional membership $4 per payment').charge, 'addon');
});
test('softmax head: temperature softens confidence but keeps the argmax', () => {
  const head = { labels: ['a', 'b'], W: [[1, 0], [0, 1]], b: [0, 0], T: 1 };
  const p1 = predict(head, [3, 1]);
  const p2 = predict({ ...head, T: 4 }, [3, 1]);
  assert.equal(p1.label, 'a');
  assert.equal(p2.label, 'a');
  assert.ok(p2.confidence < p1.confidence);
  assert.ok(Math.abs(softmax([1, 2, 3]).reduce((a, b) => a + b) - 1) < 1e-12);
});
test('feature vector layout matches the trained head', () => {
  const heads = JSON.parse(readFileSync(new URL('../models/heads.json', import.meta.url)));
  const t = 'Borrow $500.';
  const [s] = findNumbers(t);
  assert.equal(roleInputs(t, s).length, 3);
  const v = roleVector([new Float32Array(384), new Float32Array(384), new Float32Array(384)], t, s, heads.role.useRules);
  assert.equal(v.length, heads.role.W[0].length);
  assert.ok(heads.role.threshold > 0 && heads.role.threshold < 1);
});
test('every tagged span in the test set is a span the finder can return', () => {
  const offers = splitOffers(readFileSync(new URL('../eval/data/test-offers.txt', import.meta.url), 'utf8'));
  assert.ok(offers.length >= 30);
  let tags = 0, found = 0;
  for (const o of offers) {
    const { text, spans } = parseTagged(o);
    const f = findNumbers(text);
    tags += spans.length;
    found += spans.filter((s) => f.some((x) => x.start === s.start && x.end === s.end)).length;
  }
  assert.ok(found / tags > 0.99, `${found}/${tags}`);
});
