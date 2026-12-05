// Which test applies. Draft decision table; see REVIEW_STATUS.
import { SOURCES, REVIEW_STATUS } from './sources.js';

export const PAYDAY_CONDITIONS = [
  ['isPaydayForm', 'Repaid by post-dated cheque, pre-authorized debit or similar future payment (s.347.1(1))'],
  ['notBank', 'Lender is not a bank or other financial institution named in s.347.1(2)'],
  ['licensed', 'Lender is licensed or specifically authorized by the province (s.347.1(2)(b))'],
  ['designated', 'The province is designated under s.347.1(3)'],
];

/**
 * facts: {product: 'instalment'|'payday'|'commercial'|'pawn'|'mortgage'|'card'|'line_of_credit'|'tax_rebate'|null,
 *         signedBefore2025: boolean|null, advance, termDays, totalCost, conditions: {key: true|false|null}}
 * Returns {test: 'apr35'|'payday14'|'out_of_scope'|'insufficient', reason, missing: string[], sources}
 */
export function legalPath(facts) {
  const out = (test, reason, missing = [], sources = [SOURCES.s347]) => ({ test, reason, missing, sources, review: REVIEW_STATUS });
  const p = facts.product;
  if (p == null) return out('insufficient', 'The kind of credit is not known.', ['Kind of credit']);
  if (['commercial', 'pawn', 'mortgage', 'card', 'line_of_credit'].includes(p))
    return out('out_of_scope', 'This tool covers consumer instalment and payday offers only. Commercial and pawn loans have their own exemptions and the others are priced differently.', [], [SOURCES.s347, SOURCES.regs]);
  if (p === 'tax_rebate') return out('out_of_scope', 'Section 347(8): the section does not apply to transactions under the Tax Rebate Discounting Act.');
  if (facts.signedBefore2025 === true)
    return out('insufficient', 'Agreements made before January 1, 2025 fall under transition rules this tool does not apply.', ['Transition rules for older agreements']);
  if (facts.signedBefore2025 == null && facts.assumeNew !== true)
    return out('insufficient', 'The agreement date is not known.', ['Date of the agreement']);
  if (p === 'instalment') return out('apr35', 'Consumer credit: the 35% APR test in section 347 applies.');
  // payday
  const failed = [], unknown = [];
  if (facts.advance > 1500) failed.push('Advance is over $1,500');
  if (facts.termDays != null && facts.termDays > 62) failed.push('Term is over 62 days');
  if (facts.termDays == null) unknown.push('Term in days');
  for (const [k, label] of PAYDAY_CONDITIONS) {
    const v = facts.conditions?.[k];
    if (v === false) failed.push(label);
    else if (v == null) unknown.push(label);
  }
  if (failed.length) return out('apr35', `Not an exempt payday loan (${failed.join('; ')}), so the 35% APR test applies.`, [], [SOURCES.s347, SOURCES.s3471]);
  if (unknown.length) return out('insufficient', 'Whether the payday exemption applies depends on facts not in the offer.', unknown, [SOURCES.s3471]);
  return out('payday14', 'Exempt payday loan: the total cost of borrowing must not exceed 14% of the amount advanced. Provincially authorized default and dishonoured-payment charges are not counted (SOR/2024-114, s.3).', [], [SOURCES.s3471, SOURCES.regs]);
}

/** The payday cost test. Cost and advance in dollars. */
export function paydayTest(advance, totalCost, termDays) {
  const per100 = (totalCost / advance) * 100;
  return {
    per100,
    limitPer100: 14,
    within: per100 <= 14 + 1e-9,
    simpleAnnualized: termDays ? (per100 / 100) * (365 / termDays) : null,
  };
}
