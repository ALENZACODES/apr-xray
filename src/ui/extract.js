// Turns labelled spans into loan fields. Pure code: every value is a span's own number.
import { PERIODS_PER_YEAR } from '../engine/apr.js';
import { findFrequency } from '../reader/find.js';

const PER_RE = /^\s*(?:\)|,)?\s*(per|each|every|a|\/)\s*(payment|instal?ment|week|month|weekly|monthly|bi-?weekly|time)|^\s*(weekly|monthly|bi-?weekly)/i;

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

function conflicted(spans, role) {
  const list = accepted(spans, role);
  const values = [...new Set(list.map((s) => s.value))];
  return values.length > 1 ? { role, spans: list, values } : null;
}

export function extractFields(text, spans) {
  const f = { advance: null, payment: null, count: null, frequency: findFrequency(text), termDays: null, rate: null, charges: [], derived: [], conflicts: [] };
  for (const role of ['advance', 'payment', 'count', 'rate']) {
    const clash = conflicted(spans, role);
    if (clash) f.conflicts.push(clash);
    else {
      const s = best(spans, role);
      if (s) f[role] = { value: s.value, span: s };
    }
  }
  const termClash = conflicted(spans, 'term');
  const term = termClash ? null : best(spans, 'term');
  if (termClash) f.conflicts.push(termClash);
  if (term) {
    const unit = termUnit(text, term);
    if (unit === 'days') f.termDays = { value: term.value, span: term };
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
    if (!s.accepted || (s.role !== 'fee' && s.role !== 'addon')) continue;
    const after = text.slice(s.end, s.end + 25);
    const perPayment = PER_RE.test(after) || (s.role === 'addon' && !/deduct|up front|upfront|at signing|withheld|taken off/i.test(text.slice(s.start - 40, s.end + 40)));
    f.charges.push({
      kind: s.charge && s.chargeAccepted !== false ? s.charge : s.role === 'fee' ? 'fee' : 'addon',
      amount: s.value,
      timing: perPayment ? 'per_payment' : 'upfront',
      required: null,
      name: chargeName(text, s),
      span: s,
    });
  }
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
