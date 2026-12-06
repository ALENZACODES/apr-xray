// Plain wording for the review screen. The numeric model score stays out of this sentence.

export function modelSuggestion(roleLabel) {
  return `Model suggestion: ${roleLabel}. Check the source before choosing.`;
}

export function modelScoreDetail(pctLabel) {
  return `The model score for this suggestion is ${pctLabel}. That score is not a measure of how often the label is right.`;
}

/** The charges section when nothing is waiting to be added. An included fee is not "no fee". */
export function separateChargeNote(charges, included) {
  if (charges?.length) return '';
  if (included?.length) {
    const names = included.map((c) => c.name || 'This cost').join(', ');
    const one = included.length === 1;
    return `No separate fee to add. ${names} ${one ? 'is' : 'are'} already counted in the payments, so ${one ? 'it is' : 'they are'} not added again.`;
  }
  return 'No fee or add-on was found in the text. If the offer has one, add it below.';
}
