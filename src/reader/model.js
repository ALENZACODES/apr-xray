// The AI part of the reader. A small sentence-embedding model (all-MiniLM-L6-v2, run locally)
// turns the words around each masked number into a 384-number vector. A softmax head trained
// offline (tools/train_head.mjs) maps that vector to a role, with temperature-scaled confidence.
// Below the confidence threshold the app asks the user instead of filling the field.
// The model never produces a number: it only chooses a label for a span the finder already found.
import { contextFor, sentenceAround } from './find.js';
import { ruleScores } from './rules.js';
import { ROLES } from './roles.js';

const KINDS = ['money', 'percent', 'number'];

/** Three short texts per number: the words just before it, just after it, and the wider window. */
export function roleInputs(text, span) {
  const l = contextFor(text, span, 40, 0), r = contextFor(text, span, 0, 30);
  return [`${l.left} ${l.mask}`, `${r.mask} ${r.right}`, `${span.kind}: ${contextFor(text, span).string}`];
}

/** Feature vector: three embeddings, a one-hot of the span kind, and (hybrid head only) the rule scores. */
export function roleVector(vecs, text, span, useRules) {
  const kind = [0, 0, 0];
  kind[KINDS.indexOf(span.kind)] = 1;
  const parts = [...vecs[0], ...vecs[1], ...vecs[2], ...kind];
  if (useRules) {
    const rs = ruleScores(text, span);
    const tot = Object.values(rs).reduce((a, b) => a + b, 0) || 1;
    for (const r of ROLES) parts.push(rs[r] / tot);
  }
  return Float32Array.from(parts);
}
export function chargeText(text, span) {
  return sentenceAround(text, span.start, span.end).text;
}

export function softmax(logits, T = 1) {
  const m = Math.max(...logits);
  const e = logits.map((z) => Math.exp((z - m) / T));
  const s = e.reduce((a, b) => a + b, 0);
  return e.map((x) => x / s);
}

export function headLogits(head, x) {
  return head.W.map((w, k) => {
    let z = head.b[k];
    for (let j = 0; j < w.length; j++) z += w[j] * x[j];
    return z;
  });
}

export function predict(head, x) {
  const p = softmax(headLogits(head, x), head.T);
  let k = 0;
  for (let j = 1; j < p.length; j++) if (p[j] > p[k]) k = j;
  return { label: head.labels[k], confidence: p[k], probs: Object.fromEntries(head.labels.map((l, j) => [l, p[j]])) };
}

/**
 * Label every span. `embed` takes an array of strings and resolves to an array of vectors.
 * Returns the spans with {role, confidence, accepted, charge, chargeConfidence}.
 */
export async function labelSpans(text, spans, embed, roleHead, chargeHead) {
  if (!spans.length) return [];
  const flat = await embed(spans.flatMap((s) => roleInputs(text, s)));
  const out = spans.map((s, i) => {
    const r = predict(roleHead, roleVector(flat.slice(3 * i, 3 * i + 3), text, s, roleHead.useRules));
    return { ...s, role: r.label, confidence: r.confidence, probs: r.probs, accepted: r.confidence >= roleHead.threshold, source: 'model' };
  });
  const chargeIdx = out.map((s, i) => (s.role === 'fee' || s.role === 'addon' ? i : -1)).filter((i) => i >= 0);
  if (chargeHead && chargeIdx.length) {
    const cv = await embed(chargeIdx.map((i) => chargeText(text, out[i])));
    chargeIdx.forEach((i, j) => {
      const c = predict(chargeHead, cv[j]);
      out[i].charge = c.label;
      out[i].chargeConfidence = c.confidence;
      out[i].chargeAccepted = c.confidence >= chargeHead.threshold;
    });
  }
  return out;
}
