// Parse the [[role|text|charge]] tag format into plain text plus labelled spans.
export function parseTagged(src) {
  let text = '';
  const spans = [];
  const re = /\[\[(\w+)\|([^|\]]+)(?:\|(\w+))?\]\]/g;
  let last = 0, m;
  while ((m = re.exec(src))) {
    text += src.slice(last, m.index);
    const start = text.length;
    text += m[2];
    spans.push({ start, end: text.length, role: m[1], charge: m[3] || null, text: m[2] });
    last = m.index + m[0].length;
  }
  text += src.slice(last);
  return { text, spans };
}
export function splitOffers(file) {
  return file.split(/\n---\n/).map((b) => b.split('\n').filter((l) => !l.startsWith('#')).join('\n').trim()).filter(Boolean);
}
