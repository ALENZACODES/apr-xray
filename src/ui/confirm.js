// What must be resolved before a result can be marked confirmed.
import { validateInput } from './compute.js';
import { checkStatedTotals } from './extract.js';
import { categoryChangesApr } from '../reader/hybrid.js';

/** A stable key for a charge: its place in the offer text, or the id given to a charge the user added. */
export const chargeKey = (c, n) => (c.span ? `c${c.span.start}` : c.mid ? `m${c.mid}` : `n${n}`);

/**
 * The values a person checks against the original offer, one at a time. Each carries a signature of its current
 * value: a tick is stored with the signature it was given for, so changing the value clears the tick by itself.
 */
export function reviewItems(offer) {
  const i = offer?.input || {};
  const items = [];
  if (i.advance != null && i.advance !== '') items.push({ key: 'advance', label: 'the amount borrowed', sig: String(i.advance) });
  if ((i.payment != null && i.payment !== '') || (i.count != null && i.count !== '')) {
    items.push({ key: 'schedule', label: 'the payment schedule', sig: [i.count, i.payment, i.frequency, i.frequency === 'single' ? i.termDays : ''].join('|') });
  }
  (i.charges || []).forEach((c, n) => {
    items.push({ key: chargeKey(c, n), label: `the ${c.name || 'charge'}`, sig: JSON.stringify([c.amountType, c.amount, c.percent, c.basis, c.dollarAmount, c.kind, c.timing, c.settlement, c.required]) });
  });
  // A cost the app treats as already inside the repayment is checked too: leaving a fee out is a decision.
  (offer?.fields?.included || []).forEach((c) => {
    items.push({ key: `i${c.span?.start ?? c.name}`, label: `that the ${c.name || 'cost'} (${c.amount}) is already inside the repayment`, sig: String(c.amount) });
  });
  return items;
}
export const isReviewed = (offer, item) => offer?.reviewed?.[item.key] === item.sig;
export function markReviewed(offer, key, on = true) {
  const item = reviewItems(offer).find((x) => x.key === key);
  offer.reviewed = offer.reviewed || {};
  if (!item || !on) delete offer.reviewed[key];
  else offer.reviewed[key] = item.sig;
}
export function markAllReviewed(offer) {
  for (const it of reviewItems(offer)) markReviewed(offer, it.key);
  return offer;
}
/** Signature of the stated-total check, so an acknowledgement only covers the difference the user actually saw. */
export function totalsSig(rows) {
  return JSON.stringify(rows.filter((t) => !t.ok).map((t) => [t.kind, t.stated, t.calculated]));
}

export function confirmationBlockers(offer) {
  const blockers = [];
  const input = offer?.input || {};
  if (offer?.stale) blockers.push('The offer text was changed after it was read. Read it again');
  const unsure = (offer?.labelled || []).filter((s) => !s.accepted);
  if (unsure.length) {
    blockers.push(unsure.length === 1 ? 'One number still needs a label' : `${unsure.length} numbers still need a label`);
  }
  for (const c of offer?.fields?.conflicts || []) {
    const field = c.role === 'term' ? 'termDays' : c.role;
    if (input[field] == null) {
      const label = c.role === 'term' ? 'term' : (c.role || 'disputed');
      blockers.push(`Choose which ${label} figure to use`);
    }
  }
  for (const c of input.charges || []) {
    const name = c.name || 'charge';
    if (c.amountType === 'percentage' && (!c.basis || c.basis === 'unknown')) blockers.push(`Say what the ${c.percent}% ${c.name || 'charge'} is a percentage of`);
    if ((!c.settlement || c.settlement === 'unknown') && c.textSays === 'conflict') blockers.push(`The offer says both that the ${name} is included and that it is not. Choose an interpretation of how it is paid`);
    else if (!c.settlement || c.settlement === 'unknown') blockers.push(`Say how the ${name} is paid: taken off the advance, paid on top, already in the payments, or only if something goes wrong`);
    if (c.settlement === 'included_in_payments' && c.textSays === 'excluded') blockers.push(`The offer says the ${name} is not included. Choose how it is paid, or remove it if the offer has no such fee`);
    if (c.categoryReview && !c.categoryConfirmed && (c.categoryOptions || []).length > 1 && categoryChangesApr(c.categoryOptions[0], c.categoryOptions[1])) blockers.push(`Choose the category of the ${name}: the readers disagree and the choice changes the APR`);
  }
  const clashing = (input.charges || []).filter((c) => c.textSays === 'conflict');
  if (clashing.length && clashing.every((c) => c.settlement && c.settlement !== 'unknown') && input.feeConflictAck !== feeConflictSig(clashing)) {
    blockers.push("The offer's fee wording still conflicts. Select an interpretation and keep that fee-conflict status on the result");
  }
  if (input.unsupported?.length && input.shapeOk !== true) blockers.push('Answer the loan-shape question');
  for (const err of validateInput(input)) blockers.push(err);
  if (!(input.advance > 0) && (input.advance == null || input.advance === '')) blockers.push('Enter the amount advanced');
  if (!(input.payment > 0) && (input.payment == null || input.payment === '')) blockers.push('Enter the payment amount');
  if (input.count == null || input.count === '') blockers.push('Enter the number of payments');
  if (!input.frequency) blockers.push('Choose how often payments are made');
  if (input.frequency === 'single' && (input.termDays == null || input.termDays === '')) {
    blockers.push('Enter the days until the payment is due');
  }
  if (!input.fundingStart) blockers.push('Enter the funding date');
  // A stated total that does not match the entered figures blocks an ordinary confirmation. The user can keep their
  // own figures, but the result is then marked "User-selected figures; stated total still conflicts", never plain confirmed.
  const totals = checkStatedTotals(input, offer?.fields?.stated || {});
  if (totals.some((t) => !t.ok) && input.totalsAck !== totalsSig(totals)) {
    blockers.push("Fix the figures so they match the offer's stated total, or choose to keep your own figures with the conflict shown on the result");
  }
  for (const it of reviewItems(offer)) if (!isReviewed(offer, it)) blockers.push(`Tick that you checked ${it.label} against your offer`);
  return [...new Set(blockers)];
}

/** True when the entered figures still conflict with a total the offer states and the user chose to keep them. */
export function totalsConflict(offer) {
  const totals = checkStatedTotals(offer?.input || {}, offer?.fields?.stated || {});
  return totals.some((t) => !t.ok) && offer?.input?.totalsAck === totalsSig(totals);
}
export const CONFLICT_STATUS = 'User-selected figures; stated total still conflicts';
export const FEE_CONFLICT_STATUS = "User-selected fee treatment; the offer's fee wording still conflicts";

/** Signature of the fee-wording conflict the user is interpreting, including the settlement they chose. */
export function feeConflictSig(charges) {
  return JSON.stringify((charges || []).filter((c) => c.textSays === 'conflict').map((c) => [
    c.span?.start ?? c.name,
    c.settlement || 'unknown',
    (c.assertions || []).map((a) => [a.relation, a.quote]),
  ]));
}
export function clashingCharges(offer) {
  return (offer?.input?.charges || []).filter((c) => c.textSays === 'conflict');
}
/** True when the user has chosen an interpretation and the source still contradicts itself. */
export function feeWordingConflict(offer) {
  const charges = clashingCharges(offer);
  if (!charges.length || charges.some((c) => !c.settlement || c.settlement === 'unknown')) return false;
  return offer?.input?.feeConflictAck === feeConflictSig(charges);
}

/** 'provisional' | 'confirmed' | 'conflict' | 'fee-conflict' | 'conflicts'. */
export function confirmationStatus(offer) {
  if (!offer?.input?.confirmed || confirmationBlockers(offer).length) return 'provisional';
  const totals = totalsConflict(offer);
  const fees = feeWordingConflict(offer);
  if (totals && fees) return 'conflicts';
  if (totals) return 'conflict';
  if (fees) return 'fee-conflict';
  return 'confirmed';
}

function keptLabel(totals, fees) {
  if (totals && fees) return `Kept: ${CONFLICT_STATUS}. ${FEE_CONFLICT_STATUS}`;
  if (totals) return `Kept: ${CONFLICT_STATUS}`;
  if (fees) return `Kept: ${FEE_CONFLICT_STATUS}`;
  return 'You have confirmed the entered figures';
}

export function confirmButtonState(offer) {
  const blockers = confirmationBlockers(offer);
  const conflict = blockers.length === 0 && totalsConflict(offer);
  const feeConflict = blockers.length === 0 && feeWordingConflict(offer);
  const confirmed = !!offer?.input?.confirmed && blockers.length === 0;
  const open = conflict || feeConflict;
  return {
    blockers,
    disabled: blockers.length > 0,
    confirmed,
    conflict,
    feeConflict,
    label: confirmed
      ? keptLabel(conflict, feeConflict)
      : conflict && feeConflict
        ? 'Keep my figures (stated total and fee wording still conflict)'
        : conflict
          ? 'Keep my figures (stated total still conflicts)'
          : feeConflict
            ? 'Keep this fee treatment (wording still conflicts)'
            : 'Confirm these figures',
    blockClass: blockers.length || open ? 'provisional' : 'fine',
    blockText: blockers.length
      ? `The result stays provisional until these are resolved: ${blockers.join('; ')}.`
      : conflict && feeConflict
        ? `Your figures do not match a total the offer states, and the offer's fee wording still conflicts. The result and report will say: ${CONFLICT_STATUS}. ${FEE_CONFLICT_STATUS}. This is not an ordinary confirmation.`
        : conflict
          ? `Your figures do not match a total the offer states. You can keep them, but the result and report will say: ${CONFLICT_STATUS}. This is not an ordinary confirmation.`
          : feeConflict
            ? `You chose an interpretation, but the offer's fee wording still conflicts. The result and report will say: ${FEE_CONFLICT_STATUS}. This is not an ordinary confirmation.`
            : confirmed
              ? 'You ticked the loan amount, the payment schedule and each charge as checked against your offer. That records your review; it does not prove the reading is right, and it is not a legal certification.'
              : 'The loan amount, the payment schedule and each charge are ticked as checked. Confirm to record your review.',
  };
}

export function tryConfirm(offer) {
  const blockers = confirmationBlockers(offer);
  if (!offer?.input) return { confirmed: false, blockers: blockers.length ? blockers : ['No offer to confirm'] };
  if (blockers.length) {
    offer.input.confirmed = false;
    return { confirmed: false, blockers };
  }
  offer.input.confirmed = true;
  offer.input.conflict = totalsConflict(offer);
  offer.input.feeConflict = feeWordingConflict(offer);
  return { confirmed: true, conflict: offer.input.conflict, feeConflict: offer.input.feeConflict, blockers: [] };
}

// When the user's figures do not match the offer's stated total, the 35% conclusion holds only for those figures.
export function scopedVerdict(o, text) {
  const mismatch = checkStatedTotals(o.input || {}, o.fields?.stated || {}).some((t) => !t.ok);
  return mismatch ? `For your selected figures only: ${text.charAt(0).toLowerCase()}${text.slice(1).replace(/\.$/, '')}. The offer's stated total still conflicts.` : text;
}
