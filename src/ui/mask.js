// Masks personal details for the printed report. Default on.
export function maskPersonal(text) {
  return text
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[email]')
    .replace(/\b(?:1-)?\d{3}[-. ]\d{3}[-. ]\d{4}\b/g, '[phone]')
    .replace(/\b((?:Hi|Hello|Hey|Dear|Mr\.?|Ms\.?|Mrs\.?|Mx\.?)\s+)([A-Z][a-z]+(?:\s[A-Z][a-z]+)?)/g, '$1[name]')
    .replace(/\b((?:account|agreement|loan|ref(?:erence)?|offer|contract|file|customer)\s*(?:no\.?|number|#)?\s*:?\s*#?)([A-Z0-9-]{4,})/gi, '$1[number]')
    .replace(/(?<![$\d.,])\b\d{7,}\b/g, '[number]');
}
