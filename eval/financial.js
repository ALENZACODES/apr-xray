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

const nearly = (a, b) => Math.abs(a - b) <= 0.02;
const round2 = (v) => Math.round(v * 100) / 100;

function normName(s) {
  return String(s || '').toLowerCase().replace(/^(?:a|an|the)\s+/, '').replace(/[^a-z0-9]+/g, ' ').trim();
}

function spanOf(c) {
  if (c?.span && c.span.start != null) return c.span.start;
  if (c?.start != null) return c.start;
  return null;
}

/** Dollar amount a labelled percentage charge should produce. Dollar charges keep their own amount. */
function labelledDollars(c, expected) {
  if (!c) return null;
  const percentage = c.amountType === 'percentage' || (c.percent != null && c.amount == null && c.amountType !== 'dollar');
  if (!percentage) return c.amount ?? null;
  if (c.basis === 'advance' && expected?.advance > 0) return round2((c.percent / 100) * expected.advance);
  if (c.basis === 'payment' && expected?.payment > 0) return round2((c.percent / 100) * expected.payment);
  if (c.basis === 'dollar') return c.dollarAmount ?? null;
  return c.amount ?? null;
}

function chargeProblems(expected) {
  const problems = [];
  for (const c of expected?.charges || []) {
    const percentage = c.amountType === 'percentage' || (c.percent != null && c.amount == null && c.amountType !== 'dollar');
    if (percentage) {
      if (c.percent == null) problems.push('invalid expected: percentage charge missing percent');
      if (!c.basis || c.basis === 'unknown') problems.push('invalid expected: percentage charge missing basis');
      if (c.basis === 'dollar' && !(c.dollarAmount >= 0)) problems.push('invalid expected: percentage charge missing dollar amount');
    } else if (c.amount == null) {
      problems.push('invalid expected: charge missing amount');
    }
    if (!c.settlement) problems.push('invalid expected: charge missing settlement');
    if (!c.timing) problems.push('invalid expected: charge missing timing');
  }
  return problems;
}

function expectedProblems(expected) {
  if (!expected || typeof expected !== 'object' || Array.isArray(expected)) return ['missing expected record'];
  if (expected.abstain || (expected.unsupported || []).length) return [];
  if (expected.disposition === 'clarify') return chargeProblems(expected);
  const problems = [];
  for (const k of ['advance', 'payment', 'count', 'frequency']) {
    if (expected[k] == null || expected[k] === '') problems.push(`invalid expected: missing ${k}`);
  }
  problems.push(...chargeProblems(expected));
  return problems;
}

/** Disposition written on the ground-truth record. A bare abstain flag counts; a complete loan does not imply one. */
export function explicitDisposition(record) {
  const d = record?.disposition || record?.expected?.disposition;
  if (d === 'calculate' || d === 'clarify' || d === 'abstain') return d;
  if (record?.expected?.abstain || (record?.expected?.unsupported || []).length) return 'abstain';
  return null;
}

function dispositionOf(expected, options) {
  const d = options?.disposition || expected?.disposition;
  if (d === 'calculate' || d === 'clarify' || d === 'abstain') return d;
  if (expected?.abstain || (expected?.unsupported || []).length) return 'abstain';
  return 'calculate';
}

/** Build the reference result from canonical inputs. `expected.charges[].settlement` is the label, not a parse. */
export function referenceFromExpected(expected, fundingStart = '2026-12-05') {
  const empty = { abstain: !!expected?.abstain, cost: null, cash: null, repaid: null, apr: null, ready: false };
  if (!expected || expected.abstain) return empty;
  if (expected.disposition === 'clarify' && !(expected.advance > 0)) return { ...empty, abstain: false };
  const input = {
    advance: expected.advance,
    payment: expected.payment,
    count: expected.count,
    frequency: expected.frequency,
    termDays: expected.termDays ?? null,
    product: expected.product || 'instalment',
    charges: (expected.charges || []).map((c) => ({
      kind: c.kind || 'fee',
      amount: c.amount ?? null,
      amountType: c.amountType || (c.percent != null ? 'percentage' : 'dollar'),
      percent: c.percent ?? null,
      basis: c.basis ?? (c.percent != null ? null : 'dollar'),
      dollarAmount: c.dollarAmount ?? null,
      timing: c.timing || (c.basis === 'payment' ? 'per_payment' : 'upfront'),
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
  try { result = compute(input); } catch { return { ...empty, abstain: false, input }; }
  const apr = result.ready ? result.point?.out?.aprs?.[0] ?? null : null;
  return {
    abstain: false,
    ready: !!result.ready,
    input,
    cost: result.ready ? result.scenarios.without.cost : null,
    cash: result.ready ? result.scenarios.without.cash : null,
    repaid: result.ready ? result.scenarios.without.repaid : null,
    apr: typeof apr === 'number' ? apr : null,
  };
}

function conflictIssues(candidate, expected) {
  const issues = [];
  const got = candidate?.conflicts || [];
  const used = new Set();
  for (const k of expected?.conflicts || []) {
    const i = got.findIndex((c, idx) => !used.has(idx) && c.kind === k.kind && normName(c.name) === normName(k.name));
    if (i < 0) issues.push(`dropped conflict ${k.name || k.kind}`);
    else used.add(i);
  }
  return issues;
}

function matchCharges(candidate, expected) {
  const issues = [];
  const want = expected?.charges || [];
  const got = candidate?.charges || [];
  const used = new Set();
  for (const c of want) {
    const ws = spanOf(c);
    const name = normName(c.name);
    const dollars = labelledDollars(c, expected);
    let idx = -1;
    if (ws != null) idx = got.findIndex((g, i) => !used.has(i) && spanOf(g) === ws);
    if (idx < 0 && name) {
      idx = got.findIndex((g, i) => !used.has(i) && normName(g.name) === name && (ws == null || spanOf(g) == null || spanOf(g) === ws));
    }
    if (idx < 0 && !name && ws == null) {
      idx = got.findIndex((g, i) => !used.has(i) && spanOf(g) == null && dollars != null && g.amount != null && nearly(g.amount, dollars)
        && (!c.settlement || g.settlement === c.settlement) && (!c.timing || g.timing === c.timing));
    }
    if (idx < 0) { issues.push(`missing charge ${c.name || c.amount}`); continue; }
    used.add(idx);
    const hit = got[idx];
    if (c.settlement && hit.settlement !== c.settlement) issues.push(`settlement ${hit.settlement} != ${c.settlement}`);
    if (c.timing && hit.timing !== c.timing) issues.push(`timing ${hit.timing || 'missing'} != ${c.timing}`);
    const percentage = c.amountType === 'percentage' || c.percent != null;
    if (percentage) {
      if (hit.amountType !== 'percentage') issues.push(`amountType ${hit.amountType || 'missing'} != percentage`);
      if (hit.percent !== c.percent) issues.push(`percent ${hit.percent} != ${c.percent}`);
      if (c.basis && hit.basis !== c.basis) issues.push(`basis ${hit.basis || 'missing'} != ${c.basis}`);
    }
    if (dollars != null && hit.amount != null && !nearly(hit.amount, dollars)) issues.push(`charge amount ${hit.amount} != ${dollars}`);
  }
  got.forEach((g, i) => { if (!used.has(i)) issues.push(`extra charge ${g.name || g.amount}`); });
  return issues;
}

function scheduleIssues(candidate, expected) {
  const issues = [];
  for (const k of ['advance', 'payment', 'count', 'frequency']) {
    if (expected[k] == null || expected[k] === '') continue;
    const got = candidate?.[k];
    if (got == null || got === '') { issues.push(`missing ${k}`); continue; }
    if (k === 'frequency' || k === 'count') {
      if (got !== expected[k]) issues.push(`${k} ${got} != ${expected[k]}`);
    } else if (!nearly(got, expected[k])) issues.push(`${k} ${got} != ${expected[k]}`);
  }
  return issues;
}

function resultIssues(candidate, ref) {
  const issues = [];
  if (!ref.ready) return issues;
  for (const [k, label] of [['cost', 'borrowing cost'], ['cash', 'cash'], ['repaid', 'repaid']]) {
    if (ref[k] == null) continue;
    if (candidate?.[k] == null) issues.push(`missing ${label}`);
    else if (!nearly(candidate[k], ref[k])) issues.push(`${label} ${candidate[k]} != ${ref[k]}`);
  }
  if (typeof ref.apr === 'number') {
    if (candidate?.apr == null) issues.push('missing apr');
    else if (Math.abs(candidate.apr - ref.apr) > 1e-4) issues.push(`apr ${candidate.apr} != ${ref.apr}`);
  }
  return issues;
}

function refView(ref) {
  return { cost: ref.cost, cash: ref.cash, repaid: ref.repaid, apr: ref.apr, ready: ref.ready };
}

function committed(candidate) {
  return candidate?.cost != null || candidate?.cash != null || candidate?.repaid != null;
}

/**
 * Score one candidate read against labelled inputs.
 * candidate: { advance, payment, count, frequency, charges, cost, cash, repaid, apr, conflicts, abstained, clarification }
 * expected: the ground-truth object (advance, payment, count, frequency, charges, conflicts, abstain, unsupported, disposition).
 * ok is true only for a correct automatic calculation. A safe clarification or a matched abstention is safe, and is not ok.
 */
export function scoreOutcome(candidate, expected, options = {}) {
  const problems = expectedProblems(expected);
  if (problems.length) {
    return { abstain: false, ok: false, safe: false, bucket: 'invalid_expected', issues: problems, reference: { cost: null, cash: null, repaid: null, apr: null, ready: false } };
  }
  const disposition = dispositionOf(expected, options);
  const ref = referenceFromExpected(expected);
  if (disposition === 'abstain') {
    const asked = !!(candidate?.abstained || candidate?.clarification);
    const safe = asked && !committed(candidate);
    return { abstain: true, ok: false, safe, bucket: safe ? 'abstain' : 'incorrect', issues: safe ? [] : ['expected abstention was calculated'], reference: refView(ref) };
  }
  if (disposition === 'clarify') {
    const issues = conflictIssues(candidate, expected);
    const asked = !!(candidate?.clarification || candidate?.abstained);
    if (!asked) issues.push('expected a clarification, got an automatic result');
    if (committed(candidate)) issues.push('clarification still committed a borrowing cost');
    const safe = issues.length === 0;
    return { abstain: false, ok: false, safe, bucket: safe ? 'clarification' : 'incorrect', issues, reference: refView(ref) };
  }
  if (!ref.ready) {
    return { abstain: false, ok: false, safe: false, bucket: 'invalid_expected', issues: ['invalid expected: reference is not calculable'], reference: refView(ref) };
  }
  const issues = [
    ...scheduleIssues(candidate, expected),
    ...matchCharges(candidate, expected),
    ...resultIssues(candidate, ref),
    ...conflictIssues(candidate, expected),
  ];
  const asked = !!(candidate?.clarification || candidate?.abstained);
  let bucket = 'correct';
  if (issues.length) bucket = asked && !committed(candidate) ? 'unexpected_abstention' : 'incorrect';
  return { abstain: false, ok: bucket === 'correct', safe: false, bucket, issues, reference: refView(ref) };
}

/**
 * Score the model-available path, the fallback, and the structured baseline for one excerpt.
 * An excerpt with no explicit disposition stays in the result and cannot pass.
 */
export function scorePaths(record, paths = {}) {
  const disposition = explicitDisposition(record);
  const expected = record?.expected || (disposition === 'abstain' ? { abstain: true } : undefined);
  const scored = {};
  for (const name of ['model', 'fallback', 'structured']) {
    scored[name] = scoreOutcome(paths?.[name], expected, { disposition: disposition || undefined });
  }
  const want = disposition === 'clarify' ? 'clarification' : disposition === 'abstain' ? 'abstain' : disposition === 'calculate' ? 'correct' : null;
  const aligned = !!want && scored.model.bucket === want && scored.fallback.bucket === want;
  return { ok: aligned, disposition, missingDisposition: !disposition, paths: scored };
}

/** Counts for a set of scorePaths results. Safe clarification is not added to correct automatic calculations. */
export function summarizeFinancial(entries) {
  const list = entries || [];
  const counted = list.filter((e) => !e.missingDisposition);
  const bucketCount = (path, bucket) => counted.filter((e) => e.paths?.[path]?.bucket === bucket).length;
  const both = (bucket) => counted.filter((e) => e.paths?.model?.bucket === bucket && e.paths?.fallback?.bucket === bucket).length;
  const pathNames = ['model', 'fallback', 'structured'];
  return {
    excerpts: list.length,
    missingDisposition: list.filter((e) => e.missingDisposition).length,
    correct: both('correct'),
    clarification: both('clarification'),
    abstain: both('abstain'),
    unexpectedAbstention: list.filter((e) => pathNames.slice(0, 2).some((p) => e.paths?.[p]?.bucket === 'unexpected_abstention')).length,
    incorrect: list.filter((e) => pathNames.slice(0, 2).some((p) => e.paths?.[p]?.bucket === 'incorrect')).length,
    byPath: Object.fromEntries(pathNames.map((p) => [p, {
      correct: bucketCount(p, 'correct'),
      clarification: bucketCount(p, 'clarification'),
      abstain: bucketCount(p, 'abstain'),
      unexpected_abstention: bucketCount(p, 'unexpected_abstention'),
      incorrect: bucketCount(p, 'incorrect'),
      invalid_expected: bucketCount(p, 'invalid_expected'),
    }])),
  };
}
