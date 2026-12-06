// Turns labelled spans into loan fields. Pure code: every value is a span's own number.
import { PERIODS_PER_YEAR } from '../engine/apr.js';
import { findFrequency, findNumbers } from '../reader/find.js';

const PER_RE = /^\s*(?:\)|,)?\s*(per|each|every|a|\/)\s*(payment|instal{1,2}ment|week|month|weekly|monthly|bi-?weekly|time)|^\s*(weekly|monthly|bi-?weekly)/i;

function best(spans, role) {
  return spans.filter((s) => s.role === role && s.accepted).sort((a, b) => b.confidence - a.confidence)[0] || null;
}

/** termUnit: 'days' | 'weeks' | 'months' | 'years' read right after a term span. */
function termUnit(text, s) {
  const m = text.slice(s.end, s.end + 12).match(/^\s*-?\s*(day|week|month|year)/i);
  return m ? m[1].toLowerCase() + 's' : null;
}

function accepted(spans, role) {
  return spans.filter((s) => s.role === role && s.accepted);
}

function conflicted(spans, role, keyOf = (s) => s.value) {
  const list = accepted(spans, role);
  const values = [...new Set(list.map(keyOf))];
  return values.length > 1 ? { role, spans: list, values } : null;
}

/** Normalizes a term so "2 weeks (14 days)" is one term, not a conflict. Days and weeks become days; months and years become months. */
export function termKey(text, s) {
  const unit = termUnit(text, s);
  if (unit === 'days') return `d${s.value}`;
  if (unit === 'weeks') return `d${s.value * 7}`;
  if (unit === 'months') return `m${s.value}`;
  if (unit === 'years') return `m${s.value * 12}`;
  return `x${s.value}`;
}

// Loan shapes the fixed-payment model does not represent. The app abstains on these until the user says the offer is a plain one.
const UNSUPPORTED = [
  [/\bballoon\b|\blump[- ]sum (?:final )?payment\b/i, 'a balloon or lump-sum final payment'],
  [/\binterest[- ]only\b/i, 'interest-only payments'],
  [/\b(?:variable|floating|adjustable)(?:[- ]rate| interest)\b|\bprime (?:\+|plus)/i, 'a variable interest rate'],
  [/\b(?:revolving|minimum (?:monthly )?payment)\b/i, 'revolving credit with minimum payments'],
  [/\b(?:deferred|no payments? (?:for|until)|skip a payment|payment holiday|first payment (?:is )?(?:due )?in \d+ months)\b/i, 'deferred or skipped payments'],
  [/\b(?:final|last) payment (?:of|will be|is)\b/i, 'a final payment that differs from the others'],
];
export function unsupportedShapes(text) {
  return UNSUPPORTED.filter(([re]) => re.test(text)).map(([, why]) => why);
}

// How a charge is settled. This decides whether it is added to the cash flows, already inside them, or not
// part of the scheduled cost at all.
export const SETTLEMENTS = [
  ['unknown', 'Not sure yet'],
  ['deducted_from_advance', 'Taken off the amount advanced'],
  ['paid_separately', 'Paid on top (separately or added to each payment)'],
  ['included_in_payments', 'Already included in the payments'],
  ['financed_into_principal', 'Added to the loan balance'],
  ['contingent', 'Only if something goes wrong (for example a missed payment)'],
];

// Where one charge's clause ends and another's begins when two charges share a sentence.
const STRONG_BREAK = /;|,\s*(?:and|but|while|whereas|plus|however)\b|\s(?:and|but|while|whereas)\s+(?:a|an|the|there is|there's|our|your)\b/gi;

function sentenceBounds(text, s) {
  const a = Math.max(0, text.lastIndexOf('. ', s.start - 1) + 1);
  const bEnd = text.indexOf('. ', s.end);
  return [a, bEnd < 0 ? text.length : bEnd + 1];
}

function chargeRegion(text, s) {
  const [a, b] = sentenceBounds(text, s);
  const others = findNumbers(text).filter((n) => n.start >= a && n.end <= b && n.start !== s.start && (n.kind === 'money' || n.kind === 'percent'));
  const prev = others.filter((n) => n.end <= s.start).pop();
  const next = others.find((n) => n.start >= s.end);
  let lo = prev ? prev.end : a;
  let hi = next ? next.start : b;
  if (prev) { const gap = text.slice(lo, s.start); let cut = 0; for (const m of gap.matchAll(STRONG_BREAK)) cut = m.index + m[0].length; lo += cut; }
  if (next) { const gap = text.slice(s.end, hi); const m = gap.match(new RegExp(STRONG_BREAK.source, 'i')); if (m) hi = s.end + m.index; }
  return { text: text.slice(lo, hi), start: lo, end: hi };
}

/**
 * The words that belong to one charge: its sentence, cut at the neighbouring dollar or percentage figures and at the
 * clause break between them, so "a $200 application fee is paid separately, and a $5 service fee is included"
 * gives each fee its own words.
 */
export function chargeWindow(text, s) {
  return chargeRegion(text, s).text.toLowerCase();
}

const PAY_HEAD = /^(?:payments?|instalments?|installments?|repayments?|repayment|total)$/;
const TAX_HEAD = /^(?:tax|gst|hst|vat|pst|qst)$/;
const LEAD_VERB = /^\s*(?:,|\(|\bwhich\b|\bthat\b|\binclud|\bexclud|\bnot\b|\bdoes|\bdo\b|\bisn|\baren|\bdoesn|\bdon)/i;

function lastHead(before) {
  const cleaned = before.replace(/\$[\d,]+(?:\.\d+)?/g, ' ').replace(/\b\d+(?:\.\d+)?\b/g, ' ');
  let last = null;
  for (const m of cleaned.matchAll(/\b(payments?|instalments?|installments?|repayments?|repayment|total|fees?|charges?|tax|gst|hst|vat|pst|qst)\b/gi)) last = m[1].toLowerCase();
  return last;
}
function negatedInclude(before) {
  const tail = before.slice(-32);
  return /\b(?:do|does|did|is|are|was|were|be|been)\s+not\s+$/i.test(tail) || /\b(?:don't|doesn't|didn't|isn't|aren't|wasn't|weren't)\s+$/i.test(tail) || /\bnot\s+$/i.test(tail);
}
function clip(s) {
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length > 180 ? `${t.slice(0, 177)}…` : t;
}

/** Words for one charge, plus the payment subject when the clause starts mid-verb ("…payments of $210 include"). */
function relationContext(text, s) {
  const region = chargeRegion(text, s);
  const [sentStart] = sentenceBounds(text, s);
  let pre = '';
  if (LEAD_VERB.test(region.text)) {
    const before = text.slice(sentStart, region.start);
    let cut = 0;
    for (const m of before.matchAll(STRONG_BREAK)) cut = m.index + m[0].length;
    pre = before.slice(cut);
  }
  return (pre + region.text).replace(/\s+/g, ' ').trim();
}

const normFee = (s) => String(s).toLowerCase().replace(/^(?:a|an|the|this|that|such|said)\s+/, '').replace(/\s+/g, ' ').trim();
function feeKey(text, s) {
  const name = normFee(chargeName(text, s));
  const m = name.match(/\b([a-z][\w'-]*(?:\s+[a-z][\w'-]*){0,3}\s+fee)\b/);
  if (m) return normFee(m[1]);
  // An unnamed "$200 fee" still has a key, but only when the offer names no other fee (see relatedClauses).
  return /^fee\b/.test(name) ? 'fee' : null;
}
const REF_FEE = /^(?:the|this|that|such|said|a|an)\s+fee$/i;

/** Named fees only. "The fee" and "this fee" are references, not extra fee identities. */
function namedFeePhrases(text) {
  const out = [];
  for (const m of text.matchAll(/\b([a-z][\w'-]*(?:\s+[a-z][\w'-]*){0,3})\s+fee\b/gi)) {
    const raw = `${m[1]} fee`.replace(/\s+/g, ' ').trim();
    if (REF_FEE.test(raw)) continue;
    out.push(normFee(raw));
  }
  return out;
}
function feeLabels(text) {
  return new Set(namedFeePhrases(text));
}
/** Dollar fees with no name of their own ("a $200 fee", "a fee of $200"). */
function unnamedFeeCount(text) {
  const direct = text.match(/\$[\d,]+(?:\.\d+)?\s+fee\b/gi) || [];
  const bare = text.match(/(?:^|[.]\s+)(?:a|an|the|this|that)\s+fee\s+of\s+\$[\d,]+(?:\.\d+)?/gi) || [];
  return direct.length + bare.length;
}
/** The one fee a later "the fee" can point at, or null when more than one fee could fit. */
function soleFeeIdentity(text) {
  const named = [...feeLabels(text)];
  const unnamed = unnamedFeeCount(text);
  if (named.length === 1 && unnamed === 0) return { key: named[0], kind: 'named' };
  if (named.length === 0 && unnamed === 1) return { key: 'fee', kind: 'unnamed' };
  return null;
}
function sentenceSpans(text) {
  const out = [];
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    if ((text[i] === '.' && text[i + 1] === ' ') || text[i] === '\n') {
      const end = i + 1;
      out.push({ start, end, text: text.slice(start, end) });
      start = text[i] === '.' ? i + 2 : i + 1;
    }
  }
  if (start < text.length) out.push({ start, end: text.length, text: text.slice(start) });
  return out;
}

/**
 * Later sentences that name this same fee. "The fee", "this fee" and "that fee" are references.
 * They attach only when the offer has one fee. A sentence that also names a different fee is left unresolved.
 */
function relatedClauses(text, s) {
  const key = feeKey(text, s);
  if (!key) return [];
  const sole = soleFeeIdentity(text);
  if (key === 'fee' && !(sole && sole.kind === 'unnamed')) return [];
  const own = sentenceSpans(text).find((sen) => s.start >= sen.start && s.start < sen.end);
  const out = [];
  for (const sen of sentenceSpans(text)) {
    if (own && sen.start === own.start) continue;
    const low = sen.text.toLowerCase();
    const names = namedFeePhrases(low);
    if (names.some((n) => n !== key)) continue;
    const refers = /\b(?:the|this|that)\s+fee\b/.test(low);
    const aboutThis = names.includes(key) || (key !== 'fee' && low.includes(key));
    const soleRef = !!(sole && sole.key === key && refers && names.every((n) => n === key));
    if (aboutThis || soleRef) out.push(sen.text.replace(/\s+/g, ' ').trim());
  }
  return out;
}

/**
 * Relations in one clause. "Including" counts only when it places this charge inside the payments,
 * the instalments or the repayment total. "Including tax" and "the fee includes document preparation"
 * describe what the fee contains.
 */
function relationsIn(clause) {
  const c = clause.replace(/\s+/g, ' ');
  const rels = new Set();
  let settlement = null;
  if (/\b(?:is|are|was|were|be|been)\s+included\s+in\s+(?:the\s+|your\s+|each\s+|every\s+|these\s+|that\s+|this\s+)?(?:[\w-]+\s+){0,4}?(?:payments?|instalments?|installments?|repayments?|repayment|total\s+of\s+payments)\b/i.test(c)) rels.add('included');
  // "Not part of", "not built into" and "not already inside" are exclusion. The positive forms are inclusion.
  for (const m of c.matchAll(/\b(?:already\s+(?:in|inside)|built\s+into|part\s+of)\s+(?:the\s+|your\s+|each\s+|every\s+)?(?:[\w-]+\s+){0,3}?(?:payments?|instalments?|installments?|repayments?|repayment|total\s+of\s+payments)\b/gi)) {
    if (negatedInclude(c.slice(0, m.index))) rels.add('excluded');
    else rels.add('included');
  }
  if (/\b(?:payments?|instalments?|installments?|repayments?|repayment|total\s+of\s+payments)\s+including\s+(?:the\s+|a\s+|an\s+|this\s+|that\s+)?(?:\$|\d|fee|charge)\b/i.test(c)) rels.add('included');
  for (const m of c.matchAll(/\b(?:include|includes|included)\b/gi)) {
    if (negatedInclude(c.slice(0, m.index))) continue;
    if (PAY_HEAD.test(lastHead(c.slice(0, m.index)) || '')) rels.add('included');
  }
  if (/\b(?:excluding|exclusive\s+of|over\s+and\s+above|excluded\s+from)\b/i.test(c)) rels.add('excluded');
  const notIn = c.match(/\bnot\s+included\b|\b(?:isn't|aren't|wasn't|weren't)\s+included\b/i);
  if (notIn && !TAX_HEAD.test(lastHead(c.slice(0, notIn.index)) || '')) rels.add('excluded');
  for (const m of c.matchAll(/\b(?:do|does|did)\s+not\s+include\b|\b(?:don't|doesn't|didn't)\s+include\b|\bexcludes?\b/gi)) {
    if (PAY_HEAD.test(lastHead(c.slice(0, m.index)) || '')) rels.add('excluded');
  }
  if (/\b(?:financed|added\s+to\s+(?:the|your)\s+(?:loan|balance|principal)|rolled\s+into)\b/i.test(c)) settlement = 'financed_into_principal';
  else if (/\b(?:deduct\w*|withheld|taken\s+off|subtracted|held\s+back|out\s+of\s+(?:the|your)\s+(?:loan|advance)|from\s+(?:the|your)\s+(?:loan\s+proceeds|advance))\b/i.test(c)) settlement = 'deducted_from_advance';
  else if (/\b(?:paid\s+separately|on\s+top\s+of|in\s+addition\s+to|payable\s+at\s+signing|due\s+at\s+signing|paid\s+at\s+signing|paid\s+up\s?front)\b/i.test(c)) settlement = 'paid_separately';
  return { rels, settlement };
}

/**
 * What the offer asserts about this charge, kept apart from the settlement the user later chooses.
 * textSays is 'included' | 'excluded' | 'conflict' | null. settlement is the explicit reading, or 'unknown'
 * when the offer does not say or when its statements disagree.
 */
export function readChargeWording(text, s) {
  if (s.semantic === 'contingent_charge' || s.meta?.semantic === 'contingent_charge') return { textSays: null, settlement: 'contingent', assertions: [] };
  const own = relationContext(text, s);
  if (/\b(?:nsf|non-?sufficient|returned payment|dishonou?red|late (?:payment )?fee|default fee|deferral fee)\b/i.test(own)) return { textSays: null, settlement: 'contingent', assertions: [] };
  const clauses = [own, ...relatedClauses(text, s)];
  let included = false;
  let excluded = false;
  const settlements = new Set();
  const assertions = [];
  for (const clause of clauses) {
    const r = relationsIn(clause);
    const quote = clip(clause);
    for (const rel of r.rels) {
      if (rel === 'included') included = true;
      if (rel === 'excluded') excluded = true;
      if (!assertions.some((a) => a.relation === rel && a.quote === quote)) assertions.push({ relation: rel, quote });
    }
    if (r.settlement) {
      settlements.add(r.settlement);
      if (!assertions.some((a) => a.relation === r.settlement && a.quote === quote)) assertions.push({ relation: r.settlement, quote });
    }
  }
  const explicit = [...settlements];
  const conflict = (included && excluded) || (included && explicit.length > 0) || explicit.length > 1;
  const textSays = conflict ? 'conflict' : included ? 'included' : excluded ? 'excluded' : null;
  const settlement = conflict ? 'unknown' : explicit.length === 1 ? explicit[0] : included ? 'included_in_payments' : 'unknown';
  return { textSays, settlement, assertions };
}

/** What the offer says about whether this charge is inside the payments: 'included' | 'excluded' | 'conflict' | null. */
export function inclusionOf(text, s) {
  return readChargeWording(text, s).textSays;
}

/** The settlement the offer's own words state for a charge, or 'unknown'. A contradiction stays unknown. */
export function settlementOf(text, s) {
  return readChargeWording(text, s).settlement;
}

/** Totals the offer states (repayment, cost of borrowing). Kept as cross-checks, never used as inputs. */
function statedTotals(spans) {
  const out = {};
  for (const s of spans) {
    if (s.meta?.proceeds && s.role === 'other' && !out.proceeds) out.proceeds = { value: s.value, span: s };
    const t = s.meta?.total;
    if (t === 'repay' && !out.repay) out.repay = { value: s.value, span: s };
    if (t === 'cost' && !out.cost) out.cost = { value: s.value, span: s };
  }
  return out;
}

const round2 = (v) => Math.round(v * 100) / 100;

/** Dollar amount of a charge. A percentage charge has no amount until the user says what it is a percentage of. */
export function resolveCharge(c, input = {}) {
  if (c.amountType !== 'percentage') return c;
  if (c.basis === 'advance' && input.advance > 0) return { ...c, amount: round2((c.percent / 100) * input.advance), timing: 'upfront' };
  if (c.basis === 'payment' && input.payment > 0) return { ...c, amount: round2((c.percent / 100) * input.payment), timing: 'per_payment' };
  if (c.basis === 'dollar') return { ...c, amount: c.dollarAmount ?? null };
  return { ...c, amount: null };
}

/**
 * Compares the totals an offer states with what its own payments add up to.
 * Returns one line per stated total: {kind, stated, calculated, ok}.
 */
export function checkStatedTotals(input = {}, stated = {}) {
  const out = [];
  const close = (a, b) => Math.abs(a - b) <= Math.max(1, 0.01 * b);
  // Cash received: the amount borrowed minus the charges taken off it must match what the offer says you receive.
  if (stated.proceeds && input.advance > 0) {
    const off = (input.charges || []).map((c) => resolveCharge(c, input)).filter((c) => c.settlement === 'deducted_from_advance' && c.timing !== 'per_payment' && c.amount > 0).reduce((a, c) => a + c.amount, 0);
    const v = stated.proceeds.value;
    out.push({ kind: 'proceeds', stated: v, calculated: round2(input.advance - off), calculatedWithCharges: null, ok: close(v, input.advance - off) });
  }
  if (!(input.payment > 0) || !(input.count > 0)) return out;
  // Contingent charges are not part of the scheduled cost; charges already inside the payments are not added again.
  const charges = (input.charges || []).map((c) => resolveCharge(c, input)).filter((c) => c.settlement !== 'contingent' && c.settlement !== 'included_in_payments');
  const perPay = charges.filter((c) => c.timing === 'per_payment' && c.amount > 0).reduce((a, c) => a + c.amount, 0);
  const base = input.payment * input.count;
  const withPer = (input.payment + perPay) * input.count;
  if (stated.repay) {
    const v = stated.repay.value;
    out.push({ kind: 'repay', stated: v, calculated: round2(base), calculatedWithCharges: perPay ? round2(withPer) : null, ok: close(v, base) || (perPay > 0 && close(v, withPer)) });
  }
  if (stated.cost && input.advance > 0) {
    const v = stated.cost.value;
    const up = charges.filter((c) => c.timing !== 'per_payment' && c.amount > 0).reduce((a, c) => a + c.amount, 0);
    const cost = base - input.advance;
    out.push({ kind: 'cost', stated: v, calculated: round2(cost), calculatedWithCharges: up || perPay ? round2(withPer - input.advance + up) : null, ok: close(v, cost) || close(v, withPer - input.advance + up) || close(v, cost + up) });
  }
  return out;
}

function scheduleWord(word) {
  const w = String(word || '').toLowerCase();
  if (!w) return null;
  if (/bi-?weekly/.test(w)) return 'biweekly';
  if (/semi-?monthly/.test(w)) return 'semimonthly';
  if (/week/.test(w)) return 'weekly';
  if (/month/.test(w)) return 'monthly';
  return 'payment';
}

/** Recurrence that belongs to the charge, not to the repayment sentence around it. 'mixed' when two units disagree. */
function phraseSchedule(phrase) {
  const p = phrase.toLowerCase();
  const found = new Set();
  const add = (re, unit) => { if (re.test(p)) found.add(unit); };
  add(/\bbi-?weekly\s+(?:[a-z][\w'-]*\s+){0,3}?(?:fee|charge)\b/, 'biweekly');
  add(/\bsemi-?monthly\s+(?:[a-z][\w'-]*\s+){0,3}?(?:fee|charge)\b/, 'semimonthly');
  add(/\bweekly\s+(?:[a-z][\w'-]*\s+){0,3}?(?:fee|charge)\b/, 'weekly');
  add(/\bmonthly\s+(?:[a-z][\w'-]*\s+){0,3}?(?:fee|charge)\b/, 'monthly');
  add(/\b(?:fee|charge)\b[^.]{0,48}?\b(?:per|each|every|a)\s+(?:bi-?weeks?|two weeks?)\b/, 'biweekly');
  add(/\b(?:fee|charge)\b[^.]{0,48}?\b(?:per|each|every|a)\s+weeks?\b/, 'weekly');
  add(/\b(?:fee|charge)\b[^.]{0,48}?\b(?:per|each|every|a)\s+months?\b/, 'monthly');
  add(/\b(?:fee|charge)\b[^.]{0,48}?\b(?:per|each|every|a|\/)\s+(?:payments?|instal{1,2}ments?)\b/, 'payment');
  add(/\b(?:per|each|every|a|\/)\s+(?:payments?|instal{1,2}ments?)\b/, 'payment');
  if (found.size > 1) return 'mixed';
  return [...found][0] || null;
}

function suffixSchedule(after) {
  const m = after.match(PER_RE);
  return m ? scheduleWord(m[2] || m[3] || '') : null;
}

function oneTimeCue(phrase) {
  return /\b(?:one-?time|up-?front|upfront|at signing|paid up ?front|deducted|withheld|taken off)\b/i.test(phrase);
}

/**
 * When the charge is paid. A monthly fee follows monthly payments and is a question beside any other schedule.
 * 'per payment' follows the repayments. One-time wording with a recurring unit is also a question.
 */
function chargeTiming(phrase, after, frequency) {
  const units = new Set();
  const fromPhrase = phraseSchedule(phrase);
  if (fromPhrase === 'mixed') return { timing: 'unresolved', schedule: null };
  if (fromPhrase) units.add(fromPhrase);
  const fromSuffix = suffixSchedule(after);
  if (fromSuffix) units.add(fromSuffix);
  if (units.size > 1) return { timing: 'unresolved', schedule: null };
  const unit = [...units][0] || null;
  if (!unit) return null;
  if (oneTimeCue(phrase)) return { timing: 'unresolved', schedule: unit };
  if (unit === 'payment' || (frequency && unit === frequency)) return { timing: 'per_payment', schedule: unit };
  return { timing: 'unresolved', schedule: unit };
}

export function extractFields(text, spans) {
  const f = { advance: null, payment: null, count: null, frequency: findFrequency(text), termDays: null, rate: null, charges: [], contingent: [], included: [], derived: [], conflicts: [], stated: {}, unsupported: [] };
  for (const role of ['advance', 'payment', 'count', 'rate']) {
    const clash = conflicted(spans, role);
    if (clash) f.conflicts.push(clash);
    else {
      const s = best(spans, role);
      if (s) f[role] = { value: s.value, span: s };
    }
  }
  const termClash = conflicted(spans, 'term', (s) => termKey(text, s));
  // Prefer the term stated in days when the same term is written two ways.
  const terms = accepted(spans, 'term');
  const term = termClash ? null : terms.find((s) => termUnit(text, s) === 'days') || best(spans, 'term');
  if (termClash) f.conflicts.push(termClash);
  if (term) {
    const unit = termUnit(text, term);
    if (unit === 'days') f.termDays = { value: term.value, span: term };
    if (unit === 'weeks') f.termDays = { value: term.value * 7, span: term, derivedFrom: `${term.text} weeks` };
    if (!f.count && unit && f.frequency && PERIODS_PER_YEAR[f.frequency]) {
      const perYear = PERIODS_PER_YEAR[f.frequency];
      const years = { weeks: term.value / 52, months: term.value / 12, years: term.value }[unit];
      if (years) {
        const n = Math.round(years * perYear);
        if (Math.abs(years * perYear - n) < 1e-9) { f.count = { value: n, span: term, derivedFrom: `${term.text} ${unit}, paid ${f.frequency}` }; }
      }
    }
  }
  // A single repayment after a number of days is the payday shape.
  if (!f.count && f.termDays && f.payment && !f.frequency) { f.frequency = 'single'; f.count = { value: 1, span: f.termDays.span, derivedFrom: `one payment after ${f.termDays.value} days` }; }
  for (const s of spans) {
    // Kept apart from the scheduled cost: charges that only apply if something goes wrong, and a "fee" the
    // offer's own arithmetic shows is already inside the stated repayment.
    if (s.role === 'other' && s.kind === 'money' && (s.semantic === 'contingent_charge' || s.meta?.semantic === 'contingent_charge')) {
      f.contingent.push({ name: chargeName(text, s), amount: s.value, span: s });
      continue;
    }
    if (s.role === 'other' && s.meta?.includedIn) {
      f.included.push({ name: chargeName(text, s), amount: s.value, inside: s.meta.includedIn, span: s });
      continue;
    }
    if (!s.accepted || (s.role !== 'fee' && s.role !== 'addon')) continue;
    const after = text.slice(s.end, s.end + 40);
    const phrase = relationContext(text, s);
    const recur = chargeTiming(phrase, after, f.frequency);
    const perPayment = recur ? recur.timing === 'per_payment' : (s.role === 'addon' && !/deduct|up front|upfront|at signing|withheld|taken off/i.test(text.slice(s.start - 40, s.end + 40)));
    const timing = recur ? recur.timing : (perPayment ? 'per_payment' : 'upfront');
    const pct = s.kind === 'percent';
    // When the two readers disagree on a category that changes the APR, the charge waits for the user's choice.
    const categoryReview = !!s.charge && s.chargeAccepted === false;
    const wording = readChargeWording(text, s);
    f.charges.push({
      kind: s.charge && s.chargeAccepted !== false ? s.charge : s.role === 'fee' ? 'fee' : 'addon',
      categoryReview,
      categoryOptions: categoryReview ? [...new Set([s.chargeReadings?.model, s.chargeReadings?.rules].filter(Boolean))] : null,
      settlement: wording.settlement,
      // Source assertions, kept apart from the settlement the user chooses.
      textSays: wording.textSays,
      assertions: wording.assertions,
      // A percentage fee is never turned into dollars by itself: 1.99% is not $1.99.
      amountType: pct ? 'percentage' : 'dollar',
      percent: pct ? s.value : null,
      basis: pct ? 'unknown' : 'dollar',
      dollarAmount: pct ? null : s.value,
      requiresConfirmation: pct,
      amount: pct ? null : s.value,
      timing,
      schedule: recur?.schedule || null,
      required: null,
      name: chargeName(text, s),
      span: s,
    });
  }
  f.stated = statedTotals(spans);
  f.unsupported = unsupportedShapes(text);
  f.product = /payday|next pay ?day|post-dated/i.test(text) || f.frequency === 'single' ? 'payday' : 'instalment';
  return f;
}

function chargeName(text, s) {
  // Prefer the words right after the amount when they name the charge ("$99 set-up fee").
  const right = text.slice(s.end, s.end + 40).split(/[.,;:\n(]/)[0].replace(/\b(deducted|withheld|applies|per payment|each payment|a month|a week|per month|monthly|weekly|is|was|will be|charged|added).*$/i, '').trim();
  if (/\b(fee|charge|plan|insurance|membership|commission|deposit|protection|coverage|warranty)\b/i.test(right)) return cap(right.slice(0, 40));
  const left = text.slice(Math.max(0, s.start - 60), s.start);
  const m = left.match(/([A-Z][\w&'-]*(?:\s+[A-Za-z&'-]+){0,4})\s*[:,(-]?\s*(?:of|is|costs?|adds?)?\s*$/);
  const raw = (m ? m[1] : left.split(/[.\n]/).pop()).trim();
  return cap(raw.replace(/\b(of|is|costs?|adds?|a|an|the)\s*$/i, '').trim().slice(0, 40)) || 'Charge';
}
const cap = (x) => x.charAt(0).toUpperCase() + x.slice(1);
