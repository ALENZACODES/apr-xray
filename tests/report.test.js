import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildReport } from '../src/ui/report.js';
import { compute } from '../src/ui/compute.js';

const offer = (charges, confirmed) => {
  const input = { advance: 3000, payment: 72, count: 78, frequency: 'biweekly', product: 'instalment', fundingStart: '2026-12-15', assumeNew: true, charges, confirmed };
  return { id: 'A', text: 'Hi Sam Patel, account number 88213377. $3,000 today.', input, fields: {}, result: compute(input) };
};

test('the report masks personal details in charge names too', () => {
  const h = buildReport([offer([{ kind: 'addon', amount: 4, timing: 'per_payment', required: null, name: 'Plan for account 88213377' }], true)], { mask: true });
  assert.doesNotMatch(h, /88213377/);
  assert.match(h, /\[number\]/);
});
test('the report states confirmation status, funding assumptions and charge treatment', () => {
  const h = buildReport([offer([{ kind: 'addon', amount: 4, timing: 'per_payment', required: null, name: 'Loan Protection Plan' }], false)], { mask: true });
  assert.match(h, /Confirmation status: Provisional/);
  assert.match(h, /Funding assumptions:.*2026-12-15/);
  assert.match(h, /Not known whether required/);
  assert.match(h, /\$5,616.*\$5,928/s);
  const c = buildReport([offer([], true)], { mask: true });
  assert.match(c, /Confirmation status: Confirmed/);
});
test('a charge the user added is marked as added in the report', () => {
  const h = buildReport([offer([{ kind: 'fee', amount: 25, timing: 'upfront', name: 'Courier fee', manual: true }], true)], { mask: true });
  assert.match(h, /Courier fee \(added by the user\)/);
});
