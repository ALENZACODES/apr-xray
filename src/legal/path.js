// Which test applies. Draft decision table; see REVIEW_STATUS.
import { SOURCES, REVIEW_STATUS } from './sources.js';

export const PAYDAY_LIMIT_PER_100 = 14;

export const PAYDAY_CONDITIONS = [
  ['isPaydayForm', 'Repaid by post-dated cheque, pre-authorized debit or similar future payment (s.347.1(1))'],
  ['noSecurity', 'Not given for a guarantee, suretyship, overdraft protection or security on property, and not a margin loan, pawn, line of credit or credit card (s.347.1(1))'],
  ['notBank', 'Lender is not a bank or other financial institution named in s.347.1(2)'],
  ['licensed', 'Lender is licensed or specifically authorized by the province (s.347.1(2)(b))'],
  ['designated', 'The province is designated under s.347.1(3)'],
];

// SOR/2024-114, s.3(2) treats these two categories separately. The federal $20
// condition applies only to dishonoured instruments, not to every provincially
// authorized default charge. The app also needs to know whether such a charge
// is already in the figures entered, because it does not strip charges on its own.
export const PAYDAY_CHARGE_GROUPS = [
  {
    heading: 'Charges for defaulting in a payment (SOR/2024-114, s.3(2)(a))',
    note: 'These are left out of the $14 test only when they are specifically authorized under the applicable provincial law. The federal $20 condition does not apply to this category.',
    keys: [
      ['defaultAuthorized', 'If a charge for defaulting in a payment exists, it is specifically authorized under the applicable provincial law. Choose Yes if there is no such charge.'],
      ['defaultInFigures', 'A charge for defaulting in a payment is already included in the figures entered above.'],
    ],
  },
  {
    heading: 'Charges for a dishonoured cheque or other dishonoured instrument (SOR/2024-114, s.3(2)(b))',
    note: 'These are left out of the $14 test only when the charge is $20 or less and specifically authorized under the applicable provincial law.',
    keys: [
      ['dishonourQualifies', 'If a charge for a dishonoured cheque or other dishonoured instrument exists, it is $20 or less and specifically authorized under the applicable provincial law. Choose Yes if there is no such charge.'],
      ['dishonourInFigures', 'A charge for a dishonoured cheque or other dishonoured instrument is already included in the figures entered above.'],
    ],
  },
];

/** Whether entered payday costs may be too low or too high once s.3(2) charges are considered. */
export function paydayChargeRisk(conditions = {}) {
  const risk = (qualifies, inFigures) => ({
    missingIncludable: qualifies !== true && inFigures !== true,
    includedExcludable: qualifies !== false && inFigures !== false,
  });
  const def = risk(conditions.defaultAuthorized, conditions.defaultInFigures);
  const nsf = risk(conditions.dishonourQualifies, conditions.dishonourInFigures);
  return {
    default: def,
    dishonour: nsf,
    costMayBeHigher: def.missingIncludable || nsf.missingIncludable,
    costMayBeLower: def.includedExcludable || nsf.includedExcludable,
  };
}

/**
 * facts: {product: 'instalment'|'payday'|'commercial'|'pawn'|'mortgage'|'card'|'line_of_credit'|'tax_rebate'|null,
 *         signedBefore2025: boolean|null, advance, termDays, totalCost, conditions: {key: true|false|null}}
 * totalCost may be a number or {min, max} when unclassified add-ons make the cost a range.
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

  // s.347.1(2)(a.1): the exemption also requires that the cost of borrowing not exceed the prescribed limit.
  const risk = paydayChargeRisk(facts.conditions || {});
  const band = costBand(facts.totalCost);
  if (band && facts.advance > 0) {
    const low = paydayTest(facts.advance, band.min, facts.termDays);
    const high = paydayTest(facts.advance, band.max, facts.termDays);
    if (!low.within) {
      if (!risk.costMayBeLower) {
        return out('apr35', `Not an exempt payday loan (the total cost of borrowing on the figures entered is $${low.per100.toFixed(2)} per $100 advanced, above the $${PAYDAY_LIMIT_PER_100} limit in s.347.1(2)(a.1)), so the 35% APR test applies.`, [], [SOURCES.s347, SOURCES.s3471, SOURCES.regs]);
      }
      if (risk.default.includedExcludable) {
        unknown.push('Whether a provincially authorized default charge already included in these figures should be left out of the $14 test (SOR/2024-114, s.3(2)(a)). This tool does not automatically strip that charge. The federal $20 condition does not apply to this category');
      }
      if (risk.dishonour.includedExcludable) {
        unknown.push('Whether a dishonoured-instrument charge of $20 or less already included in these figures should be left out of the $14 test (SOR/2024-114, s.3(2)(b)). This tool does not automatically strip that charge');
      }
    } else if (!high.within) {
      return out('insufficient', 'Whether the payday exemption applies depends on whether unclassified add-ons count toward the cost of borrowing. At the lower cost the $14 per $100 limit is met; at the higher cost it is not (s.347.1(2)(a.1)).', ['Whether unclassified add-ons are part of the cost of borrowing'], [SOURCES.s3471, SOURCES.regs]);
    } else {
      if (risk.default.missingIncludable) {
        unknown.push('Whether a charge for defaulting in a payment that is not already in these figures should count toward the $14 test (SOR/2024-114, s.3(2)(a)). The federal $20 condition does not apply to this category');
      }
      if (risk.dishonour.missingIncludable) {
        unknown.push('Whether a charge for a dishonoured cheque or other dishonoured instrument that is not already in these figures should count toward the $14 test, including whether it is $20 or less and specifically authorized (SOR/2024-114, s.3(2)(b))');
      }
    }
  } else {
    unknown.push('Total cost of borrowing against the $14 per $100 limit (s.347.1(2)(a.1))');
  }

  if (unknown.length) return out('insufficient', 'Whether the payday exemption applies depends on facts not in the offer.', unknown, [SOURCES.s3471, SOURCES.regs]);
  return out('payday14', 'Exempt payday loan: the total cost of borrowing must not exceed 14% of the amount advanced. For that test, SOR/2024-114, s.3(2) leaves out a charge specifically authorized under the applicable provincial law if it is imposed for defaulting in a payment, or for a dishonoured cheque or other dishonoured instrument of $20 or less. The federal $20 condition applies only to dishonoured instruments, not to every provincially authorized default charge. This reading uses the figures you entered. It treats a qualifying charge as already left out when you said it is not in these figures, and it does not automatically strip a qualifying charge that is already included.', [], [SOURCES.s3471, SOURCES.regs]);
}

function costBand(totalCost) {
  if (totalCost == null || totalCost === '') return null;
  if (typeof totalCost === 'number') return Number.isFinite(totalCost) ? { min: totalCost, max: totalCost } : null;
  if (Number.isFinite(totalCost.min) && Number.isFinite(totalCost.max)) {
    return { min: Math.min(totalCost.min, totalCost.max), max: Math.max(totalCost.min, totalCost.max) };
  }
  return null;
}

/** The payday cost test. Cost and advance in dollars. Advance is the amount advanced, not cash in hand after fees. */
export function paydayTest(advance, totalCost, termDays) {
  const per100 = (totalCost / advance) * 100;
  return {
    per100,
    limitPer100: PAYDAY_LIMIT_PER_100,
    within: per100 <= PAYDAY_LIMIT_PER_100 + 1e-9,
    simpleAnnualized: termDays ? (per100 / 100) * (365 / termDays) : null,
  };
}
