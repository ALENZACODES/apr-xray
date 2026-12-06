// Where each kind of charge goes. Two separate figures are built: the statutory APR estimate
// (Criminal Code s.347 definitions of "interest" and "credit advanced") and the all-in cost
// the borrower actually pays. The rows restate s.347(2) except the add-on row, which is a
// working rule: an add-on that may or may not be a condition of the loan is shown both ways.
import { SOURCES } from './sources.js';

export const CHARGE_RULES = {
  fee: {
    label: 'Fee, commission or similar charge',
    apr: 'interest',
    allIn: true,
    why: 'Section 347(2) counts fees, fines, penalties and commissions as interest. A fee taken off the advance also lowers the credit advanced.',
    source: SOURCES.s347,
  },
  lender_insurance: {
    label: "Insurance on the lender's risk",
    apr: 'excluded',
    allIn: true,
    why: 'An "insurance charge" (insuring the risk of the person advancing credit, face amount not above the credit advanced) is left out of interest under section 347(2).',
    source: SOURCES.s347,
  },
  addon: {
    label: 'Other insurance or add-on',
    apr: 'depends',
    allIn: true,
    why: 'Working rule, not a restatement of the Code: if the add-on is a condition of getting the loan it is treated as a charge for the credit; if it is truly optional it is left out. Unknown means both ways are shown.',
    source: SOURCES.s347,
  },
  official_fee: {
    label: 'Official fee paid to a government',
    apr: 'excluded',
    allIn: true,
    why: 'Section 347(2) leaves out fees required by law and paid to a government to perfect security.',
    source: SOURCES.s347,
  },
  deposit: {
    label: 'Required deposit balance',
    apr: 'netted',
    allIn: false,
    why: 'Section 347(2) subtracts a required deposit balance from the credit advanced. The money is still yours but you cannot use it during the loan.',
    source: SOURCES.s347,
  },
};

/**
 * Turn a confirmed offer into the cash flows for the APR estimate and the all-in figures.
 * offer: {advance, payment, count, frequency, charges: [{kind, amount, timing: 'upfront'|'per_payment', required: true|false|null,
 *   settlement: 'deducted_from_advance'|'paid_separately'|'included_in_payments'|'financed_into_principal'|'contingent'|'unknown'}]}
 * Settlement decides where a charge goes, so it is never counted twice:
 *  - contingent: only charged if something goes wrong; left out of the scheduled cash flows and listed separately.
 *  - included_in_payments: already inside the stated payment; not added again. A per-payment charge that the APR
 *    leaves out (lender's-risk insurance, an optional add-on) is taken back out of the payment counted for the APR.
 *  - deducted_from_advance, paid_separately and unknown: up-front charges reduce the credit advanced and per-payment
 *    charges are added to each payment. Unknown is the app's working assumption and keeps the result provisional.
 *  - financed_into_principal is refused before this point (see validateInput): the stated advance and payments
 *    cannot show whether the fee is already in them.
 * Returns {aprOffer, toggles, cashReceived, totalRepaid, allInCost, unusableDeposit, lines, contingent}
 */
export function applyCharges(offer) {
  let received = offer.advance;
  let aprPayment = offer.payment;
  let paidPayment = offer.payment;
  let upfrontPaid = 0;
  let deposit = 0;
  const toggles = [];
  const lines = [];
  const contingent = [];
  for (const c of offer.charges || []) {
    const rule = CHARGE_RULES[c.kind];
    if (!rule) throw new Error(`unknown charge kind ${c.kind}`);
    const per = c.timing === 'per_payment';
    if (c.timing === 'unresolved') { lines.push({ c, placement: 'Not counted yet: the offer does not say whether this charge follows the payment schedule' }); continue; }
    if (c.settlement === 'contingent') { contingent.push(c); lines.push({ c, placement: 'Only charged if something goes wrong (for example a missed or returned payment), so it is not part of the scheduled cost' }); continue; }
    if (rule.apr === 'netted') { deposit += c.amount; received -= c.amount; lines.push({ c, placement: 'Subtracted from the credit advanced; not usable during the loan' }); continue; }
    if (c.settlement === 'included_in_payments') {
      if (!per) { lines.push({ c, placement: 'Already included in the payments, so it is not added again' }); continue; }
      if (rule.apr === 'interest' || (rule.apr === 'depends' && c.required === true)) { lines.push({ c, placement: 'Already included in each payment and counted as interest' }); continue; }
      if (rule.apr === 'excluded' || (rule.apr === 'depends' && c.required === false)) { aprPayment -= c.amount; lines.push({ c, placement: 'Already included in each payment; taken back out of the payment counted for the APR' }); continue; }
      aprPayment -= c.amount;
      toggles.push({ name: c.name || rule.label, perPayment: c.amount, included: true });
      lines.push({ c, placement: 'Already included in each payment; unclassified, so the estimate is shown with it in and out' });
      continue;
    }
    if (per) paidPayment += c.taken === false ? 0 : c.amount; else upfrontPaid += c.amount;
    if (rule.apr === 'interest') {
      if (per) aprPayment += c.amount; else received -= c.amount;
      lines.push({ c, placement: 'Counted as interest' });
    } else if (rule.apr === 'excluded') {
      if (!per) received -= c.amount; // paid out of the advance: the borrower does not receive it
      lines.push({ c, placement: 'Left out of the APR estimate; included in the all-in cost' });
    } else {
      if (c.required === true) { if (per) aprPayment += c.amount; else received -= c.amount; lines.push({ c, placement: 'Required, so counted as interest' }); }
      else if (c.required === false) { lines.push({ c, placement: 'Optional, so left out of the APR estimate' }); }
      else if (per) { toggles.push({ name: c.name || rule.label, perPayment: c.amount }); lines.push({ c, placement: 'Unclassified: the estimate is shown with it in and out' }); }
      else { toggles.push({ name: c.name || rule.label, upfront: c.amount }); lines.push({ c, placement: 'Unclassified up-front add-on: the estimate is shown with it counted as interest and with it left out' }); }
    }
  }
  const totalRepaid = paidPayment * offer.count;
  const cashInHand = offer.advance - upfrontPaid - deposit;
  return {
    aprOffer: { received, payments: [{ count: offer.count, amount: aprPayment }], frequency: offer.frequency },
    toggles,
    cashInHand,
    totalRepaid,
    allInCost: totalRepaid - cashInHand - deposit,
    unusableDeposit: deposit,
    lines,
    contingent,
  };
}
