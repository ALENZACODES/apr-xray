// Financial reference for a frozen test. Dollars come from the labelled inputs through the
// calculation engine. This file does not read settlement with the parser under test.
import { createHash } from 'node:crypto';
import { compute } from '../src/ui/compute.js';

export function hashText(s) {
  return createHash('sha256').update(s).digest('hex');
}

export function labelHash(text, label) {
  return hashText(`${text}\n${JSON.stringify(label)}`);
}

/** Build the reference result from canonical inputs. `expected.charges[].settlement` is the label, not a parse. */
export function referenceFromExpected(expected, fundingStart = '2026-12-05') {
  if (!expected || expected.abstain) return { abstain: true, cost: null, cash: null, repaid: null, ready: false };
  const input = {
    advance: expected.advance,
    payment: expected.payment,
    count: expected.count,
    frequency: expected.frequency,
    termDays: expected.termDays ?? null,
    product: expected.product || 'instalment',
    charges: (expected.charges || []).map((c) => ({
      kind: c.kind || 'fee',
      amount: c.amount,
      timing: c.timing || 'upfront',
      settlement: c.settlement,
      required: c.required ?? null,
      name: c.name || 'Charge',
    })),
    fundingStart: expected.fundingStart || fundingStart,
    assumeNew: true,
    conditions: {},
    unsupported: expected.unsupported || [],
    shapeOk: expected.unsupported?.length ? null : true,
  };
  let result;
  try { result = compute(input); } catch { return { abstain: false, ready: false, cost: null, cash: null, repaid: null, input }; }
  return {
    abstain: false,
    ready: !!result.ready,
    input,
    cost: result.ready ? result.scenarios.without.cost : null,
    cash: result.ready ? result.scenarios.without.cash : null,
    repaid: result.ready ? result.scenarios.without.repaid : null,
  };
}

function sameCharge(got, want) {
  if (got.amount !== want.amount) return false;
  if (!want.name || !got.name) return true;
  const head = String(want.name).toLowerCase().split(/\s+/)[0];
  return String(got.name).toLowerCase().includes(head);
}

/**
 * Score one candidate read against labelled inputs.
 * candidate: { charges: [{name, amount, settlement, timing}], cost, cash, conflicts: [{kind, name}], abstained }
 * expected: the ground-truth object (advance, payment, count, frequency, charges, conflicts, abstain, unsupported).
 */
export function scoreOutcome(candidate, expected) {
  const ref = referenceFromExpected(expected);
  if (expected?.abstain || (expected?.unsupported || []).length) {
    return { abstain: true, ok: !!candidate?.abstained, issues: candidate?.abstained ? [] : ['expected abstention was calculated'], reference: ref };
  }
  const issues = [];
  const want = expected?.charges || [];
  const got = candidate?.charges || [];
  if (got.length < want.length) issues.push('omitted charge');
  if (got.length > want.length) issues.push('duplicated or extra charge');
  for (const c of want) {
    const hit = got.find((g) => sameCharge(g, c));
    if (!hit) { issues.push(`missing charge ${c.amount}`); continue; }
    if (hit.settlement !== c.settlement) issues.push(`settlement ${hit.settlement} != ${c.settlement}`);
    if (c.timing && hit.timing && hit.timing !== c.timing) issues.push(`timing ${hit.timing} != ${c.timing}`);
  }
  if (candidate?.cost != null && ref.cost != null && Math.abs(candidate.cost - ref.cost) > 0.02) issues.push(`borrowing cost ${candidate.cost} != ${ref.cost}`);
  if (candidate?.cash != null && ref.cash != null && Math.abs(candidate.cash - ref.cash) > 0.02) issues.push(`cash ${candidate.cash} != ${ref.cash}`);
  for (const k of expected?.conflicts || []) {
    const present = (candidate?.conflicts || []).some((c) => c.kind === k.kind && String(c.name || '').toLowerCase() === String(k.name || '').toLowerCase());
    if (!present) issues.push(`dropped conflict ${k.name || k.kind}`);
  }
  return { abstain: false, ok: issues.length === 0, issues, reference: { cost: ref.cost, cash: ref.cash, repaid: ref.repaid } };
}
