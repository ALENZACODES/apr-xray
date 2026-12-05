// Masks personal details the pattern list can recognize. It is not a guarantee
// that every name is hidden. Default on for reports that include offer text.
const LABEL = "borrower|customer|client|applicant|member|cardholder|guarantor|co-?signer|payee|account holder|full name|borrower name|customer name|client name|applicant name|name";

function keepCapitalName(all, label, name) {
  // The label is matched case-insensitively; only hide a token that looks like a name.
  return /[A-Z]/.test(name) ? `${label}[name]` : all;
}

export function maskPersonal(text) {
  // Fresh /g regexes on every call so lastIndex cannot leak between offers.
  const labelled = new RegExp(String.raw`\b((?:${LABEL})\s*(?:'s name)?\s*[:\-]\s*)([A-Z][a-z]+(?:(?:\s+|-\s*)[A-Z][a-z]+){0,3})`, 'gi');
  const signed = /\b((?:signed by|prepared for|attention:?\s+|attn:?\s+)\s*)([A-Z][a-z]+(?:(?:\s+|-\s*)[A-Z][a-z]+){0,3})/gi;
  const greeting = /\b((?:Hi|Hello|Hey|Dear|Mr\.?|Ms\.?|Mrs\.?|Mx\.?)\s+)([A-Z][a-z]+(?:\s[A-Z][a-z]+)?)/g;
  return text
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[email]')
    .replace(/\b(?:1-)?\d{3}[-. ]\d{3}[-. ]\d{4}\b/g, '[phone]')
    .replace(labelled, keepCapitalName)
    .replace(signed, keepCapitalName)
    .replace(greeting, '$1[name]')
    .replace(/\b((?:account|agreement|loan|ref(?:erence)?|offer|contract|file|customer)\s*(?:no\.?|number|#)?\s*:?\s*#?)(?=[A-Z0-9-]*\d)([A-Z0-9-]{4,})/gi, '$1[number]')
    .replace(/(?<![$\d.,])\b\d{7,}\b/g, '[number]');
}

/** Masked copy plus whether any pattern fired, for the on-page preview. */
export function redactionPreview(text) {
  const masked = maskPersonal(text || '');
  return { masked, changed: masked !== (text || '') };
}
