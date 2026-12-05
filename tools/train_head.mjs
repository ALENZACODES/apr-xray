// Trains the two softmax heads on generated train offers, calibrates temperature and picks the
// confidence threshold on the validation split. The test split is never read here.
import { writeFileSync } from 'node:fs';
import { embed } from './embed_node.mjs';
import { loadSplit } from '../eval/dataset.js';
import { roleInputs, roleVector, chargeText, softmax, headLogits } from '../src/reader/model.js';
import { ROLES, CHARGES } from '../src/reader/roles.js';

let seed = 7;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);

function train(X, y, K, { epochs = 400, lr = 0.05, l2 = 1e-4 } = {}) {
  const D = X[0].length;
  const W = Array.from({ length: K }, () => new Float64Array(D).map(() => (rnd() - 0.5) * 0.01));
  const b = new Float64Array(K);
  const mW = W.map(() => new Float64Array(D)), vW = W.map(() => new Float64Array(D));
  const mb = new Float64Array(K), vb = new Float64Array(K);
  const b1 = 0.9, b2 = 0.999;
  for (let ep = 1; ep <= epochs; ep++) {
    const gW = W.map(() => new Float64Array(D)), gb = new Float64Array(K);
    for (let n = 0; n < X.length; n++) {
      const p = softmax(headLogits({ W, b }, X[n]));
      for (let k = 0; k < K; k++) {
        const g = p[k] - (y[n] === k ? 1 : 0);
        gb[k] += g;
        const gw = gW[k], x = X[n];
        for (let j = 0; j < D; j++) gw[j] += g * x[j];
      }
    }
    for (let k = 0; k < K; k++) {
      for (let j = 0; j < D; j++) {
        const g = gW[k][j] / X.length + l2 * W[k][j];
        mW[k][j] = b1 * mW[k][j] + (1 - b1) * g; vW[k][j] = b2 * vW[k][j] + (1 - b2) * g * g;
        W[k][j] -= (lr * (mW[k][j] / (1 - b1 ** ep))) / (Math.sqrt(vW[k][j] / (1 - b2 ** ep)) + 1e-8);
      }
      const g = gb[k] / X.length;
      mb[k] = b1 * mb[k] + (1 - b1) * g; vb[k] = b2 * vb[k] + (1 - b2) * g * g;
      b[k] -= (lr * (mb[k] / (1 - b1 ** ep))) / (Math.sqrt(vb[k] / (1 - b2 ** ep)) + 1e-8);
    }
  }
  return { W: W.map((r) => Array.from(r, (v) => +v.toFixed(5))), b: Array.from(b, (v) => +v.toFixed(5)) };
}

function calibrate(head, X, y) {
  let best = { T: 1, nll: Infinity };
  for (let T = 0.3; T <= 6; T += 0.05) {
    let nll = 0;
    for (let n = 0; n < X.length; n++) nll -= Math.log(softmax(headLogits(head, X[n]), T)[y[n]] + 1e-12);
    if (nll < best.nll) best = { T: +T.toFixed(2), nll };
  }
  head.T = best.T;
  // Threshold: lowest confidence at which accepted validation predictions are at least 95% right.
  const preds = X.map((x, n) => { const p = softmax(headLogits(head, x), head.T); const k = p.indexOf(Math.max(...p)); return { c: p[k], ok: k === y[n] }; });
  let threshold = 0.99;
  for (let t = 0.3; t <= 0.99; t += 0.01) {
    const acc = preds.filter((p) => p.c >= t);
    if (acc.length && acc.filter((p) => p.ok).length / acc.length >= 0.95) { threshold = +t.toFixed(2); break; }
  }
  head.threshold = threshold;
  head.valAccuracy = preds.filter((p) => p.ok).length / preds.length;
  head.valCoverage = preds.filter((p) => p.c >= threshold).length / preds.length;
  return head;
}

async function roleData(split, useRules) {
  const offers = loadSplit(split);
  const items = offers.flatMap((o) => o.spans.map((s) => ({ s, text: o.text })));
  const flat = await embed(items.flatMap((it) => roleInputs(it.text, it.s)));
  return { X: items.map((it, i) => roleVector(flat.slice(3 * i, 3 * i + 3), it.text, it.s, useRules)), y: items.map((it) => ROLES.indexOf(it.s.truth)) };
}
async function chargeData(split) {
  const offers = loadSplit(split);
  const items = offers.flatMap((o) => o.spans.filter((s) => s.truthCharge).map((s) => ({ s, text: o.text })));
  const vecs = await embed(items.map((it) => chargeText(it.text, it.s)));
  return { X: vecs, y: items.map((it) => CHARGES.indexOf(it.s.truthCharge)) };
}

// Two candidate heads: embeddings only, and embeddings plus rule scores. The validation split
// picks the one that ships; the test split is only read later by eval/run_eval.mjs.
const heads = {};
let tr, va;
for (const useRules of [false, true]) {
  tr = await roleData('train', useRules); va = await roleData('val', useRules);
  heads[useRules ? 'hybrid' : 'model'] = calibrate({ labels: ROLES, useRules, ...train(tr.X, tr.y, ROLES.length, { epochs: 300, lr: 0.02 }) }, va.X, va.y);
}
const roleHead = heads.hybrid.valAccuracy > heads.model.valAccuracy ? heads.hybrid : heads.model;
roleHead.selected = roleHead.useRules ? 'hybrid' : 'model';
roleHead.alternative = { useRules: !roleHead.useRules, valAccuracy: (roleHead.useRules ? heads.model : heads.hybrid).valAccuracy };
writeFileSync('models/head-model-only.json', JSON.stringify(heads.model));
const ctr = await chargeData('train'), cva = await chargeData('val');
const chargeHead = calibrate({ labels: CHARGES, ...train(ctr.X, ctr.y, CHARGES.length) }, cva.X, cva.y);
const meta = { model: 'Xenova/all-MiniLM-L6-v2 (q8)', trainedOn: { roleExamples: tr.X.length, chargeExamples: ctr.X.length }, validatedOn: { roleExamples: va.X.length, chargeExamples: cva.X.length } };
writeFileSync('models/heads.json', JSON.stringify({ meta, role: roleHead, charge: chargeHead }));
console.log(JSON.stringify(meta), 'role T', roleHead.T, 'thr', roleHead.threshold, 'valAcc', roleHead.valAccuracy.toFixed(3), 'cov', roleHead.valCoverage.toFixed(3));
console.log('charge T', chargeHead.T, 'thr', chargeHead.threshold, 'valAcc', chargeHead.valAccuracy.toFixed(3), 'cov', chargeHead.valCoverage.toFixed(3));
