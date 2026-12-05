// Scores three readers on a labelled set: keyword rules, the original model and the hybrid.
//   node eval/run_hybrid.mjs dev       the 24-offer outside-text pilot, now the development set (eval/hybrid/)
//   node eval/run_hybrid.mjs holdout   the fresh holdout (eval/external-v2/), refuses to run if any frozen file changed
//   node eval/run_hybrid.mjs freeze    records the hashes of the frozen reader in eval/external-v2/frozen.json
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { embed } from '../tools/embed_node.mjs';
import { findNumbers } from '../src/reader/find.js';
import { labelSpans } from '../src/reader/model.js';
import { ruleLabel } from '../src/reader/rules.js';
import { decide } from '../src/reader/hybrid.js';
import { extractFields } from '../src/ui/extract.js';
import { compute } from '../src/ui/compute.js';

const root = new URL('..', import.meta.url);
const mode = process.argv[2] || 'dev';
const FROZEN_FILES = [
  'models/heads.json', 'models/Xenova/all-MiniLM-L6-v2/onnx/model_quantized.onnx', 'models/Xenova/all-MiniLM-L6-v2/tokenizer.json',
  'src/reader/find.js', 'src/reader/model.js', 'src/reader/rules.js', 'src/reader/roles.js', 'src/reader/hybrid.js',
  'src/ui/extract.js', 'src/ui/compute.js', 'eval/run_hybrid.mjs',
];
const sha = (f) => createHash('sha256').update(readFileSync(new URL(f, root))).digest('hex');
const frozenPath = new URL('external-v2/frozen.json', import.meta.url);
if (mode === 'freeze') {
  writeFileSync(frozenPath, JSON.stringify({ frozen: new Date().toISOString(), files: Object.fromEntries(FROZEN_FILES.map((f) => [f, sha(f)])) }, null, 1) + '\n');
  console.log('frozen', FROZEN_FILES.length, 'files');
  process.exit(0);
}
if (mode === 'holdout') {
  const fz = JSON.parse(readFileSync(frozenPath, 'utf8'));
  for (const [f, h] of Object.entries(fz.files)) if (sha(f) !== h) { console.error(`${f} changed since it was frozen`); process.exit(2); }
}
const dir = mode === 'holdout' ? 'external-v2' : 'independent';
const outDir = mode === 'holdout' ? 'external-v2' : 'hybrid';
const jl = (f) => readFileSync(new URL(`${dir}/${f}`, import.meta.url), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
const heads = JSON.parse(readFileSync(new URL('models/heads.json', root)));
const T = heads.role.threshold;
const truthById = Object.fromEntries(jl('ground-truth.jsonl').map((t) => [t.id, t.spans]));
const offers = jl('offers.jsonl');
const KEY = ['advance', 'payment', 'count', 'fee', 'addon', 'term'];

// Near-duplicate templates: word sets with digits blanked, Jaccard similarity of 0.5 or more, grouped transitively.
const words = (t) => new Set(t.toLowerCase().replace(/\d[\d,.]*/g, '0').split(/[^a-z0]+/).filter((w) => w.length > 1));
const jac = (a, b) => { let i = 0; for (const x of a) if (b.has(x)) i++; return i / (a.size + b.size - i || 1); };
const parent = offers.map((_, i) => i);
const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
const ws = offers.map((o) => words(o.text));
for (let i = 0; i < offers.length; i++) for (let j = 0; j < i; j++) if (jac(ws[i], ws[j]) >= 0.5) parent[find(i)] = find(j);
offers.forEach((o, i) => { o.group = `G${find(i) + 1}`; });
const firstOfGroup = new Set(Object.values(Object.fromEntries(offers.slice().reverse().map((o) => [o.group, o.id]))));

const rows = [];
const perOffer = [];
for (const o of offers) {
  const tags = truthById[o.id] || [];
  const spans = findNumbers(o.text);
  const model = await labelSpans(o.text, spans, embed, heads.role, null);
  const hyb = decide(o.text, spans, model, T);
  const missed = tags.filter((g) => !spans.some((s) => s.start === g.start && s.end === g.end));
  const r = spans.map((s, i) => {
    const t = tags.find((g) => g.start === s.start && g.end === s.end);
    const kw = ruleLabel(o.text, s);
    return {
      offer: o.id, publisher: o.publisher, group: o.group, text: s.text, truth: t ? t.role : 'other',
      rules: { role: kw.role, conf: kw.confidence, acc: kw.confidence >= 0.5 },
      model: { role: model[i].role, conf: model[i].confidence, acc: model[i].confidence >= T },
      hybrid: { role: hyb[i].role, conf: hyb[i].source === 'structured' ? 2 : hyb[i].confidence, acc: hyb[i].accepted, source: hyb[i].source },
      span: s, hspan: hyb[i],
    };
  });
  rows.push(...r);
  perOffer.push({ o, spans, rows: r, missed, truthSpans: spans.map((s, i) => ({ ...s, role: r[i].truth, accepted: true, confidence: 1, meta: hyb[i].meta })) });
}

// Verdict on the 35% line from a set of labelled spans (accepted ones only), funded on a fixed date.
function verdict(text, spans) {
  const f = extractFields(text, spans);
  const clash = (k) => f.conflicts.some((c) => c.role === k || (k === 'termDays' && c.role === 'term'));
  const input = {
    advance: clash('advance') ? null : f.advance?.value ?? null, payment: clash('payment') ? null : f.payment?.value ?? null,
    count: clash('count') ? null : f.count?.value ?? null, frequency: f.frequency, termDays: clash('termDays') ? null : f.termDays?.value ?? null,
    product: f.product, charges: f.charges, fundingStart: '2026-12-05', assumeNew: true, conditions: {}, unsupported: [], shapeOk: true,
  };
  let r;
  try { r = compute(input); } catch { return null; }
  return r.ready ? r.grid.verdict : null;
}
const sysSpans = (po, sys, acceptK) => po.spans.map((s, i) => {
  const x = po.rows[i][sys];
  const ok = acceptK ? acceptK.has(po.rows[i]) : x.acc;
  return { ...s, role: x.role, accepted: ok, confidence: x.conf, meta: sys === 'hybrid' ? po.rows[i].hspan.meta : null };
});

function score(sys, keepOffer = () => true, acceptK = null) {
  const pos = perOffer.filter((p) => keepOffer(p.o));
  const rs = pos.flatMap((p) => p.rows);
  const isAcc = (x) => (acceptK ? acceptK.has(x) : x[sys].acc);
  const accRows = rs.filter(isAcc);
  let right = 0, asked = 0, wrong = 0, questions = 0, vGiven = 0, vWrong = 0, vTruth = 0;
  for (const p of pos) {
    const w = p.rows.some((x) => isAcc(x) && x[sys].role !== x.truth && (KEY.includes(x[sys].role) || KEY.includes(x.truth)));
    const q = p.rows.filter((x) => !isAcc(x)).length;
    questions += q;
    if (w) wrong++; else if (q) asked++; else right++;
    const tv = verdict(p.o.text, p.truthSpans);
    if (tv) vTruth++;
    const sv = verdict(p.o.text, sysSpans(p, sys, acceptK));
    if (sv && tv) { vGiven++; if (sv !== tv) vWrong++; }
  }
  return {
    offers: pos.length, numbers: rs.length,
    accuracy: rs.filter((x) => x[sys].role === x.truth).length / rs.length,
    coverage: accRows.length / rs.length,
    acceptedAccuracy: accRows.length ? accRows.filter((x) => x[sys].role === x.truth).length / accRows.length : null,
    offersWrongFill: wrong, offersAskedNoWrong: asked, offersRightNoQuestions: right,
    questionsPerOffer: questions / pos.length,
    verdicts: { truthVerdicts: vTruth, givenOnThose: vGiven, wrong: vWrong },
  };
}
// Matched abstention: rules and model fill only their k most confident numbers, k = numbers the hybrid fills.
const k = rows.filter((x) => x.hybrid.acc).length;
const topK = (sys) => new Set(rows.map((x, i) => [x, i]).sort((a, b) => b[0][sys].conf - a[0][sys].conf || a[1] - b[1]).slice(0, k).map(([x]) => x));
const systems = ['rules', 'model', 'hybrid'];
const res = {
  mode, date: new Date().toISOString().slice(0, 10),
  frozen: mode === 'holdout' ? JSON.parse(readFileSync(frozenPath, 'utf8')) : null,
  set: {
    offers: offers.length, publishers: new Set(offers.map((o) => o.publisher)).size, templateGroups: new Set(offers.map((o) => o.group)).size,
    numbersFound: rows.length, tagged: perOffer.reduce((a, p) => a + (truthById[p.o.id] || []).length, 0),
    taggedMissedByFinder: perOffer.flatMap((p) => p.missed.map((m) => ({ offer: p.o.id, text: m.text, role: m.role }))),
  },
  shipped: Object.fromEntries(systems.map((s) => [s, score(s)])),
  onePerTemplate: Object.fromEntries(systems.map((s) => [s, score(s, (o) => firstOfGroup.has(o.id))])),
  matched: { k, ...Object.fromEntries(['rules', 'model'].map((s) => [s, score(s, () => true, topK(s))])), hybrid: score('hybrid') },
  byPublisher: [...new Set(offers.map((o) => o.publisher))].map((pub) => ({ publisher: pub, ...Object.fromEntries(systems.map((s) => { const x = score(s, (o) => o.publisher === pub); return [s, { offers: x.offers, numbers: x.numbers, accuracy: x.accuracy, offersWrongFill: x.offersWrongFill }]; })) })),
  groups: Object.entries(offers.reduce((a, o) => ((a[o.group] = a[o.group] || []).push(o.id), a), {})).filter(([, ids]) => ids.length > 1).map(([g, ids]) => ({ group: g, offers: ids })),
  hybridSources: rows.reduce((a, x) => ((a[x.hybrid.source] = (a[x.hybrid.source] || 0) + 1), a), {}),
  hybridErrors: rows.filter((x) => x.hybrid.role !== x.truth).map((x) => ({ offer: x.offer, number: x.text, truth: x.truth, hybrid: x.hybrid.role, source: x.hybrid.source, filled: x.hybrid.acc, model: x.model.role, rules: x.rules.role })),
};
writeFileSync(new URL(`${outDir}/results.json`, import.meta.url), JSON.stringify(res, null, 1) + '\n');
const pct = (v) => (v == null ? 'n/a' : `${(v * 100).toFixed(1)}%`);
const line = (name, x) => `| ${name} | ${pct(x.accuracy)} | ${pct(x.coverage)} | ${pct(x.acceptedAccuracy)} | ${x.offersWrongFill} of ${x.offers} | ${x.questionsPerOffer.toFixed(2)} | ${x.verdicts.wrong} of ${x.verdicts.givenOnThose} |`;
const head = '| Reader | Labels right (all numbers) | Filled without asking | Right when filled | Offers with a wrong fill | Questions per offer | Wrong 35% verdicts (of verdicts given) |\n|---|---|---|---|---|---|---|\n';
const table = (o) => head + [['Keyword rules', o.rules], ['Original AI model', o.model], ['Hybrid', o.hybrid]].map(([n, x]) => line(n, x)).join('\n') + '\n';
let md = `# ${mode === 'holdout' ? 'Fresh holdout' : 'Development set (the 24-offer pilot)'}: rules vs original model vs hybrid\n\n`;
md += `Generated ${res.date} by \`node eval/run_hybrid.mjs ${mode}\`. ${res.set.offers} offers, ${res.set.publishers} publishers, ${res.set.templateGroups} wording templates (near copies grouped), ${res.set.numbersFound} numbers found, ${res.set.tagged} tagged loan terms. I wrote the labels.\n\n`;
if (mode === 'dev') md += `The hybrid's structured rules were written while looking at this set's errors, so these numbers are a development score, not a test. The fresh holdout is in \`eval/external-v2/\`.\n\n`;
else md += `The reader files were frozen and hashed (\`frozen.json\`) before these offers were collected, and the labels were committed before this script was first run on them.\n\n`;
md += `## As shipped\n\nRules fill a number when their score share is at least 0.5 (the app's fallback), the model fills at its shipped threshold (${T}), the hybrid fills structured matches and numbers where the model and the rules agree.\n\n${table(res.shipped)}\n`;
md += `## Matched abstention\n\nThe rules and the model fill only their ${k} most confident numbers, the same number the hybrid fills, so the comparison is at equal coverage.\n\n${table(res.matched)}\n`;
md += `## One offer per wording template\n\n${table(res.onePerTemplate)}\n`;
md += `"Wrong 35% verdicts" counts offers where the reader's own filled numbers were enough to run the 35% grid and the verdict differed from the verdict on my labels, funded December 5, 2026. Offers where a reader left a needed number to the user give no verdict, so they are not counted as wrong.\n\n`;
md += `## By publisher\n\n| Publisher | Offers | Rules right | Model right | Hybrid right | Hybrid offers with a wrong fill |\n|---|---|---|---|---|---|\n${res.byPublisher.map((p) => `| ${p.publisher} | ${p.hybrid.offers} | ${pct(p.rules.accuracy)} | ${pct(p.model.accuracy)} | ${pct(p.hybrid.accuracy)} | ${p.hybrid.offersWrongFill} |`).join('\n')}\n\n`;
md += `## Template groups with more than one offer\n\n${res.groups.length ? res.groups.map((g) => `- ${g.group}: ${g.offers.join(', ')}`).join('\n') : 'None.'}\n\n`;
md += `## Finder coverage\n\n${res.set.taggedMissedByFinder.length ? res.set.taggedMissedByFinder.map((m) => `- ${m.offer}: "${m.text}" (${m.role}) was not returned by the finder`).join('\n') : 'Every tagged number was returned by the finder.'}\n\n`;
md += `## Every hybrid error\n\n| Offer | Number | Truth | Hybrid | How | Filled without asking? | Model | Rules |\n|---|---|---|---|---|---|---|---|\n${res.hybridErrors.map((e) => `| ${e.offer} | ${e.number} | ${e.truth} | ${e.hybrid} | ${e.source} | ${e.filled ? 'yes' : 'no, asked'} | ${e.model} | ${e.rules} |`).join('\n')}\n`;
writeFileSync(new URL(`${outDir}/RESULTS.md`, import.meta.url), md);
console.log(JSON.stringify({ shipped: res.shipped, matched: res.matched, set: { ...res.set, taggedMissedByFinder: res.set.taggedMissedByFinder.length } }, null, 0));
