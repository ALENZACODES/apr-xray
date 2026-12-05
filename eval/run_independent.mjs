// Scores the frozen reader on the outside-text pilot (eval/independent). Writes
// eval/independent/results.json and eval/independent/RESULTS.md. Refuses to run if the model changed.
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { embed } from '../tools/embed_node.mjs';
import { findNumbers } from '../src/reader/find.js';
import { roleInputs, roleVector, chargeText, predict } from '../src/reader/model.js';
import { ruleLabel, ruleCharge } from '../src/reader/rules.js';

const root = new URL('..', import.meta.url);
const FROZEN = {
  'models/heads.json': '77212bfb7807f29caf6d3b78b74b15728804ca059d543413e21dec529854bacc',
  'models/Xenova/all-MiniLM-L6-v2/onnx/model_quantized.onnx': 'afdb6f1a0e45b715d0bb9b11772f032c399babd23bfc31fed1c170afc848bdb1',
  'models/Xenova/all-MiniLM-L6-v2/tokenizer.json': 'da0e79933b9ed51798a3ae27893d3c5fa4a201126cef75586296df9b4d2c62a0',
  'src/reader/model.js': 'f30f87cb28d1d389ed1a1249ae53bef98c285bd0d65467a4b803330187970980',
  'src/reader/find.js': 'bfa0d48e327a98d68585a2007d128a2a2673fae70b7d1cb861c97c36f9dffda2',
};
for (const [f, h] of Object.entries(FROZEN)) {
  const got = createHash('sha256').update(readFileSync(new URL(f, root))).digest('hex');
  if (got !== h) { console.error(`${f} changed since the protocol was written (${got})`); process.exit(2); }
}
const jl = (f) => readFileSync(new URL(`independent/${f}`, import.meta.url), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const heads = JSON.parse(readFileSync(new URL('models/heads.json', root)));
const truthById = Object.fromEntries(jl('ground-truth.jsonl').map((t) => [t.id, t.spans]));
const offers = jl('offers.jsonl').map((o) => {
  const tags = truthById[o.id];
  const found = findNumbers(o.text);
  const spans = found.map((s) => { const t = tags.find((g) => g.start === s.start && g.end === s.end); return { ...s, truth: t ? t.role : 'other', truthCharge: t ? t.charge : null }; });
  const missed = tags.filter((g) => !found.some((s) => s.start === g.start && s.end === g.end));
  return { ...o, spans, tags, missed };
});
// Near copies: same wording once every digit is blanked out.
const shape = (t) => t.replace(/\d/g, '0').replace(/0+/g, '0');
const seen = new Set();
for (const o of offers) { o.dup = seen.has(shape(o.text)); seen.add(shape(o.text)); }

const items = offers.flatMap((o) => o.spans.map((s) => ({ o, s })));
const flat = await embed(items.flatMap(({ o, s }) => roleInputs(o.text, s)));
const rows = items.map(({ o, s }, i) => {
  const ship = predict(heads.role, roleVector(flat.slice(3 * i, 3 * i + 3), o.text, s, heads.role.useRules));
  return { offer: o.id, dup: o.dup, text: s.text, truth: s.truth, rules: ruleLabel(o.text, s).role, ship: ship.label, conf: ship.confidence, accepted: ship.confidence >= heads.role.threshold };
});
const KEY = ['advance', 'payment', 'count', 'fee', 'addon', 'term'];
const outcome = (pred, abstain, keep = () => true) => {
  const c = { right: 0, asked: 0, wrong: 0 };
  for (const o of offers.filter(keep)) {
    const rs = rows.filter((x) => x.offer === o.id);
    const wrong = rs.some((x) => (!abstain || x.accepted) && x[pred] !== x.truth && (KEY.includes(x[pred]) || KEY.includes(x.truth)));
    const asked = abstain && rs.some((x) => !x.accepted && (KEY.includes(x.truth) || KEY.includes(x[pred])));
    c[wrong ? 'wrong' : asked ? 'asked' : 'right']++;
  }
  return c;
};
const acc = (k, rs = rows) => rs.filter((x) => x[k] === x.truth).length / rs.length;
const acceptedRows = rows.filter((x) => x.accepted);
const uniq = rows.filter((x) => !x.dup);
const cItems = offers.flatMap((o) => o.spans.filter((s) => s.truthCharge).map((s) => ({ o, s })));
const cv = cItems.length ? await embed(cItems.map(({ o, s }) => chargeText(o.text, s))) : [];
const cRows = cItems.map(({ o, s }, i) => ({ offer: o.id, text: s.text, truth: s.truthCharge, model: predict(heads.charge, cv[i]).label, rules: ruleCharge(chargeText(o.text, s)).charge }));
const res = {
  date: '2026-12-05',
  set: { offers: offers.length, publishers: new Set(offers.map((o) => o.publisher)).size, nearCopies: offers.filter((o) => o.dup).length, numbersFound: rows.length, tagged: offers.reduce((a, o) => a + o.tags.length, 0), taggedMissedByFinder: offers.flatMap((o) => o.missed.map((m) => ({ offer: o.id, text: m.text, role: m.role }))) },
  roleAccuracy: { rules: acc('rules'), shipped: acc('ship'), rulesNoCopies: acc('rules', uniq), shippedNoCopies: acc('ship', uniq) },
  abstention: { threshold: heads.role.threshold, acceptedShare: acceptedRows.length / rows.length, acceptedAccuracy: acc('ship', acceptedRows) },
  keyRoles: Object.fromEntries(KEY.concat(['rate', 'other']).map((r) => { const xs = rows.filter((x) => x.truth === r); return [r, { n: xs.length, shippedRight: xs.filter((x) => x.ship === r).length, rulesRight: xs.filter((x) => x.rules === r).length }]; })),
  wholeOffer: { rules: outcome('rules', false), shippedWithQuestions: outcome('ship', true), shippedWithQuestionsNoCopies: outcome('ship', true, (o) => !o.dup) },
  charges: cRows,
  errors: rows.filter((x) => x.ship !== x.truth).map((x) => ({ offer: x.offer, number: x.text, truth: x.truth, predicted: x.ship, confidence: +x.conf.toFixed(3), asked: !x.accepted })),
};
writeFileSync(new URL('independent/results.json', import.meta.url), JSON.stringify(res, null, 1));
const pct = (v) => `${(v * 100).toFixed(1)}%`;
const wo = (c) => `${c.right} | ${c.asked} | ${c.wrong}`;
let md = `# Outside-text pilot: results\n\nRun ${res.date} with the frozen model (hashes checked, see PROTOCOL.md). Regenerate with \`node eval/run_independent.mjs\`.\n\n`;
md += `${res.set.offers} offers from ${res.set.publishers} publishers, ${res.set.numbersFound} numbers found by the finder, ${res.set.tagged} tagged loan terms. ${res.set.nearCopies} offers are near copies of another offer's wording. I wrote the labels, the lenders wrote the text. This is a small pilot, not the 150-offer independent test.\n\n`;
md += `## Labelling every number\n\n| Method | All offers | Without near copies |\n|---|---|---|\n| Keyword rules | ${pct(res.roleAccuracy.rules)} | ${pct(res.roleAccuracy.rulesNoCopies)} |\n| Shipped model head | ${pct(res.roleAccuracy.shipped)} | ${pct(res.roleAccuracy.shippedNoCopies)} |\n\n`;
md += `At the shipped threshold (${res.abstention.threshold}) the model fills ${pct(res.abstention.acceptedShare)} of numbers on its own and is right on ${pct(res.abstention.acceptedAccuracy)} of those. The rest become questions.\n\n`;
md += `## By true role\n\n| Role | Numbers | Model right | Rules right |\n|---|---|---|---|\n`;
for (const [r, v] of Object.entries(res.keyRoles)) md += `| ${r} | ${v.n} | ${v.shippedRight} | ${v.rulesRight} |\n`;
md += `\n## Whole offers (advance, payment, count or term, fee, add-on)\n\n| Method | Right with no questions | Asked, no wrong fill | At least one wrong fill |\n|---|---|---|---|\n| Keyword rules | ${wo(res.wholeOffer.rules)} |\n| Model with questions | ${wo(res.wholeOffer.shippedWithQuestions)} |\n| Model with questions, near copies removed | ${wo(res.wholeOffer.shippedWithQuestionsNoCopies)} |\n\n`;
md += `## Finder coverage\n\n${res.set.taggedMissedByFinder.length ? res.set.taggedMissedByFinder.map((m) => `- ${m.offer}: "${m.text}" (${m.role}) was not returned by the finder`).join('\n') : 'Every tagged number was returned by the finder.'}\n\n`;
md += `## Charges\n\n| Offer | Number | Truth | Model | Rules |\n|---|---|---|---|---|\n${cRows.map((c) => `| ${c.offer} | ${c.text} | ${c.truth} | ${c.model} | ${c.rules} |`).join('\n')}\n\n`;
md += `## Every error\n\n| Offer | Number | Truth | Predicted | Confidence | Asked the user? |\n|---|---|---|---|---|---|\n${res.errors.map((e) => `| ${e.offer} | ${e.number} | ${e.truth} | ${e.predicted} | ${e.confidence} | ${e.asked ? 'yes' : 'no'} |`).join('\n')}\n`;
writeFileSync(new URL('independent/RESULTS.md', import.meta.url), md);
console.log(JSON.stringify({ set: { ...res.set, taggedMissedByFinder: res.set.taggedMissedByFinder.length }, acc: res.roleAccuracy, abst: res.abstention, whole: res.wholeOffer }));
