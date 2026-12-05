// Hybrid reader. Three readers look at every number the finder returns:
//   1. structured rules: explicit loan wording ("36 monthly payments of $135", "total cost of borrowing is $70",
//      "$14 per $100", "12-month term", "processing fee: 1.99%"),
//   2. the local AI model (see model.js),
//   3. the keyword rules (see rules.js).
// Structured rules first sort each number into a semantic type (a scheduled payment, a stated total, a
// contingent charge such as an NSF fee, a legal maximum, a cost per $100, ...). A structured reading is a third
// opinion, not a verdict: it fills a number only when the model or the keyword rules agree with it, or when it
// keeps a number out of the calculation and neither reader says it is a loan term. Otherwise the model and the
// keyword rules must agree on any loan term that changes the money (advance, payment, count, fee, add-on, term).
// When the readers disagree the app asks the user and shows every reading. It never keeps whichever reader
// reports the higher confidence. Document-level checks then use the offer's own arithmetic: advance + cost =
// repayment means the cost is already inside the repayment, and instalment x count = a stated total means that
// number is a total, not a payment.
// The hybrid never produces a number: it only chooses a label for a span the finder already found.
//
// Since round 7 the app runs the conservative policy (conservativeDecide) by default: explicit wording fills a
// number on its own, everything else stays unresolved, and the model and keyword readings are shown beside the
// source text as suggestions that enter the calculation only when the user picks one. decide() is the older
// hybrid policy, kept so the published evaluations can be reproduced.
import { ruleLabel, ruleCharge } from './rules.js';
import { labelSpans, chargeText, predict } from './model.js';
import { CHARGE_RULES } from '../legal/charges.js';
import { settlementOf, inclusionOf, chargeWindow } from '../ui/extract.js';

export const KEY_ROLES = ['advance', 'payment', 'count', 'fee', 'addon', 'term'];
const MONEY_ROLES = ['advance', 'payment', 'addon'];

const FEE_WORDS = /\b(fee|charge|commission|processing|origination|admin(istration)?|set-?up|broker(age)?|application|transaction)\b/;
const RATE_WORDS = /\b(apr|interest|rate|annual|per annum|yearly|annually)\b/;
const ADDON_WORDS = /\b(plan|insurance|protection|membership|coverage|optional|add-?on|club|warranty)\b/;
const PER100 = /^\s*(?:for every|for each|per each|per|on every|on each|every|for)\s*\$\s?100\b/;
const PER100_BASE = /(?:for every|for each|per each|per|on every|on each|every)\s*$/;
const PER100_BEFORE = /(?:per|for every|for each)\s*\$\s?100\b(?: (?:borrowed|advanced|loaned|lent))?(?: in [a-z ]{2,25})?\s*(?:is|of|:|=|would be|will be)\s*$/;
const COST_TOTAL = /(?:(?:total )?borrowing cost(?:s)?(?: of)?|total cost|total cost of (?:the )?(?:borrowing|credit|loan)|cost of (?:the )?borrowing|cost of credit|finance charges?|total (?:interest|charges)(?: and fees)?|interest (?:and fees )?(?:charged|cost)|total interest)\s*(?:(?:would|will) be|is|was|of|are|:|=|equals|amounts to|comes to|would come to)?\s*(?:approximately |about |roughly |around |only |just |of )*(?:cad\s?)?$/;
const REPAY_TOTAL = /(?:(?:total )?payback(?: amount)?|(?:requiring |with |and )?repayment of|so you(?:'ll| will| would)? repay|total (?:amount )?(?:payable|repayable|to (?:be )?repa(?:y|id)|owing|owed|due|of (?:all )?(?:your )?(?:scheduled )?(?:re)?payments|repayments?|(?:scheduled |monthly |weekly |bi-?weekly )?(?:re)?payments?(?: made)?|you(?:'ll| will| would)? (?:re)?pay)|(?:amount|balance) (?:owing|payable|repayable|due)|(?:re)?pay(?:s|ing)? a total of|for a total of|total (?:of )?(?:amount )?(?:paid|repaid)|repay(?:ment)? total|total)\s*(?:(?:would|will) be|is|was|of|:|=|amounts to|comes to)?\s*(?:approximately |about |roughly |around |of )*(?:cad\s?)?$/;
const PAYMENTS_AFTER = /^\s*(?:\([^)]{0,20}\)\s*)?(?:equal |consecutive |regular |scheduled |fixed )?(?:weekly |bi-?weekly |semi-?monthly |monthly |fortnightly |twice-monthly )?(?:payments?|instal{1,2}ments?|repayments?)\b/;
const PAYMENT_BEFORE = /(?:payments?|instal{1,2}ments?|repayments?) (?:(?:would|will) be |is |are |of |amount(?: is| of)? |:\s?)*(?:approximately |about |roughly |around |only |just |of |cad\s?)*$/;
const TERM_AFTER = /^\s*-?\s*(days?|weeks?|months?|years?)\b/;
const NOT_TERM_AFTER = /^\s*-?\s*(?:business days?|banking days?|years? (?:old|of age)|days? (?:late|past due|overdue|notice|after)|days? (?:to|of) (?:cancel|cool))/;
const NOT_TERM_BEFORE = /(?:every|within|cannot exceed|can not exceed|may not exceed|must not exceed|not exceed|cancel(?:lation)?(?: period)?(?: of)?|cooling[- ]off(?: period)?(?: of)?|at least|aged?|minimum of|maximum of|up to|no (?:more|longer) than|not (?:more|longer) than|less than|more than|older than|employed for|for the past|in the last|over the last|past)\s*$/;
const ADVANCE_BEFORE = /(?:loan (?:was|is|for)|amount borrowed|loan amount|amount (?:of the )?loan|principal(?: amount)?|amount financed|amount advanced|(?:you )?borrow(?:ing|ed|s)?|loan of|advance of|credit of|lend(?:s|ing)? you)\s*(?:is |of |:\s?|=\s?)*(?:approximately |about |cad\s?)*$/;
const ADVANCE_AFTER = /^\s*(?:cad\s)?(?:personal |installment |instalment |payday |unsecured |secured |short-term |consumer )*loan\b/;

const lc = (s) => s.toLowerCase();

// Semantic types. Each maps back to one of the app's labels so the evaluation can compare like with like.
export const SEMANTIC_TYPES = [
  'loan_advance', 'scheduled_payment', 'payment_count', 'loan_term', 'contractual_rate', 'additional_fee',
  'stated_total_cost', 'stated_total_repayment', 'contingent_charge', 'regulatory_limit', 'cost_per_100', 'unresolved',
  'net_proceeds', 'product_range', 'add_on_charge', 'included_charge',
];
export const SEMANTIC_ROLE = {
  loan_advance: 'advance', scheduled_payment: 'payment', payment_count: 'count', loan_term: 'term', contractual_rate: 'rate',
  additional_fee: 'fee', stated_total_cost: 'other', stated_total_repayment: 'other', contingent_charge: 'other',
  regulatory_limit: 'other', cost_per_100: 'other', unresolved: null,
  net_proceeds: 'other', product_range: 'other', add_on_charge: 'addon', included_charge: 'other',
};
const sem = (semantic, reason, meta = null, role = SEMANTIC_ROLE[semantic]) => ({ role, semantic, reason, meta: meta ? { ...meta, semantic } : { semantic } });

// Charges that only apply when something goes wrong (NSF, late, default, deferral), and legal maximums.
const CONTINGENT_WORDS = /\b(?:nsf|non-?sufficient|insufficient funds|dishonou?r(?:ed)?|returned (?:payment|item|cheque|check|pre-?authori[sz]ed debit)|bounced|late(?: payment)?|paying late|default(?:s|ed)?|deferr?al|defer(?:red)? payment|missed payment|failed payment|extension|rollover|stop payment|collection)\b/g;
const CONTINGENT_AFTER = /^[^.;]{0,40}?\b(?:if (?:you |a |the |your )?(?:miss|fail|default|pay late|are late|bounce|return)|for (?:failed|missed|returned|late|dishonou?red|nsf) (?:payments?|items?|debits?)|when a payment (?:is )?(?:missed|returned|fails))/;
const LIMIT_WORDS = /\b(?:maximum|max\.?|cannot exceed|can not exceed|may not exceed|must not exceed|shall not exceed|not to exceed|no more than|not more than|charged more than|up to|limit(?:ed)? (?:on|of|to|is)|the limit|allowable|permitted|allowed|capped|cap (?:of|on|is))\b/g;
const LIMIT_AFTER = /^\s*(?:or (?:less|under|lower|below|more)|and (?:under|less|below)|at most|maximum|max\b)/;
// Ranges ("rates from 9.99% to 46.96%", "terms of 24 to 84 months", "$500 to $15,000") describe a product, not
// this loan: neither end is a selected rate, term or amount.
const RANGE_NEXT = /^\s*%?\s*(?:–|—|-|to)\s*(?:\$|cad\s?)?\s?\d/;
const RANGE_PREV = /\d[\d,.]*\s*%?\s*(?:–|—|-|to)\s*(?:\$|cad\s?)?\s?$/;
const BETWEEN_PREV = /between\s*(?:\$|cad\s?)?\s?$/;
const BETWEEN_NEXT = /^\s*%?\s*and\s*(?:\$|cad\s?)?\s?\d/;
const BETWEEN_HIGH = /between\s*(?:\$|cad\s?)?\s?[\d,.]+\s*%?\s*and\s*(?:\$|cad\s?)?\s?$/;
// Cash the borrower receives after deductions. It is not the amount borrowed.
const PROCEEDS_BEFORE = /(?:you(?:'ll| will| would)? (?:receive|get)|you receive|net (?:loan )?proceeds(?: of| are| is| will be)?|net amount(?: advanced| financed| received)?|amount (?:you (?:will |would )?(?:receive|get)|received|deposited|disbursed(?: to you)?)|cash (?:to you|in hand|you (?:will |would )?(?:receive|get))|deposited (?:in|into|to) your (?:bank )?account)\s*(?:is |of |:\s?|=\s?|will be |would be )*(?:approximately |about |cad\s?)*$/;
const PROCEEDS_AFTER = /^\s*(?:(?:will be |is |are )?(?:deposited|sent|paid out) (?:in|into|to) your (?:bank )?account|in (?:your )?(?:hand|pocket)|net of\b|after (?:the )?(?:fees?|deductions?|charges?)\b)/;
const PER_PAY_AFTER = /^\s*(?:per|each|every|a|\/|with each|added to each|on each)\s*(?:payment|instal{1,2}ment|week|month|period|pay period)\b/;
// A percentage fee bound to its own clause: "6% origination fee", "origination fee of 6%", "fee: 6%".
const FEE_BEFORE_P = /(?:fee|charge|commission)s?\s*(?:of|is|:|=|equal to|at|amounting to)?\s*(?:approximately |about )?$/;
const FEE_AFTER_P = /^\s*(?:(?:one-?time|up-?front|annual)\s+)?(?:(?:origination|processing|admin(?:istration)?|set-?up|broker(?:age)?|application|transaction|lender|loan|establishment|disbursement)\s+)?(?:fee|charge|commission)\b/;
const clauseLeft = (L) => { let cut = 0; for (const m of L.matchAll(/[,;!?()]|\.\s/g)) cut = m.index + m[0].length; return L.slice(cut); };
const clauseRight = (R) => { const m = R.match(/[,;!?()]|\.(?:\s|$)/); return m ? R.slice(0, m.index) : R; };

const COST_AFTER = /^\s*(?:to borrow|in (?:interest|fees|finance charges|charges|borrowing costs?))\b/;

/** The current sentence up to the number, at most `max` characters, lower case. */
function sentenceLeft(text, start, max = 120) {
  const L = text.slice(Math.max(0, start - max), start);
  let cut = 0;
  for (const m of L.matchAll(/[.!?;]\s+/g)) cut = m.index + m[0].length;
  return lc(L.slice(cut));
}
/** True when the last match of `re` in `s` is followed by no other number before the end, within `within` characters. */
function lastWordClose(s, re, within) {
  let last = null;
  for (const m of s.matchAll(re)) last = m;
  if (!last) return false;
  const after = s.slice(last.index + last[0].length);
  return after.length <= within && !/\d/.test(after);
}

/** A loan repaid in one amount: no "N payments" wording, and a term in days or payday wording. */
export function singlePayment(text) {
  const t = lc(text);
  if (/\b(\d+|two|three|four|five|six|twelve)\s+(?:\(\w+\)\s*)?(?:equal |consecutive |regular )?(?:weekly |bi-?weekly |semi-?monthly |monthly )?(?:payments|instal{1,2}ments|repayments)\b/.test(t)) return false;
  const n = t.match(/number of (?:payments|instal{1,2}ments)\s*:?\s*(\d+)/);
  if (n && +n[1] > 1) return false;
  if (/\binstal{1,2}ments\b|\binstallments\b|\b(?:weekly|bi-?weekly|semi-?monthly|monthly) (?:payments|instal{1,2}ments)\b/.test(t)) return false;
  if (/\b\d+\s*(?:–|-|to)\s*\d+\s*days?\b/.test(t)) return false;
  // The word "payday" alone does not establish one repayment; the schedule wording has to.
  return /\b\d+\s*days?\b|(?:on|by|at) (?:your )?next pay ?(?:day|date|cheque)|single (?:re)?payment|one (?:re)?payment|in one (?:lump|payment)|repaid in full on/.test(t);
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

function isContingent(S, R) {
  return lastWordClose(S.slice(-60), CONTINGENT_WORDS, 30) || CONTINGENT_AFTER.test(R);
}
function isLimit(S, R) {
  return lastWordClose(S, LIMIT_WORDS, 60) || LIMIT_AFTER.test(R);
}

/**
 * Structured rules. Returns {role, semantic, reason, meta} when explicit loan wording settles what the number is,
 * else null. meta.semantic always carries the semantic type.
 */
export function structuredRole(text, span) {
  const L = lc(text.slice(Math.max(0, span.start - 70), span.start));
  const R = lc(text.slice(span.end, span.end + 45));
  const S = sentenceLeft(text, span.start);
  const L35 = L.slice(-35);
  if (RANGE_NEXT.test(R) || RANGE_PREV.test(L) || (BETWEEN_PREV.test(L) && BETWEEN_NEXT.test(R)) || BETWEEN_HIGH.test(L)) {
    return sem('product_range', 'one end of a range the product offers, not a figure chosen for this loan');
  }
  if (span.kind === 'money') {
    if (PER100.test(R)) return sem('cost_per_100', 'a cost per $100 borrowed, not a fee or a loan amount', { total: 'per100' });
    if (span.value === 100 && PER100_BASE.test(L)) return sem('cost_per_100', 'the $100 base of a cost-per-$100 figure', { total: 'per100base' });
    if (PER100_BEFORE.test(L)) return sem('cost_per_100', 'a cost per $100 borrowed, not a fee or a loan amount', { total: 'per100' });
    if (isContingent(S, R)) return sem('contingent_charge', 'a charge that only applies if something goes wrong (for example a missed or returned payment), not part of the scheduled cost');
    if (isLimit(S, R)) return sem('regulatory_limit', 'a maximum or legal limit, not the figure in this offer');
    if ((PROCEEDS_BEFORE.test(L) || PROCEEDS_AFTER.test(R)) && !ADVANCE_AFTER.test(R)) return sem('net_proceeds', 'cash you receive after deductions, not the amount borrowed', { proceeds: true });
    if (COST_TOTAL.test(L) && /^\s*for \d+ (?:days?|weeks?|months?)\b/.test(R)) return sem('loan_advance', 'the amount borrowed in "the cost of borrowing $X for N days"');
    if (COST_TOTAL.test(L) || COST_AFTER.test(R)) return sem('stated_total_cost', 'a stated total cost of borrowing, not an instalment or an extra fee', { total: 'cost' });
    const totalAfter = /^\s*(?:in total|total)\b(?!\s*(?:repayment|cost|amount|payable|of|interest|due|owing|borrowing|charges?|fees?)\b)/.test(R);
    if (REPAY_TOTAL.test(L) || totalAfter) {
      // "$750 total" on its own is weaker evidence than "total repayment: $750"; the readers must agree with it.
      const weak = !REPAY_TOTAL.test(L);
      if (singlePayment(text)) return sem('scheduled_payment', 'the one amount repaid on a single-payment loan', { total: 'repay', weak });
      return sem('stated_total_repayment', 'a stated total repayment, not the loan amount or one instalment', { total: 'repay', weak });
    }
    if (ADDON_WORDS.test(S.slice(-45)) && PER_PAY_AFTER.test(R)) return sem('add_on_charge', 'an add-on named in the same sentence and charged with each payment');
    if (PAYMENT_BEFORE.test(L) && !ADDON_WORDS.test(L35) && !FEE_WORDS.test(L35.slice(-20))) return sem('scheduled_payment', 'follows "payment of" wording');
    if (/(?:fee|charge|commission)s?\s*(?:of|is|:|=)?\s*(?:approximately |about )?$/.test(L) && !ADDON_WORDS.test(L35.slice(-20))) return sem('additional_fee', 'named as a fee or charge');
    if ((ADVANCE_AFTER.test(R) || ADVANCE_BEFORE.test(L)) && !/up to\s*(?:cad\s?)?$/.test(L)) return sem('loan_advance', 'named as the amount borrowed');
    if (/^\s*(?:set-?up |admin(?:istration)? |processing |origination |broker(?:age)? |application |transaction )?(?:fee|charge|commission)\b/.test(R) && !ADDON_WORDS.test(L35.slice(-20) + R.slice(0, 15))) return sem('additional_fee', 'named as a fee or charge');
    return null;
  }
  if (span.kind === 'percent') {
    if (isLimit(S, R)) return sem('regulatory_limit', 'a legal maximum written as a percentage, not the rate or fee in this offer');
    if (isContingent(S, R)) return sem('contingent_charge', 'a rate or charge that only applies if something goes wrong');
    // Bind the percentage to its own clause, so an "interest rate" elsewhere in the sentence cannot claim a fee.
    const lc0 = clauseLeft(L), rc0 = clauseRight(R);
    if (FEE_AFTER_P.test(rc0) || FEE_BEFORE_P.test(lc0)) return sem('additional_fee', 'a fee stated as a percentage', { percentFee: true });
    const near = lc0.slice(-30);
    if (FEE_WORDS.test(near) && !RATE_WORDS.test(near.slice(-15)) && !RATE_WORDS.test(rc0.slice(0, 12))) return sem('additional_fee', 'a fee stated as a percentage', { percentFee: true });
    if (RATE_WORDS.test(lc0.slice(-35)) || RATE_WORDS.test(rc0.slice(0, 25))) return sem('contractual_rate', 'a percentage named as a rate');
    return null;
  }
  // plain numbers
  if (PAYMENTS_AFTER.test(R)) return sem('payment_count', 'counts payments ("N payments of")');
  if (TERM_AFTER.test(R) && isLimit(S, R)) return sem('regulatory_limit', 'a legal maximum length, not the term of this loan');
  const t = termOf(text, span);
  if (t) return sem('loan_term', `a loan length in ${t.unit}`, { term: t });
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
 * Document-level checks on the offer's own arithmetic. They add evidence; they never touch a label the user gave.
 *  1. advance + X = stated repayment AND the offer says X is included: X is inside the repayment, not added again.
 *     Arithmetic alone only adds a note; it never removes a charge.
 *  2. instalment x count = Y: Y is a total of the payments, not a payment.
 */
const OUT_ON_ITS_OWN = new Set(['cost_per_100', 'regulatory_limit', 'contingent_charge', 'stated_total_cost', 'stated_total_repayment', 'net_proceeds', 'product_range']);

const INCLUDED_WORDS = /\b(?:includ(?:e|es|ed|ing)|already in|built in(?:to)?|part of (?:the|your) (?:total|repayment|payments?))\b/;
const CONSEQUENCE_WORDS = /\b(?:so|which means|meaning|making|bringing) (?:you(?:'ll| will| would)? (?:re)?pay|your total|the total|a total)\b/;
function sentenceOf(text, s) {
  const a = Math.max(0, text.lastIndexOf('. ', s.start - 1) + 1);
  const b = text.indexOf('. ', s.end);
  return lc(text.slice(a, b < 0 ? text.length : b + 1));
}

export function documentChecks(text, out) {
  const money = out.filter((s) => s.kind === 'money');
  // Only accepted figures from one loan example: two different amounts borrowed means two examples, so no check.
  const adv = money.filter((s) => s.role === 'advance' && s.accepted);
  const oneExample = new Set(adv.map((a) => a.value)).size === 1;
  const repay = money.filter((s) => s.accepted && (s.meta?.total === 'repay' || s.role === 'payment'));
  for (const f of oneExample ? money.filter((s) => s.role === 'fee' || s.meta?.semantic === 'additional_fee') : []) {
    const hit = adv.flatMap((a) => repay.filter((r) => r !== f && r !== a && Math.abs(a.value + f.value - r.value) < 0.005).map((r) => [a, r]))[0];
    if (!hit) continue;
    const [a, r] = hit;
    // Arithmetic equality does not establish that a fee is inside the repayment. Only this fee's own clause counts,
    // negation is resolved first ("does not include"), and "paid separately", "on top" or "deducted" keep it a charge.
    const how = settlementOf(text, f);
    const inc = inclusionOf(text, f);
    const sameSentence = sentenceOf(text, r) === sentenceOf(text, f);
    const explicit = inc === 'included' || (inc === null && how === 'unknown' && sameSentence && CONSEQUENCE_WORDS.test(chargeWindow(text, f)));
    if (!explicit) {
      f.meta = { ...(f.meta || {}), arithmeticFit: r.text };
      const why = inc === 'excluded'
        ? 'The offer says this fee is not included'
        : inc === 'conflict' ? 'The offer says both that this fee is included and that it is not' : 'The offer does not say this fee is included';
      f.reason = `${f.reason || ''} ${why}, so it stays a separate charge until you say how it is paid, even though ${a.text} + ${f.text} = ${r.text}.`.trim();
      continue;
    }
    // Provenance: this is a charge the offer places inside its repayment, not a stated total cost of borrowing.
    Object.assign(f, {
      role: 'other', semantic: 'included_charge', confidence: 0.95, accepted: true, source: 'document',
      meta: { semantic: 'included_charge', includedIn: r.text },
      reason: `The offer says this fee is included, and its figures agree: ${a.text} + ${f.text} = ${r.text}. So ${f.text} is already inside the repayment, not an extra fee to add again.`,
    });
  }
  const pays = money.filter((s) => s.role === 'payment' && s.accepted && s.meta?.total !== 'repay');
  const counts = out.filter((s) => s.role === 'count' && s.accepted && s.kind === 'number');
  for (const t of money) {
    if (t.role === 'advance' && t.accepted) continue;
    const hit = pays.filter((p) => p !== t && p.value < t.value).flatMap((p) => counts.filter((c) => c.value > 1 && Math.abs(p.value * c.value - t.value) <= Math.max(0.05, 0.005 * c.value)).map((c) => [p, c]))[0];
    if (!hit) continue;
    const [p, c] = hit;
    Object.assign(t, {
      role: 'other', semantic: 'stated_total_repayment', confidence: 0.95, accepted: true, source: 'document',
      meta: { total: 'repay', semantic: 'stated_total_repayment' },
      reason: `${c.text} payments of ${p.text} add up to ${t.text}, so ${t.text} is the total of the payments, not one payment.`,
    });
  }
  return out;
}

/**
 * Pure decision step. `model` is the model's labelled spans (same order) or null when the model is not loaded.
 * Every returned span has role, semantic, accepted, source ('structured'|'structured-check'|'agree'|'model'|'rules'|
 * 'disagree'|'document'), reason and the readings.
 */
export function decide(text, spans, model, threshold = 0.5) {
  const out = spans.map((s, i) => {
    const kw = ruleLabel(text, s);
    const m = model ? model[i] : null;
    const readings = { rules: { role: kw.role, confidence: kw.confidence }, model: m ? { role: m.role, confidence: m.confidence } : null };
    const st = structuredRole(text, s);
    if (st && fitsKind(st.role, s)) {
      readings.structured = { role: st.role, semantic: st.semantic, reason: st.reason };
      const agreeK = kw.role === st.role;
      const agreeM = !!m && m.role === st.role;
      // A reading that keeps a number out of the calculation is safe to fill unless a reader says it is a loan term.
      const opposed = (!agreeK && KEY_ROLES.includes(kw.role)) || (!!m && !agreeM && KEY_ROLES.includes(m.role));
      // Explicit wording may keep a number out of the calculation on its own (a cost per $100, a legal maximum,
      // an NSF or deferral fee, a labelled total). It can only put a number into the calculation with a reader's agreement.
      const excludes = st.role === 'other' && OUT_ON_ITS_OWN.has(st.semantic) && !st.meta?.weak;
      const ok = agreeK || agreeM || excludes || (st.role === 'other' && !opposed);
      const conf = agreeK && agreeM ? 0.99 : agreeK || agreeM ? 0.9 : ok ? 0.85 : 0.5;
      const who = agreeK && agreeM ? 'the AI model and the keyword rules agree' : agreeM ? 'the AI model agrees' : agreeK ? 'the keyword rules agree' : excludes ? 'this only keeps the number out of the calculation' : 'neither reader calls it a loan term';
      return {
        ...s, role: st.role, semantic: st.semantic, confidence: conf, accepted: ok, source: ok ? 'structured' : 'structured-check',
        reason: ok ? `Matched the wording: ${st.reason}; ${who}.` : `The wording suggests ${st.reason}, but the other readers say otherwise, so the app asks.`,
        meta: st.meta || null, readings,
      };
    }
    const semOf = (role) => (role === 'other' ? 'unresolved' : SEMANTIC_TYPES.find((t) => SEMANTIC_ROLE[t] === role) || 'unresolved');
    if (!m) {
      const ok = kw.confidence >= 0.5 && fitsKind(kw.role, s);
      return { ...s, role: kw.role, semantic: semOf(kw.role), confidence: kw.confidence, accepted: ok, source: 'rules', reason: ok ? 'Keyword rules (the AI model is still loading).' : 'The keyword rules are not sure and the AI model is not loaded yet.', meta: null, readings };
    }
    const key = KEY_ROLES.includes(m.role) || KEY_ROLES.includes(kw.role);
    if (m.role === kw.role) {
      const ok = fitsKind(m.role, s) && (m.confidence >= threshold || kw.confidence >= 0.5);
      return { ...s, role: m.role, semantic: semOf(m.role), confidence: m.confidence, accepted: ok, source: 'agree', reason: ok ? 'The AI model and the keyword rules agree.' : 'The AI model and the keyword rules agree, but both are unsure.', meta: null, readings };
    }
    if (key) {
      return { ...s, role: m.role, semantic: semOf(m.role), confidence: m.confidence, accepted: false, source: 'disagree', reason: 'The AI model and the keyword rules read this number differently, so the app asks instead of picking one.', meta: null, readings };
    }
    // Neither reading is a loan term that changes the money (rate versus not a loan term).
    const ok = m.confidence >= threshold && fitsKind(m.role, s);
    return { ...s, role: m.role, semantic: semOf(m.role), confidence: m.confidence, accepted: ok, source: 'model', reason: ok ? 'AI model; this number does not change the money in the calculation.' : 'The AI model is unsure.', meta: null, readings };
  });
  return documentChecks(text, out);
}

/**
 * Conservative policy (the app's default since round 7). Explicit wording fills a number on its own; no reader's
 * agreement can rescue a reading that contradicts it. A number with no explicit wording stays unresolved when any
 * reader calls it a loan term that changes the money; the model and keyword readings are kept as suggestions and
 * enter the calculation only when the user picks one. A number no reader calls a money-changing term stays out of
 * the calculation.
 */
export function conservativeDecide(text, spans, model) {
  const out = spans.map((s, i) => {
    const kw = ruleLabel(text, s);
    const m = model ? model[i] : null;
    const readings = { rules: { role: kw.role, confidence: kw.confidence }, model: m ? { role: m.role, confidence: m.confidence } : null };
    const st = structuredRole(text, s);
    if (st && fitsKind(st.role, s)) {
      readings.structured = { role: st.role, semantic: st.semantic, reason: st.reason };
      return { ...s, role: st.role, semantic: st.semantic, confidence: 0.9, accepted: true, source: 'structured', reason: `Matched the wording: ${st.reason}.`, meta: st.meta || null, readings };
    }
    const sugg = [m?.role, kw.role].filter((r) => r && fitsKind(r, s));
    const key = sugg.find((r) => KEY_ROLES.includes(r));
    if (key) {
      return { ...s, role: key, semantic: 'unresolved', confidence: m && m.role === key ? m.confidence : kw.confidence, accepted: false, source: 'suggestion', suggested: key, reason: 'No explicit loan wording settles this number, so nothing is filled in. The readings are suggestions; the number enters the calculation only when you choose a label.', meta: null, readings };
    }
    const role = m ? (m.role === kw.role && fitsKind(m.role, s) ? m.role : 'other') : fitsKind(kw.role, s) ? kw.role : 'other';
    // With the model unavailable only the keyword rules remain, and they cannot tell a stray dollar figure from a missed
    // fee or loan amount. A dollar figure nothing settles is asked about instead of silently kept out.
    if (!m && s.kind === 'money') {
      return { ...s, role, semantic: 'unresolved', confidence: kw.confidence, accepted: false, source: 'suggestion', suggested: role, reason: 'The model is unavailable and no explicit loan wording settles this dollar figure, so the app asks what it is before using or leaving it out.', meta: null, readings };
    }
    return { ...s, role, semantic: role === 'rate' ? 'contractual_rate' : 'unresolved', confidence: 0.6, accepted: true, source: 'kept-out', reason: 'No reader calls this a loan term that changes the money, so it stays out of the calculation.', meta: null, readings };
  });
  return documentChecks(text, out);
}

/** True when two charge categories are treated differently in the APR estimate. */
export function categoryChangesApr(a, b) {
  return (CHARGE_RULES[a]?.apr ?? a) !== (CHARGE_RULES[b]?.apr ?? b);
}

/**
 * Full read: model (when loaded), then the decision step, then a charge category for fees and add-ons.
 * opts.policy: 'conservative' (default, what the app runs) or 'hybrid' (the round 2 and 3 reader, for reproducing results).
 */
export async function hybridLabel(text, spans, embed, heads, opts = {}) {
  if (!spans.length) return [];
  const model = embed && heads ? await labelSpans(text, spans, embed, heads.role, null) : null;
  const out = (opts.policy || 'conservative') === 'hybrid' ? decide(text, spans, model, heads?.role?.threshold ?? 0.5) : conservativeDecide(text, spans, model);
  const idx = out.map((s, i) => (s.role === 'fee' || s.role === 'addon' ? i : -1)).filter((i) => i >= 0);
  if (idx.length) {
    const cv = embed && heads?.charge ? await embed(idx.map((i) => chargeText(text, out[i]))) : null;
    idx.forEach((i, j) => {
      const kw = ruleCharge(chargeText(text, out[i]));
      if (cv) {
        const c = predict(heads.charge, cv[j]);
        out[i].chargeConfidence = c.confidence;
        out[i].chargeReadings = { model: c.label, rules: kw.charge };
        // A category the two readers disagree on is accepted only when the choice does not change the APR estimate.
        const agree = c.label === kw.charge || !categoryChangesApr(c.label, kw.charge);
        out[i].charge = agree ? c.label : kw.charge;
        out[i].chargeAccepted = agree;
      } else { out[i].charge = kw.charge; out[i].chargeAccepted = true; }
    });
  }
  return out;
}
