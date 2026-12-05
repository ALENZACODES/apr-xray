// Checks every golden vector against the JavaScript engine.
// The expected values come from tests/golden_vectors.json, which must not change.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { evaluate } from '../src/engine/apr.js';

const here = dirname(fileURLToPath(import.meta.url));
const { vectors } = JSON.parse(readFileSync(join(here, 'golden_vectors.json'), 'utf8'));
const TOL_PP = 1e-4;

for (const v of vectors) {
  test(`${v.id}: ${v.description}`, () => {
    const r = evaluate(v);
    assert.equal(r.verdict, v.expected_verdict, `verdict for ${v.id}`);
    if (v.expected_verdict === 'multiple') {
      // Status and rate list, not a verdict. The rates must match the expected list in order.
      assert.equal(r.status, 'multiple');
    }
    assert.equal(r.aprs.length, v.expected_apr_pct.length, `number of rates for ${v.id}`);
    v.expected_apr_pct.forEach((expected, k) => {
      const got = r.aprs[k] * 100;
      assert.ok(Math.abs(got - expected) < TOL_PP, `${v.id} rate ${k}: got ${got}, expected ${expected}`);
    });
  });
}

test('G29 reports two rates with status multiple and no verdict', () => {
  const v = vectors.find((x) => x.id === 'G29');
  const r = evaluate(v);
  assert.equal(r.status, 'multiple');
  assert.equal(r.verdict, 'multiple');
  assert.equal(r.aprs.length, 2);
  assert.ok(Math.abs(r.aprs[0] * 100 - 9.569) < TOL_PP);
  assert.ok(Math.abs(r.aprs[1] * 100 - 18.3714) < TOL_PP);
});
