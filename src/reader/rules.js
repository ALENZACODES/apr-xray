// Rule baseline. Keyword scoring on the words around each masked number.
// It is a real competitor for the model, not a straw man: it is also the fallback when the model
// is still loading or disabled.
import { contextFor } from './find.js';

const KW = {
  advance: /\b(borrow|borrowing|loan amount|loan of|receive|you get|get|today|advance|advanced|principal|credit of|amount financed|cash|deposit(ed)? (in|to|into) your|approved for|funds?)\b/,
  payment: /\b(payments? of|instal{1,2}ments? of|each|per payment|pay(ing)?|repay|due|installment|instalment|withdrawal|debit)\b/,
  fee: /\b(fee|set-?up|admin(istration)?|origination|broker|processing|deducted|application|commission|charge)\b/,
  addon: /\b(plan|insurance|protection|membership|coverage|optional|add-?on|club|warranty)\b/,
  rate: /\b(interest|rate|apr|annual|yearly)\b/,
  term: /\b(term|over|for|lasting|length)\b/,
};

export function ruleScores(text, span) {
  const c = contextFor(text, span, 45, 30);
  const L = c.left.toLowerCase(), R = c.right.toLowerCase();
  const near = (re, s) => (re.test(s) ? 1 : 0);
  const s = { advance: 0, payment: 0, count: 0, fee: 0, addon: 0, rate: 0, term: 0, other: 0.2 };
  if (span.kind === 'percent') {
    s.rate += 1 + near(KW.rate, L + R);
    s.other += 0.3;
    return s;
  }
  if (span.kind === 'number') {
    if (/^\s*(bi-?weekly |weekly |monthly |semi-monthly )?(payments?|instal{1,2}ments?|withdrawals?|debits?)\b/.test(R)) s.count += 3;
    if (/^\s*(months?|weeks?|days?|years?)\b/.test(R)) s.term += 2 + near(KW.term, L);
    if (/\b(payments?|instal{1,2}ments?)\b/.test(R.slice(0, 25))) s.count += 1;
    if (span.value > 1900 && span.value < 2100) s.other += 1;
    return s;
  }
  // money
  const R12 = R.slice(0, 30), L30 = L.slice(-35);
  s.advance += 1.2 * near(KW.advance, L30) + 0.5 * near(/\b(today|now|loan|credit)\b/, R12);
  s.payment += 1.2 * near(KW.payment, L30) + near(/^\s*(each|per (payment|instal{1,2}ment)|every|a (week|month)|bi-?weekly|weekly|monthly)/, R12);
  s.fee += 1.5 * near(KW.fee, L30 + R12);
  s.addon += 1.5 * near(KW.addon, L30 + R12);
  if (s.addon > 0 && /\b(per|each|every)\b/.test(R12)) s.addon += 0.5;
  if (s.fee > 0 && s.addon > 0) s.fee -= 0.3;
  return s;
}

export function ruleLabel(text, span) {
  const s = ruleScores(text, span);
  let best = 'other', bv = -1;
  for (const [k, v] of Object.entries(s)) if (v > bv) { best = k; bv = v; }
  const total = Object.values(s).reduce((a, b) => a + b, 0) || 1;
  return { role: best, confidence: bv / total, scores: s };
}

const CHARGE_KW = [
  ['deposit', /\b(deposit|held back|held in|security balance|savings account|reserve)\b/],
  ['official_fee', /\b(registration|registry|ppsa|ppsr|government|land titles|lien)\b/],
  ['lender_insurance', /\b(creditor insurance|balance (protection )?insurance|insur(es|ance) (the )?(loan|lender|balance)|pays? off the (loan|balance))\b/],
  ['addon', /\b(plan|membership|club|warranty|protection|optional|add-?on|coverage|insurance)\b/],
  ['fee', /\b(fee|charge|commission|penalty|broker|admin)\b/],
];
export function ruleCharge(sentence) {
  const t = sentence.toLowerCase();
  for (const [c, re] of CHARGE_KW) if (re.test(t)) return { charge: c, confidence: 0.6 };
  return { charge: 'fee', confidence: 0.3 };
}
