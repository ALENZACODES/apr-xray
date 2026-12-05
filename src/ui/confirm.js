// What must be resolved before a result can be marked confirmed.
import { validateInput } from './compute.js';

export function confirmationBlockers(offer) {
  const blockers = [];
  const input = offer?.input || {};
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
    if (c.amountType === 'percentage' && (!c.basis || c.basis === 'unknown')) blockers.push(`Say what the ${c.percent}% ${c.name || 'charge'} is a percentage of`);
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
  return [...new Set(blockers)];
}

export function confirmButtonState(offer) {
  const blockers = confirmationBlockers(offer);
  const confirmed = !!offer?.input?.confirmed && blockers.length === 0;
  return {
    blockers,
    disabled: blockers.length > 0,
    confirmed,
    label: confirmed ? 'You have confirmed the entered figures' : 'Confirm these figures',
    blockClass: blockers.length ? 'provisional' : 'fine',
    blockText: blockers.length
      ? `The result stays provisional until these are resolved: ${blockers.join('; ')}.`
      : confirmed
        ? 'The amount advanced, the payments and the dates you entered have been confirmed. This is not a per-field legal certification.'
        : 'The result stays provisional until you confirm the amount advanced, the payments and the dates, after any open number questions or conflicts have been answered.',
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
  return { confirmed: true, blockers: [] };
}
