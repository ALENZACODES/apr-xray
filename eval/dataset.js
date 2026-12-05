import { readFileSync } from 'node:fs';
import { parseTagged, splitOffers } from './tagged.js';
import { findNumbers } from '../src/reader/find.js';
/** Every span the finder returns gets the tagged role, or 'other' when it carries no tag. */
export function loadSplit(name) {
  const offers = splitOffers(readFileSync(new URL(`./data/${name}-offers.txt`, import.meta.url), 'utf8'));
  return offers.map((src, id) => {
    const { text, spans: tags } = parseTagged(src);
    const spans = findNumbers(text).map((s) => {
      const t = tags.find((g) => g.start === s.start && g.end === s.end);
      return { ...s, truth: t ? t.role : 'other', truthCharge: t ? t.charge : null };
    });
    return { id, text, tags, spans };
  });
}
