// Hybrid reader. Three readers look at every number the finder returns:
//   1. structured rules: explicit loan wording ("36 monthly payments of $135", "total cost of borrowing is $70",
//      "$14 per $100", "12-month term", "processing fee: 1.99%"),
//   2. the local AI model (see model.js),
//   3. the keyword rules (see rules.js).
// A structured rule decides when it matches. Otherwise the model and the keyword rules must agree on any
// loan term that changes the money (advance, payment, count, fee, add-on, term). When they disagree the app
// asks the user and shows both readings. It never keeps whichever reader reports the higher confidence.
// The hybrid never produces a number: it only chooses a label for a span the finder already found.
import { ruleLabel, ruleCharge } from './rules.js';
import { labelSpans, chargeText, predict } from './model.js';

export const KEY_ROLES = ['advance', 'payment', 'count', 'fee', 'addon', 'term'];
const MONEY_ROLES = ['advance', 'payment', 'addon'];

const FEE_WORDS = /\b(fee|charge|commission|processing|origination|admin(istration)?|set-?up|broker(age)?|application|transaction)\b/;
const RATE_WORDS = /\b(apr|interest|rate|annual|per annum|yearly|annually)\b/;
const ADDON_WORDS = /\b(plan|insurance|protection|membership|coverage|optional|add-?on|club|warranty)\b/;
const PER100 = /^\s*(?:for every|for each|per|on every|on each|every|for)\s*\$\s?100\b/;
const PER100_BASE = /(?:for every|for each|per|on every|on each|every)\s*$/;
const PER100_BEFORE = /(?:per|for every|for each)\s*\$\s?100\b(?: (?:borrowed|advanced|loaned|lent))?(?: in [a-z ]{2,25})?\s*(?:is|of|:|=|would be|will be)\s*$/;
const COST_TOTAL = /(?:total cost|total cost of (?:the )?(?:borrowing|credit|loan)|cost of (?:the )?borrowing|cost of credit|finance charges?|total (?:interest|charges)(?: and fees)?|interest (?:and fees )?(?:charged|cost)|total interest)\s*(?:(?:would|will) be|is|was|of|are|:|=|equals|amounts to|comes to|would come to)?\s*(?:approximately |about |roughly |around |only |just |of )*(?:cad\s?)?$/;
const REPAY_TOTAL = /(?:total (?:amount )?(?:payable|repayable|to (?:be )?repa(?:y|id)|owing|owed|due|of (?:all )?(?:your )?payments|repayment|you(?:'ll| will| would)? (?:re)?pay)|(?:amount|balance) (?:owing|payable|repayable|due)|(?:re)?pay(?:s|ing)? a total of|for a total of|total (?:of )?(?:amount )?(?:paid|repaid)|repay(?:ment)? total|total)\s*(?:(?:would|will) be|is|was|of|:|=|amounts to|comes to)?\s*(?:approximately |about |roughly |around |of )*(?:cad\s?)?$/;
const PAYMENTS_AFTER = /^\s*(?:\([^)]{0,20}\)\s*)?(?:equal |consecutive |regular |scheduled |fixed )?(?:weekly |bi-?weekly |semi-?monthly |monthly |fortnightly |twice-monthly )?(?:payments?|instal?ments?|repayments?)\b/;
const PAYMENT_BEFORE = /(?:payments?|instal?ments?|repayments?) (?:(?:would|will) be |is |are |of |amount(?: is| of)? |:\s?)*(?:approximately |about |roughly |around |only |just |of |cad\s?)*$/;
const TERM_AFTER = /^\s*-?\s*(days?|weeks?|months?|years?)\b/;
const NOT_TERM_AFTER = /^\s*-?\s*(?:business days?|banking days?|years? (?:old|of age)|days? (?:late|past due|overdue|notice|after)|days? (?:to|of) (?:cancel|cool))/;
const NOT_TERM_BEFORE = /(?:every|within|cancel(?:lation)?(?: period)?(?: of)?|cooling[- ]off(?: period)?(?: of)?|at least|aged?|minimum of|maximum of|up to|no (?:more|longer) than|not (?:more|longer) than|less than|more than|older than|employed for|for the past|in the last|over the last|past)\s*$/;
const ADVANCE_BEFORE = /(?:amount borrowed|loan amount|amount (?:of the )?loan|principal(?: amount)?|amount financed|amount advanced|(?:you )?borrow(?:ing|ed|s)?|loan of|advance of|credit of|lend(?:s|ing)? you)\s*(?:is |of |:\s?|=\s?)*(?:approximately |about |cad\s?)*$/;
const ADVANCE_AFTER = /^\s*(?:cad\s)?(?:personal |installment |instalment |payday |unsecured |secured |short-term |consumer )*loan\b/;

const lc = (s) => s.toLowerCase();

/** A loan repaid in one amount: no "N payments" wording, and a term in days or payday wording. */
export function singlePayment(text) {
  const t = lc(text);
  if (/\b(\d+|two|three|four|five|six|twelve)\s+(?:\(\w+\)\s*)?(?:equal |consecutive |regular )?(?:weekly |bi-?weekly |semi-?monthly |monthly )?(?:payments|instal?ments|repayments)\b/.test(t)) return false;
  return /\b\d+\s*days?\b|payday|next pay ?(?:day|date)|single payment|one payment/.test(t);
}

/** Unit-based term recognition: "14 days", "12-month term", "2 weeks (14 days)". Returns {unit, days, months} or null. */
export function termOf(text, span) {
  if (span.kind !== 'number') return null;
  const R = lc(text.slice(span.end, span.end + 30)), L = lc(text.slice(Math.max(0, span.start - 40), span.start));
  if (NOT_TERM_AFTER.test(R) || NOT_TERM_BEFORE.test(L)) return null;
  const m = R.match(TERM_AFTER);
  if (!m) return null;
  const unit = m[1].replace(/s$/, '') + 's';
  const v = span.value;
  return { unit, days: unit === 'days' ? v : unit === 'weeks' ? v * 7 : null, months: unit === 'months' ? v : unit === 'years' ? v * 12 : null };
}

/** Structured rules. Returns {role, reason, meta} when explicit loan wording settles the label, else null. */
export function structuredRole(text, span) {
  const L = lc(text.slice(Math.max(0, span.start - 70), span.start));
  const R = lc(text.slice(span.end, span.end + 45));
  const L35 = L.slice(-35);
  if (span.kind === 'money') {
    if (PER100.test(R)) return { role: 'other', reason: 'a cost per $100 borrowed, not a fee or a loan amount', meta: { total: 'per100' } };
    if (span.value === 100 && PER100_BASE.test(L)) return { role: 'other', reason: 'the $100 base of a cost-per-$100 figure', meta: { total: 'per100base' } };
    if (COST_TOTAL.test(L)) return { role: 'other', reason: 'a stated total cost of borrowing, not an instalment or an extra fee', meta: { total: 'cost' } };
    if (PER100_BEFORE.test(L)) return { role: 'other', reason: 'a cost per $100 borrowed, not a fee or a loan amount', meta: { total: 'per100' } };
    if (REPAY_TOTAL.test(L) || /^\s*(?:in total|total)\b/.test(R)) {
      if (singlePayment(text)) return { role: 'payment', reason: 'the one amount repaid on a single-payment loan', meta: { total: 'repay' } };
      return { role: 'other', reason: 'a stated total repayment, not the loan amount or one instalment', meta: { total: 'repay' } };
    }
    if (PAYMENT_BEFORE.test(L) && !ADDON_WORDS.test(L35) && !FEE_WORDS.test(L35.slice(-20))) return { role: 'payment', reason: 'follows "payment of" wording' };
    if (/(?:fee|charge|commission)s?\s*(?:of|is|:|=)?\s*(?:approximately |about )?$/.test(L) && !ADDON_WORDS.test(L35.slice(-20))) return { role: 'fee', reason: 'named as a fee or charge' };
    if ((ADVANCE_AFTER.test(R) || ADVANCE_BEFORE.test(L)) && !/up to\s*(?:cad\s?)?$/.test(L)) return { role: 'advance', reason: 'named as the amount borrowed' };
    if (/^\s*(?:set-?up |admin(?:istration)? |processing |origination |broker(?:age)? |application |transaction |nsf |late )?(?:fee|charge|commission)\b/.test(R) && !ADDON_WORDS.test(L35.slice(-20) + R.slice(0, 15))) return { role: 'fee', reason: 'named as a fee or charge' };
    return null;
  }
  if (span.kind === 'percent') {
    const near = L.slice(-30);
    if (FEE_WORDS.test(near) && !RATE_WORDS.test(near.slice(-15)) && !RATE_WORDS.test(R.slice(0, 12))) return { role: 'fee', reason: 'a fee stated as a percentage', meta: { percentFee: true } };
    if (RATE_WORDS.test(L.slice(-35)) || RATE_WORDS.test(R.slice(0, 25))) return { role: 'rate', reason: 'a percentage named as a rate' };
    return null;
  }
  // plain numbers
  if (PAYMENTS_AFTER.test(R)) return { role: 'count', reason: 'counts payments ("N payments of")' };
  const t = termOf(text, span);
  if (t) return { role: 'term', reason: `a loan length in ${t.unit}`, meta: { term: t } };
  return null;
}

function fitsKind(role, span) {
  if (MONEY_ROLES.includes(role)) return span.kind === 'money';
  if (role === 'count') return span.kind === 'number' && Number.isInteger(span.value) && span.value > 0;
  if (role === 'term') return span.kind === 'number' && span.value > 0;
  if (role === 'rate') return span.kind === 'percent';
  if (role === 'fee') return span.kind === 'money' || span.kind === 'percent';
  return true;
}

/**
 * Pure decision step. `model` is the model's labelled spans (same order) or null when the model is not loaded.
 * Every returned span has role, accepted, source ('structured'|'agree'|'model'|'rules'), reason and the two readings.
 */
export function decide(text, spans, model, threshold = 0.5) {
  return spans.map((s, i) => {
    const kw = ruleLabel(text, s);
    const m = model ? model[i] : null;
    const readings = { rules: { role: kw.role, confidence: kw.confidence }, model: m ? { role: m.role, confidence: m.confidence } : null };
    const st = structuredRole(text, s);
    if (st && fitsKind(st.role, s)) {
      return { ...s, role: st.role, confidence: 1, accepted: true, source: 'structured', reason: `Matched the wording: ${st.reason}.`, meta: st.meta || null, readings };
    }
    if (!m) {
      const ok = kw.confidence >= 0.5 && fitsKind(kw.role, s);
      return { ...s, role: kw.role, confidence: kw.confidence, accepted: ok, source: 'rules', reason: ok ? 'Keyword rules (the AI model is still loading).' : 'The keyword rules are not sure and the AI model is not loaded yet.', meta: null, readings };
    }
    const key = KEY_ROLES.includes(m.role) || KEY_ROLES.includes(kw.role);
    if (m.role === kw.role) {
      const ok = fitsKind(m.role, s) && (m.confidence >= threshold || kw.confidence >= 0.5);
      return { ...s, role: m.role, confidence: m.confidence, accepted: ok, source: 'agree', reason: ok ? 'The AI model and the keyword rules agree.' : 'The AI model and the keyword rules agree, but both are unsure.', meta: null, readings };
    }
    if (key) {
      return { ...s, role: m.role, confidence: m.confidence, accepted: false, source: 'disagree', reason: 'The AI model and the keyword rules read this number differently, so the app asks instead of picking one.', meta: null, readings };
    }
    // Neither reading is a loan term that changes the money (rate versus not a loan term).
    const ok = m.confidence >= threshold && fitsKind(m.role, s);
    return { ...s, role: m.role, confidence: m.confidence, accepted: ok, source: 'model', reason: ok ? 'AI model; this number does not change the money in the calculation.' : 'The AI model is unsure.', meta: null, readings };
  });
}

/** Full hybrid read: model (when loaded), then the decision step, then a charge category for fees and add-ons. */
export async function hybridLabel(text, spans, embed, heads) {
  if (!spans.length) return [];
  const model = embed && heads ? await labelSpans(text, spans, embed, heads.role, null) : null;
  const out = decide(text, spans, model, heads?.role?.threshold ?? 0.5);
  const idx = out.map((s, i) => (s.role === 'fee' || s.role === 'addon' ? i : -1)).filter((i) => i >= 0);
  if (idx.length) {
    const cv = embed && heads?.charge ? await embed(idx.map((i) => chargeText(text, out[i]))) : null;
    idx.forEach((i, j) => {
      const kw = ruleCharge(chargeText(text, out[i]));
      if (cv) {
        const c = predict(heads.charge, cv[j]);
        out[i].charge = c.label;
        out[i].chargeConfidence = c.confidence;
        out[i].chargeReadings = { model: c.label, rules: kw.charge };
        out[i].chargeAccepted = c.label === kw.charge || c.confidence >= heads.charge.threshold;
      } else { out[i].charge = kw.charge; out[i].chargeAccepted = true; }
    });
  }
  return out;
}
