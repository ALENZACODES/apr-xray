// Number finder. Pure code, no model. Every value the app ever uses comes from a span found here
// or from a value the user typed. Returns spans with character offsets into the original text.

const MONTHS = 'January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec';
const DATE_RE = new RegExp(`\\b(?:(?:${MONTHS})\\.? \\d{1,2},? \\d{4}|\\d{4}-\\d{2}-\\d{2})\\b`, 'g');
const PHONE_RE = /\b(?:1-)?\d{3}-\d{3}-\d{4}\b/g;
const NUM_RE = /(\$\s?\d[\d,]*(?:\.\d+)?)|(\d[\d,]*(?:\.\d+)?)(\s?(?:%|per\s?cent|percent))?/gi;
const WORD_NUMS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fourteen: 14, eighteen: 18, twenty: 20, 'twenty-four': 24, thirty: 30, 'thirty-six': 36, 'forty-eight': 48, sixty: 60 };
const WORD_RE = new RegExp(`\\b(${Object.keys(WORD_NUMS).sort((a, b) => b.length - a.length).join('|')})\\b`, 'gi');

export function parseNumber(s) {
  return Number(String(s).replace(/[$,\s]|per\s?cent|percent|%/gi, ''));
}

/** @returns {{start:number,end:number,text:string,kind:'money'|'percent'|'number',value:number}[]} */
export function findNumbers(text) {
  const blocked = [];
  for (const re of [DATE_RE, PHONE_RE]) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(text))) blocked.push([m.index, m.index + m[0].length]);
  }
  const inBlocked = (s, e) => blocked.some(([a, b]) => s < b && e > a);
  const out = [];
  NUM_RE.lastIndex = 0;
  let m;
  while ((m = NUM_RE.exec(text))) {
    const start = m.index;
    let raw = m[0].replace(/[,.]$/, '');
    const end = start + raw.length;
    if (inBlocked(start, end)) continue;
    const prev = text[start - 1] || '';
    if (/[A-Za-z]/.test(prev)) continue; // e.g. "G07", "COVID19"
    const kind = m[1] ? 'money' : m[3] ? 'percent' : 'number';
    out.push({ start, end, text: raw, kind, value: parseNumber(raw) });
  }
  WORD_RE.lastIndex = 0;
  while ((m = WORD_RE.exec(text))) {
    const start = m.index, end = start + m[0].length;
    out.push({ start, end, text: m[0], kind: 'number', value: WORD_NUMS[m[0].toLowerCase()] });
  }
  return out.sort((a, b) => a.start - b.start);
}

export function findDates(text) {
  const out = [];
  DATE_RE.lastIndex = 0;
  let m;
  while ((m = DATE_RE.exec(text))) {
    const d = new Date(m[0].replace(/\./, '') + (/\d{4}-\d{2}-\d{2}/.test(m[0]) ? 'T12:00:00' : ''));
    if (!Number.isNaN(d.getTime())) out.push({ start: m.index, end: m.index + m[0].length, text: m[0], iso: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` });
  }
  return out;
}

/** A frequency word that names the charge ("monthly fee", "fee per month"), not the repayments. */
function chargeFrequencyAt(text, index, length) {
  const after = text.slice(index + length, index + length + 40);
  const before = text.slice(Math.max(0, index - 40), index);
  if (/^\s*(?:[a-z][\w'-]*\s+){0,4}?(?:fee|charge|commission)\b/.test(after)
      && !/^\s*(?:payments?|instal{1,2}ments?|repayments?)\b/.test(after)) return true;
  if (/\b(?:fee|charge|commission)s?\s*(?:of\s+\$[\d,]+(?:\.\d+)?\s*)?$/.test(before)) return true;
  return false;
}

/** Payment frequency from wording. Returns null when the text does not say. A charge's own "monthly" or "per month" is not the repayment schedule. */
export function findFrequency(text) {
  const t = text.toLowerCase();
  const hits = [];
  const pats = [
    ['biweekly', /\b(bi-?weekly|every (two|2) weeks|every other week|fortnightly)\b/],
    ['semimonthly', /\b(semi-?monthly|twice (a|per|each) month)\b/],
    ['weekly', /\b(weekly|every week|per week|each week|a week)\b/],
    ['monthly', /\b(monthly|every month|per month|each month|a month)\b/],
  ];
  for (const [f, re] of pats) {
    for (const m of t.matchAll(new RegExp(re.source, 'gi'))) {
      if (chargeFrequencyAt(t, m.index, m[0].length)) continue;
      hits.push({ f, i: m.index });
    }
  }
  if (!hits.length) return null;
  // biweekly beats weekly when both match the same phrase
  hits.sort((a, b) => a.i - b.i);
  return hits[0].f;
}

/** Context window used by both the rules and the model: the masked number and nearby words. */
export function contextFor(text, span, left = 70, right = 50) {
  const mask = span.kind === 'money' ? '[AMOUNT]' : span.kind === 'percent' ? '[PERCENT]' : '[NUMBER]';
  let a = Math.max(0, span.start - left), b = Math.min(text.length, span.end + right);
  const sentStart = text.lastIndexOf('.', span.start - 1);
  const l = text.slice(a, span.start);
  const r = text.slice(span.end, b);
  return { left: l, right: r, mask, string: `${l} ${mask} ${r}`.replace(/\s+/g, ' ').trim(), sentStart };
}

/** Sentence containing a span, used for charge sorting. */
export function sentenceAround(text, start, end) {
  const before = text.slice(0, start);
  const s = Math.max(before.lastIndexOf('. '), before.lastIndexOf('\n'), before.lastIndexOf('! '), before.lastIndexOf('? ')) + 1;
  const afterIdx = text.slice(end).search(/(\.\s|\n|$)/);
  const e = end + (afterIdx < 0 ? text.length - end : afterIdx + 1);
  return { start: s, end: e, text: text.slice(s, e).trim() };
}
