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

// Inclusion wording. Negation is resolved first: "does not include a $200 fee" contains "include" but says the opposite.
const NEG_INCL = /\b(?:(?:does|do|is|are|was|were|will|would|has|have)(?:\s+not|n't)\s+(?:be\s+|been\s+)?(?:includ(?:e|es|ed|ing)|part of|built into)|not\s+(?:be\s+)?(?:included|part of)|excludes?|excluded|excluding|exclusive of|over and above)\b/g;
const POS_INCL = /\b(?:includ(?:e|es|ed|ing)|already in(?:side)?|built into|part of (?:the|your|each) (?:total|repayment|payments?|instal\w*))\b/;
// Where one charge's clause ends and another's begins when two charges share a sentence.
const STRONG_BREAK = /;|,\s*(?:and|but|while|whereas|plus|however)\b|\s(?:and|but|while|whereas)\s+(?:a|an|the|there is|there's|our|your)\b/gi;

function sentenceBounds(text, s) {
  const a = Math.max(0, text.lastIndexOf('. ', s.start - 1) + 1);
  const bEnd = text.indexOf('. ', s.end);
  return [a, bEnd < 0 ? text.length : bEnd + 1];
}

/**
 * The words that belong to one charge: its sentence, cut at the neighbouring dollar or percentage figures and at the
 * clause break between them, so "a $200 application fee is paid separately, and a $5 service fee is included"
 * gives each fee its own words.
 */
export function chargeWindow(text, s) {
  const [a, b] = sentenceBounds(text, s);
  const others = findNumbers(text).filter((n) => n.start >= a && n.end <= b && n.start !== s.start && (n.kind === 'money' || n.kind === 'percent'));
  const prev = others.filter((n) => n.end <= s.start).pop();
  const next = others.find((n) => n.start >= s.end);
  let lo = prev ? prev.end : a;
  let hi = next ? next.start : b;
  if (prev) { const gap = text.slice(lo, s.start); let cut = 0; for (const m of gap.matchAll(STRONG_BREAK)) cut = m.index + m[0].length; lo += cut; }
  if (next) { const gap = text.slice(s.end, hi); const m = gap.match(new RegExp(STRONG_BREAK.source, 'i')); if (m) hi = s.end + m.index; }
  return text.slice(lo, hi).toLowerCase();
}

/** What the offer says about whether this charge is inside the payments: 'included' | 'excluded' | 'conflict' | null. */
export function inclusionOf(text, s) {
  const w = chargeWindow(text, s);
  const neg = w.match(NEG_INCL);
  const pos = POS_INCL.test(w.replace(NEG_INCL, ' '));
  if (neg && pos) return 'conflict';
  if (neg) return 'excluded';
  return pos ? 'included' : null;
}

/** The settlement the offer's own words state for a charge, or 'unknown'. Reads only the charge's own clause. */
export function settlementOf(text, s, perPayment) {
  const w = chargeWindow(text, s);
  if (s.semantic === 'contingent_charge' || s.meta?.semantic === 'contingent_charge') return 'contingent';
  if (/\b(?:nsf|non-?sufficient|returned payment|dishonou?red|late (?:payment )?fee|default fee|deferral fee)\b/.test(w)) return 'contingent';
  if (/\b(?:financed|added to (?:the|your) (?:loan|balance|principal)|rolled into)\b/.test(w)) return 'financed_into_principal';
  const inc = inclusionOf(text, s);
  if (inc === 'included') return 'included_in_payments';
  if (/\b(?:deduct\w*|withheld|taken off|subtracted|held back|out of (?:the|your) (?:loan|advance)|from (?:the|your) (?:loan proceeds|advance))\b/.test(w)) return 'deducted_from_advance';
  if (/\b(?:paid separately|on top of|in addition to|plus|payable at signing|due at signing|paid at signing|paid up ?front)\b/.test(w)) return 'paid_separately';
  return 'unknown';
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
    const after = text.slice(s.end, s.end + 25);
    const perPayment = PER_RE.test(after) || (s.role === 'addon' && !/deduct|up front|upfront|at signing|withheld|taken off/i.test(text.slice(s.start - 40, s.end + 40)));
    const pct = s.kind === 'percent';
    // When the two readers disagree on a category that changes the APR, the charge waits for the user's choice.
    const categoryReview = !!s.charge && s.chargeAccepted === false;
    f.charges.push({
      kind: s.charge && s.chargeAccepted !== false ? s.charge : s.role === 'fee' ? 'fee' : 'addon',
      categoryReview,
      categoryOptions: categoryReview ? [...new Set([s.chargeReadings?.model, s.chargeReadings?.rules].filter(Boolean))] : null,
      settlement: settlementOf(text, s, perPayment),
      // What the offer itself says about inclusion, kept so a later choice that contradicts it can be caught.
      textSays: inclusionOf(text, s),
      // A percentage fee is never turned into dollars by itself: 1.99% is not $1.99.
      amountType: pct ? 'percentage' : 'dollar',
      percent: pct ? s.value : null,
      basis: pct ? 'unknown' : 'dollar',
      dollarAmount: pct ? null : s.value,
      requiresConfirmation: pct,
      amount: pct ? null : s.value,
      timing: perPayment ? 'per_payment' : 'upfront',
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
