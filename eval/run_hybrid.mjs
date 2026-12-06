// Scores three readers on a labelled set: keyword rules, the original model and the hybrid.
//   node eval/run_hybrid.mjs dev       the 24-offer outside-text pilot, now the development set (eval/hybrid/)
//   node eval/run_hybrid.mjs holdout   the fresh holdout (eval/external-v2/), refuses to run if any frozen file changed
//   node eval/run_hybrid.mjs freeze    records the hashes of the frozen reader in eval/external-v2/frozen.json
//   node eval/run_hybrid.mjs dev2      the 32-offer holdout, now development data for the revised reader (eval/external-v2-dev/);
//                                      the original frozen holdout results in eval/external-v2/ are left as they were
//   node eval/run_hybrid.mjs freeze3   records the hashes of the revised reader in eval/external-v3/frozen.json
//   node eval/run_hybrid.mjs test3     the fresh test set (eval/external-v3/), refuses to run if any frozen file changed
//   node eval/run_hybrid.mjs dev3      the round 3 set rerun as DEVELOPMENT data for the round 7 conservative default
//                                      (eval/external-v3-dev/). Round 3 informed that default, so this is not a test.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { embed } from '../tools/embed_node.mjs';
import { findNumbers } from '../src/reader/find.js';
import { labelSpans } from '../src/reader/model.js';
import { ruleLabel } from '../src/reader/rules.js';
import { decide, hybridLabel, structuredRole } from '../src/reader/hybrid.js';
import { extractFields } from '../src/ui/extract.js';
import { compute } from '../src/ui/compute.js';
import { labelHash, scorePaths, summarizeFinancial } from './financial.js';

const root = new URL('..', import.meta.url);
const mode = process.argv[2] || 'dev';
const FROZEN_FILES = [
  'models/heads.json', 'models/Xenova/all-MiniLM-L6-v2/onnx/model_quantized.onnx', 'models/Xenova/all-MiniLM-L6-v2/tokenizer.json',
  'src/reader/find.js', 'src/reader/model.js', 'src/reader/rules.js', 'src/reader/roles.js', 'src/reader/hybrid.js',
  'src/ui/extract.js', 'src/ui/compute.js', 'eval/run_hybrid.mjs',
];
// The revised reader also depends on the charge rules (the hybrid now reads them) and the engine behind the verdicts.
const FROZEN_FILES_V3 = [...FROZEN_FILES, 'src/legal/charges.js', 'src/legal/path.js', 'src/engine/apr.js', 'src/engine/grid.js', 'src/engine/dates.js'];
// The next frozen test also covers the confirmation rules and the financial scorer.
const FROZEN_FILES_V4 = [...FROZEN_FILES_V3, 'src/ui/confirm.js', 'eval/financial.js'];
const sha = (f) => createHash('sha256').update(readFileSync(new URL(f, root))).digest('hex');
const frozenPath = new URL(mode === 'test4' || mode === 'freeze4' ? 'external-v4/frozen.json' : mode === 'test3' || mode === 'freeze3' ? 'external-v3/frozen.json' : 'external-v2/frozen.json', import.meta.url);
if (mode === 'freeze4' || mode === 'test4') {
  // The excerpts and their labels must be committed before the reader is frozen or tested, so neither can be tuned to the other.
  const { execSync } = await import('node:child_process');
  const cwd = new URL('.', root).pathname;
  for (const f of ['eval/external-v4/offers.jsonl', 'eval/external-v4/ground-truth.jsonl']) {
    try { execSync(`git ls-files --error-unmatch ${f}`, { cwd, stdio: 'ignore' }); execSync(`git diff --quiet HEAD -- ${f}`, { cwd }); } catch { console.error(`${f} must be committed, unchanged, before ${mode}`); process.exit(3); }
  }
}
if (mode === 'freeze4') {
  const offerPath = 'eval/external-v4/offers.jsonl';
  const truthPath = 'eval/external-v4/ground-truth.jsonl';
  const offers4 = readFileSync(new URL(offerPath, root), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const truths4 = Object.fromEntries(readFileSync(new URL(truthPath, root), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)).map((t) => [t.id, t]));
  const files = Object.fromEntries([...FROZEN_FILES_V4, offerPath, truthPath].map((f) => [f, sha(f)]));
  const labels = Object.fromEntries(offers4.map((o) => [o.id, labelHash(o.text, truths4[o.id] || null)]));
  writeFileSync(frozenPath, JSON.stringify({ frozen: new Date().toISOString(), files, labels, note: 'labels hash the excerpt plus the committed ground-truth record, including canonical financial inputs. Role labels are diagnostic. Settlement and outcomes are scored from those inputs, not by re-parsing them.' }, null, 1) + '\n');
  console.log('frozen', Object.keys(files).length, 'files,', Object.keys(labels).length, 'labelled excerpts');
  process.exit(0);
}
if (mode === 'freeze3') {
  writeFileSync(frozenPath, JSON.stringify({ frozen: new Date().toISOString(), files: Object.fromEntries(FROZEN_FILES_V3.map((f) => [f, sha(f)])) }, null, 1) + '\n');
  console.log('frozen', FROZEN_FILES_V3.length, 'files');
  process.exit(0);
}
if (mode === 'freeze') {
  writeFileSync(frozenPath, JSON.stringify({ frozen: new Date().toISOString(), files: Object.fromEntries(FROZEN_FILES.map((f) => [f, sha(f)])) }, null, 1) + '\n');
  console.log('frozen', FROZEN_FILES.length, 'files');
  process.exit(0);
}
if (mode === 'holdout' || mode === 'test3' || mode === 'test4') {
  const fz = JSON.parse(readFileSync(frozenPath, 'utf8'));
  for (const [f, h] of Object.entries(fz.files)) if (sha(f) !== h) { console.error(`${f} changed since it was frozen`); process.exit(2); }
}
const dir = { holdout: 'external-v2', dev2: 'external-v2', test3: 'external-v3', dev3: 'external-v3', test4: 'external-v4' }[mode] || 'independent';
const outDir = { holdout: 'external-v2', dev2: 'external-v2-dev', test3: 'external-v3', dev3: 'external-v3-dev', test4: 'external-v4/results' }[mode] || 'hybrid';
const isTest = mode === 'holdout' || mode === 'test3' || mode === 'test4';
const jl = (f) => readFileSync(new URL(`${dir}/${f}`, import.meta.url), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
const heads = JSON.parse(readFileSync(new URL('models/heads.json', root)));
const T = heads.role.threshold;
const truthRecordById = Object.fromEntries(jl('ground-truth.jsonl').map((t) => [t.id, t]));
const truthById = Object.fromEntries(Object.entries(truthRecordById).map(([id, t]) => [id, t.spans || []]));
const offers = jl('offers.jsonl');
const KEY = ['advance', 'payment', 'count', 'fee', 'addon', 'term'];

// A candidate the scorer can judge. An open settlement, an unmatched fee schedule, a conflict, or an
// unresolved money figure is a clarification, not an automatic borrowing cost.
function candidateFrom(text, labelled) {
  const fields = extractFields(text, labelled);
  const openNumber = labelled.some((s) => !s.accepted && (KEY.includes(s.role) || KEY.includes(s.suggested)));
  const feeOpen = (fields.charges || []).some((c) => !c.settlement || c.settlement === 'unknown' || c.timing === 'unresolved' || c.textSays === 'conflict' || (c.amountType === 'percentage' && (!c.basis || c.basis === 'unknown')));
  const unsupported = (fields.unsupported || []).length > 0;
  const blocked = openNumber || feeOpen || fields.conflicts.length > 0 || unsupported;
  let result = null;
  if (!blocked) {
    try {
      result = compute({
        advance: fields.advance?.value ?? null, payment: fields.payment?.value ?? null, count: fields.count?.value ?? null,
        frequency: fields.frequency, termDays: fields.termDays?.value ?? null, product: fields.product,
        charges: fields.charges, fundingStart: '2026-12-05', assumeNew: true, conditions: {}, unsupported: fields.unsupported, shapeOk: unsupported ? null : true,
      });
    } catch { /* the candidate could not be calculated */ }
  }
  const ready = !!(result && result.ready);
  return {
    advance: fields.advance?.value ?? null,
    payment: fields.payment?.value ?? null,
    count: fields.count?.value ?? null,
    frequency: fields.frequency,
    charges: (fields.charges || []).map((c) => ({
      name: c.name, amount: c.amount, amountType: c.amountType, percent: c.percent, basis: c.basis,
      dollarAmount: c.dollarAmount, settlement: c.settlement, timing: c.timing, start: c.span?.start ?? null,
    })),
    cost: ready ? result.scenarios.without.cost : null,
    cash: ready ? result.scenarios.without.cash : null,
    repaid: ready ? result.scenarios.without.repaid : null,
    apr: ready && typeof result.point?.out?.aprs?.[0] === 'number' ? result.point.out.aprs[0] : null,
    conflicts: (fields.charges || []).filter((c) => c.textSays === 'conflict').map((c) => ({ kind: 'fee', name: c.name })),
    abstained: unsupported,
    clarification: blocked && !unsupported,
  };
}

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
  // The hybrid as the app runs it, including the charge-category step.
  const hyb = await hybridLabel(o.text, spans, embed, heads, { policy: 'hybrid' });
  // The round 7 default: explicit wording fills on its own; model and keyword readings are suggestions only.
  const cons = await hybridLabel(o.text, spans, embed, heads, { policy: 'conservative' });
  // Ablations: the hybrid with the AI model switched off (structured rules, document checks, keyword rules),
  // and the structured rules alone (they fill only the numbers their wording settles).
  const noModel = decide(o.text, spans, null);
  // Round 8: the app's real fallback when the model is unavailable is the conservative default with no model.
  const fallback = await hybridLabel(o.text, spans, null, null, { policy: 'conservative' });
  const missed = tags.filter((g) => !spans.some((s) => s.start === g.start && s.end === g.end));
  const r = spans.map((s, i) => {
    const t = tags.find((g) => g.start === s.start && g.end === s.end);
    const kw = ruleLabel(o.text, s);
    const st = structuredRole(o.text, s);
    return {
      offer: o.id, publisher: o.publisher, group: o.group, text: s.text, truth: t ? t.role : 'other',
      rules: { role: kw.role, conf: kw.confidence, acc: kw.confidence >= 0.5 },
      model: { role: model[i].role, conf: model[i].confidence, acc: model[i].confidence >= T },
      hybrid: { role: hyb[i].role, conf: ['structured', 'document'].includes(hyb[i].source) ? 2 : hyb[i].confidence, acc: hyb[i].accepted, source: hyb[i].source },
      // Round 8: the structured comparator keeps its semantic metadata so verdicts are rebuilt the way the app would.
      structured: { role: st ? st.role : 'other', conf: st ? 2 : 0, acc: !!st, span: st ? { ...s, ...st, role: st.role, meta: st.meta || (st.semantic ? { semantic: st.semantic } : null) } : null },
      fallback: { role: fallback[i].role, conf: fallback[i].accepted ? 2 : fallback[i].confidence, acc: fallback[i].accepted, span: fallback[i] },
      nomodel: { role: noModel[i].role, conf: ['structured', 'document'].includes(noModel[i].source) ? 2 : noModel[i].confidence, acc: noModel[i].accepted, span: noModel[i] },
      conservative: { role: cons[i].role, conf: cons[i].accepted ? 2 : cons[i].confidence, acc: cons[i].accepted, source: cons[i].source },
      span: s, hspan: hyb[i], cspan: cons[i],
    };
  });
  rows.push(...r);
  // Reference spans are built from my labels alone: no reader's metadata, and the default charge category.
  // Canonical financial inputs are scored separately and are not rebuilt by extractFields.
  // Every excerpt stays in the financial denominator, including one with no expected disposition.
  const record = truthRecordById[o.id];
  const structuredOnly = spans.map((s) => {
    const st = structuredRole(o.text, s);
    return st
      ? { ...s, role: st.role, accepted: true, confidence: 2, semantic: st.semantic, meta: st.meta || { semantic: st.semantic } }
      : { ...s, role: 'other', accepted: false, confidence: 0, meta: null };
  });
  const financial = { id: o.id, ...scorePaths(record, {
    model: candidateFrom(o.text, cons),
    fallback: candidateFrom(o.text, fallback),
    structured: candidateFrom(o.text, structuredOnly),
  }) };
  perOffer.push({ o, spans, rows: r, missed, truthSpans: spans.map((s, i) => ({ ...s, role: r[i].truth, accepted: true, confidence: 1, meta: null })), financial });
}

// Verdict on the 35% line from a set of labelled spans (accepted ones only), funded on a fixed date.
function verdict(text, spans) {
  const f = extractFields(text, spans);
  const clash = (k) => f.conflicts.some((c) => c.role === k || (k === 'termDays' && c.role === 'term'));
  const input = {
    advance: clash('advance') ? null : f.advance?.value ?? null, payment: clash('payment') ? null : f.payment?.value ?? null,
    count: clash('count') ? null : f.count?.value ?? null, frequency: f.frequency, termDays: clash('termDays') ? null : f.termDays?.value ?? null,
    // Unsupported loan shapes are not bypassed: an offer the app would refuse gives no verdict.
    product: f.product, charges: f.charges, fundingStart: '2026-12-05', assumeNew: true, conditions: {}, unsupported: f.unsupported, shapeOk: f.unsupported.length ? null : true,
  };
  let r;
  try { r = compute(input); } catch { return null; }
  return r.ready ? r.grid.verdict : null;
}
const sysSpans = (po, sys, acceptK) => po.spans.map((s, i) => {
  const x = po.rows[i][sys];
  const ok = acceptK ? acceptK.has(po.rows[i]) : x.acc;
  const h = sys === 'hybrid' ? po.rows[i].hspan : sys === 'conservative' ? po.rows[i].cspan : ['nomodel', 'fallback', 'structured'].includes(sys) ? x.span : null;
  return { ...s, role: x.role, accepted: ok, confidence: x.conf, meta: h ? h.meta : null, charge: h ? h.charge : undefined, chargeAccepted: h ? h.chargeAccepted : undefined };
});

function score(sys, keepOffer = () => true, acceptK = null) {
  const pos = perOffer.filter((p) => keepOffer(p.o));
  const rs = pos.flatMap((p) => p.rows);
  const isAcc = (x) => (acceptK ? acceptK.has(x) : x[sys].acc);
  const accRows = rs.filter(isAcc);
  let right = 0, asked = 0, wrong = 0, anyWrong = 0, allRight = 0, questions = 0, vGiven = 0, vWrong = 0, vTruth = 0, vExtra = 0;
  for (const p of pos) {
    const w = p.rows.some((x) => isAcc(x) && x[sys].role !== x.truth && (KEY.includes(x[sys].role) || KEY.includes(x.truth)));
    const q = p.rows.filter((x) => !isAcc(x)).length;
    questions += q;
    if (w) wrong++; else if (q) asked++; else right++;
    if (p.rows.some((x) => isAcc(x) && x[sys].role !== x.truth)) anyWrong++;
    if (p.rows.every((x) => isAcc(x) && x[sys].role === x.truth)) allRight++;
    const tv = verdict(p.o.text, p.truthSpans);
    if (tv) vTruth++;
    const sv = verdict(p.o.text, sysSpans(p, sys, acceptK));
    if (sv && tv) { vGiven++; if (sv !== tv) vWrong++; }
    if (sv && !tv) vExtra++;
  }
  return {
    offers: pos.length, numbers: rs.length,
    accuracy: rs.filter((x) => x[sys].role === x.truth).length / rs.length,
    coverage: accRows.length / rs.length,
    acceptedAccuracy: accRows.length ? accRows.filter((x) => x[sys].role === x.truth).length / accRows.length : null,
    offersWrongFill: wrong, offersAnyWrongAccepted: anyWrong, offersFullyRight: allRight, offersAskedNoWrong: asked, offersRightNoQuestions: right,
    questionsPerOffer: questions / pos.length,
    verdicts: { truthVerdicts: vTruth, givenOnThose: vGiven, wrong: vWrong, givenWithoutReference: vExtra },
  };
}
// Matched abstention: rules and model fill only their k most confident numbers, k = numbers the hybrid fills.
const k = rows.filter((x) => x.hybrid.acc).length;
const topK = (sys) => new Set(rows.map((x, i) => [x, i]).sort((a, b) => b[0][sys].conf - a[0][sys].conf || a[1] - b[1]).slice(0, k).map(([x]) => x));
const systems = ['rules', 'model', 'hybrid'];
const ablation = ['rules', 'model', 'structured', 'nomodel', 'hybrid', ...(['dev3', 'test4'].includes(mode) ? ['conservative', 'fallback'] : [])];
const res = {
  mode, date: new Date().toISOString().slice(0, 10),
  frozen: mode === 'holdout' ? JSON.parse(readFileSync(frozenPath, 'utf8')) : null,
  set: {
    offers: offers.length, publishers: new Set(offers.map((o) => o.publisher)).size, templateGroups: new Set(offers.map((o) => o.group)).size,
    numbersFound: rows.length, tagged: perOffer.reduce((a, p) => a + (truthById[p.o.id] || []).length, 0),
    taggedMissedByFinder: perOffer.flatMap((p) => p.missed.map((m) => ({ offer: p.o.id, text: m.text, role: m.role }))),
  },
  shipped: Object.fromEntries(systems.map((s) => [s, score(s)])),
  ablation: Object.fromEntries(ablation.map((s) => [s, score(s)])),
  ablationMatched: { k, ...Object.fromEntries(['rules', 'model', 'nomodel'].map((s) => [s, score(s, () => true, topK(s))])), hybrid: score('hybrid') },
  onePerTemplate: Object.fromEntries(systems.map((s) => [s, score(s, (o) => firstOfGroup.has(o.id))])),
  matched: { k, ...Object.fromEntries(['rules', 'model'].map((s) => [s, score(s, () => true, topK(s))])), hybrid: score('hybrid') },
  byPublisher: [...new Set(offers.map((o) => o.publisher))].map((pub) => ({ publisher: pub, ...Object.fromEntries(systems.map((s) => { const x = score(s, (o) => o.publisher === pub); return [s, { offers: x.offers, numbers: x.numbers, accuracy: x.accuracy, offersWrongFill: x.offersWrongFill }]; })) })),
  groups: Object.entries(offers.reduce((a, o) => ((a[o.group] = a[o.group] || []).push(o.id), a), {})).filter(([, ids]) => ids.length > 1).map(([g, ids]) => ({ group: g, offers: ids })),
  // The model's current job: suggestions for numbers the default leaves unresolved (with the model available).
  financial: perOffer.map((p) => p.financial),
  financialSummary: summarizeFinancial(perOffer.map((p) => p.financial)),
  suggestions: (() => {
    const sg = rows.filter((x) => x.cspan?.source === 'suggestion');
    const bucket = (roleOf) => {
      const list = sg.filter((x) => roleOf(x));
      return {
        count: list.length,
        right: list.filter((x) => roleOf(x) === x.truth).length,
        wrongMoneyChanging: list.filter((x) => roleOf(x) !== x.truth && KEY.includes(roleOf(x))).length,
      };
    };
    return {
      count: sg.length,
      right: sg.filter((x) => x.cspan.suggested === x.truth).length,
      wrongMoneyChanging: sg.filter((x) => x.cspan.suggested !== x.truth && KEY.includes(x.cspan.suggested)).length,
      model: bucket((x) => x.cspan?.readings?.model?.role || null),
      keyword: bucket((x) => x.cspan?.readings?.rules?.role || null),
    };
  })(),
  hybridSources: rows.reduce((a, x) => ((a[x.hybrid.source] = (a[x.hybrid.source] || 0) + 1), a), {}),
  hybridAsked: rows.filter((x) => !x.hybrid.acc).map((x) => ({ offer: x.offer, number: x.text, truth: x.truth, hybrid: x.hybrid.role, source: x.hybrid.source, model: x.model.role, rules: x.rules.role })),
  hybridErrors: rows.filter((x) => x.hybrid.role !== x.truth).map((x) => ({ offer: x.offer, number: x.text, truth: x.truth, hybrid: x.hybrid.role, source: x.hybrid.source, filled: x.hybrid.acc, model: x.model.role, rules: x.rules.role })),
};
mkdirSync(new URL(`${outDir}/`, import.meta.url), { recursive: true });
writeFileSync(new URL(`${outDir}/results.json`, import.meta.url), JSON.stringify(res, null, 1) + '\n');
if (mode === 'dev3' || mode === 'test4') {
  const p = (v) => (v == null ? 'n/a' : `${(v * 100).toFixed(1)}%`);
  const n = res.set.numbersFound;
  const row = (name, x) => `| ${name} | ${Math.round(x.accuracy * n)}/${n}, ${p(x.accuracy)} | ${Math.round(x.coverage * n)}/${n}, ${p(x.coverage)} | ${p(x.acceptedAccuracy)} | ${Math.round(x.coverage * n) - Math.round((x.acceptedAccuracy ?? 0) * x.coverage * n)} | ${x.offersWrongFill} of ${x.offers} | ${x.offersAnyWrongAccepted} of ${x.offers} | ${x.offersFullyRight} of ${x.offers} | ${(x.questionsPerOffer * x.offers).toFixed(0)} | ${x.verdicts.wrong} of ${x.verdicts.givenOnThose} (reference has ${x.verdicts.truthVerdicts}); ${x.verdicts.givenWithoutReference} without a reference verdict |`;
  const A = res.ablation;
  let md = mode === 'test4'
    ? `# Fresh frozen test (round 4 set)\n\nGenerated ${res.date} by \`node eval/run_hybrid.mjs test4\`. The excerpts and labels in \`eval/external-v4/\` were committed before the reader was frozen (\`eval/external-v4/frozen.json\`), and this run refused to start unless every frozen file was unchanged. Labels are mine (the builder's).\n\n`
    : `# Round 3 set rerun as development data for the round 7 default\n\nGenerated ${res.date} by \`node eval/run_hybrid.mjs dev3\`. This is **not a test**. The round 7 conservative default was chosen after seeing the round 3 results, and its reader fixes were written from the round 3 failure categories (percentage fees, net proceeds, ranges, totals). The frozen round 3 results in \`eval/external-v3/RESULTS.md\` are unchanged and remain the only test of the reader that was frozen for that set. Labels are mine (the builder's).\n\n`;
  md += `${res.set.offers} offers, ${res.set.publishers} publishers, ${n} numbers found, ${res.set.tagged} tagged loan terms. Verdicts use a fixed funding date of December 5, 2026, the date this harness has always used.\n\n`;
  md += `| Reader | Label accuracy (all numbers, including ones left for the user) | Labels accepted automatically | Accepted labels that are right | Incorrect accepted labels | Offers with at least one wrong automatic money-changing label (6 roles) | Offers with any incorrect accepted label (all roles) | Offers with every number accepted and right | Questions across the set | Wrong 35% verdicts |\n|---|---|---|---|---|---|---|---|---|---|\n`;
  md += [['Keyword rules', A.rules], ['Original AI model', A.model], ['Structured rules alone', A.structured], ['Old hybrid with the AI model off (not the app\'s fallback)', A.nomodel], ['Round 3 hybrid (frozen policy, current reader code)', A.hybrid], ['Conservative default with the model (what the app runs)', A.conservative], ['Conservative default with the model unavailable (the app\'s fallback)', A.fallback]].map(([a, b]) => row(a, b)).join('\n') + '\n\n';
  md += `"Structured rules alone" accepts every number its wording rules settle and nothing else. The round 7 default runs the same structured rules through the app's real path (document checks, charge settlement and categories); numbers no reader calls a money-changing term are kept out of the calculation, and the rest are left as suggestions for the user. A suggestion the user accepts is not counted here.\n\nRound 8 changes to this harness: the fallback row is the app's real path with the model unavailable (the conservative default with no model), and the old "hybrid with the AI model off" row is kept only for comparison with earlier rounds. The structured comparator now keeps its semantic metadata when verdicts are rebuilt. In round 8 the fallback was changed to ask about any dollar figure no explicit wording settles instead of keeping it out silently; that change was made while looking at this set, so the fallback row is development data too.\n`;
  const sg = res.suggestions;
  md += `\nSuggestions left for the user by the default with the model available: ${sg.count}. Model suggestions: ${sg.model.right} of ${sg.model.count} match the label; ${sg.model.wrongMoneyChanging} suggest a wrong money-changing role. Keyword suggestions: ${sg.keyword.right} of ${sg.keyword.count} match the label; ${sg.keyword.wrongMoneyChanging} suggest a wrong money-changing role. Model suggestions and keyword suggestions are reported separately. Role accuracy above is a diagnostic. It is not the financial score.\n`;
  const fin = res.financial || [];
  const sum = res.financialSummary || summarizeFinancial(fin);
  const cell = (path, key) => sum.byPath?.[path]?.[key] ?? 0;
  md += `\n## Financial outcomes\n\nEvery excerpt needs an explicit disposition (\`calculate\`, \`clarify\`, or \`abstain\`). An excerpt without one stays in the denominator and is not a correct automatic result. Reference dollars are computed from each record's \`expected\` inputs through the calculation engine. The scorer checks the payment schedule, principal, payment amount and count, repaid amount, borrowing cost, net cash, APR, fee timing, percentage basis, one-to-one charges, and kept conflicts. Safe clarification is counted apart from a correct automatic calculation. The model-available path and the fallback are both scored. The structured baseline is included for comparison.\n\n`;
  md += `Scored excerpts: ${sum.excerpts}. Missing disposition: ${sum.missingDisposition}. Where the model-available path and the fallback agree: correct automatic ${sum.correct}; safe clarification ${sum.clarification}; matched abstention ${sum.abstain}. A path was an unexpected abstention on ${sum.unexpectedAbstention} excerpts and incorrect on ${sum.incorrect}.\n\n`;
  md += `| Path | Correct automatic | Safe clarification | Matched abstention | Unexpected abstention | Incorrect | Invalid expected |\n|---|---:|---:|---:|---:|---:|---:|\n`;
  md += `| Model available | ${cell('model', 'correct')} | ${cell('model', 'clarification')} | ${cell('model', 'abstain')} | ${cell('model', 'unexpected_abstention')} | ${cell('model', 'incorrect')} | ${cell('model', 'invalid_expected')} |\n`;
  md += `| Fallback | ${cell('fallback', 'correct')} | ${cell('fallback', 'clarification')} | ${cell('fallback', 'abstain')} | ${cell('fallback', 'unexpected_abstention')} | ${cell('fallback', 'incorrect')} | ${cell('fallback', 'invalid_expected')} |\n`;
  md += `| Structured baseline | ${cell('structured', 'correct')} | ${cell('structured', 'clarification')} | ${cell('structured', 'abstain')} | ${cell('structured', 'unexpected_abstention')} | ${cell('structured', 'incorrect')} | ${cell('structured', 'invalid_expected')} |\n\n`;
  const fails = fin.filter((f) => !f.ok);
  const failLine = (f) => {
    const bits = ['model', 'fallback', 'structured'].map((name) => {
      const p = f.paths?.[name];
      return `${name}: ${p?.bucket || 'missing'}${p?.issues?.length ? ` (${p.issues.join('; ')})` : ''}`;
    });
    return `- ${f.id}${f.missingDisposition ? ' (missing disposition)' : ''}: ${bits.join('; ')}`;
  };
  md += `Not a pass:\n\n${fails.length ? fails.map(failLine).join('\n') : 'None.'}\n`;
  writeFileSync(new URL(`${outDir}/RESULTS.md`, import.meta.url), md);
  console.log(md);
  process.exit(0);
}
const pct = (v) => (v == null ? 'n/a' : `${(v * 100).toFixed(1)}%`);
const line = (name, x) => `| ${name} | ${pct(x.accuracy)} | ${pct(x.coverage)} | ${pct(x.acceptedAccuracy)} | ${x.offersWrongFill} of ${x.offers} | ${x.questionsPerOffer.toFixed(2)} | ${x.verdicts.wrong} of ${x.verdicts.givenOnThose} |`;
const head = '| Reader | Labels right (all numbers) | Filled without asking | Right when filled | Offers with a wrong fill | Questions per offer | Wrong 35% verdicts (of verdicts given) |\n|---|---|---|---|---|---|---|\n';
const table = (o) => head + [['Keyword rules', o.rules], ['Original AI model', o.model], ['Hybrid', o.hybrid]].map(([n, x]) => line(n, x)).join('\n') + '\n';
const titles = { holdout: 'Fresh holdout', test3: 'Fresh test set (round 3)', dev2: 'The 32-offer holdout, rerun as development data for the revised reader', dev: 'Development set (the 24-offer pilot)' };
let md = `# ${titles[mode]}: rules vs original model vs hybrid\n\n`;
md += `Generated ${res.date} by \`node eval/run_hybrid.mjs ${mode}\`. ${res.set.offers} offers, ${res.set.publishers} publishers, ${res.set.templateGroups} wording templates (near copies grouped), ${res.set.numbersFound} numbers found, ${res.set.tagged} tagged loan terms. I wrote the labels.\n\n`;
if (mode === 'dev2') md += `The revised reader's semantic types and document checks were written while looking at this set's errors, so these numbers are a development score, not a test. The original frozen-reader results on this set are unchanged in \`eval/external-v2/RESULTS.md\`. The fresh test set is in \`eval/external-v3/\`.\n\n`;
else if (mode === 'dev') md += `The hybrid's structured rules were written while looking at this set's errors, so these numbers are a development score, not a test. The fresh holdout is in \`eval/external-v2/\`.\n\n`;
else if (isTest) md += `The reader files were frozen and hashed (\`frozen.json\`) before these offers were collected, and the labels were committed before this script was first run on them.\n\n`;
md += `## As shipped\n\nRules fill a number when their score share is at least 0.5 (the app's fallback), the model fills at its shipped threshold (${T}), the hybrid fills structured matches and numbers where the model and the rules agree.\n\n${table(res.shipped)}\n`;
md += `## Matched abstention\n\nThe rules and the model fill only their ${k} most confident numbers, the same number the hybrid fills, so the comparison is at equal coverage.\n\n${table(res.matched)}\n`;
const abl = (o) => head + [['Keyword rules', o.rules], ['Original AI model', o.model], ['Structured rules alone', o.structured], ['Hybrid with the AI model off (structured + document checks + keyword rules)', o.nomodel], ['Full hybrid', o.hybrid]].filter(([, x]) => x).map(([n, x]) => line(n, x)).join('\n') + '\n';
md += `## What the AI model adds (ablation)\n\nThe same numbers read five ways. "Hybrid with the AI model off" is the app's own fallback before the model loads. The difference between it and the full hybrid is what the local AI model contributes.\n\n${abl(res.ablation)}\nAt equal coverage (each reader fills only its ${k} most confident numbers, the number the full hybrid fills):\n\n${abl(res.ablationMatched)}\n`;
md += `## One offer per wording template\n\n${table(res.onePerTemplate)}\n`;
md += `"Wrong 35% verdicts" counts offers where the reader's own filled numbers were enough to run the 35% grid and the verdict differed from the verdict on my labels, funded December 5, 2026. On my labels ${res.shipped.hybrid.verdicts.truthVerdicts} of ${res.set.offers} offers give a verdict; the full hybrid's own filled numbers gave a verdict on ${res.shipped.hybrid.verdicts.givenOnThose} of those. Reference inputs are built from my labels only (no reader metadata), unsupported loan shapes are not bypassed, and the hybrid's own charge categories are used.\n\n`;
md += `## By publisher\n\n| Publisher | Offers | Rules right | Model right | Hybrid right | Hybrid offers with a wrong fill |\n|---|---|---|---|---|---|\n${res.byPublisher.map((p) => `| ${p.publisher} | ${p.hybrid.offers} | ${pct(p.rules.accuracy)} | ${pct(p.model.accuracy)} | ${pct(p.hybrid.accuracy)} | ${p.hybrid.offersWrongFill} |`).join('\n')}\n\n`;
md += `## Template groups with more than one offer\n\n${res.groups.length ? res.groups.map((g) => `- ${g.group}: ${g.offers.join(', ')}`).join('\n') : 'None.'}\n\n`;
md += `## Finder coverage\n\n${res.set.taggedMissedByFinder.length ? res.set.taggedMissedByFinder.map((m) => `- ${m.offer}: "${m.text}" (${m.role}) was not returned by the finder`).join('\n') : 'Every tagged number was returned by the finder.'}\n\n`;
md += `## Every hybrid error\n\n| Offer | Number | Truth | Hybrid | How | Filled without asking? | Model | Rules |\n|---|---|---|---|---|---|---|---|\n${res.hybridErrors.map((e) => `| ${e.offer} | ${e.number} | ${e.truth} | ${e.hybrid} | ${e.source} | ${e.filled ? 'yes' : 'no, asked'} | ${e.model} | ${e.rules} |`).join('\n')}\n`;
writeFileSync(new URL(`${outDir}/RESULTS.md`, import.meta.url), md);
console.log(JSON.stringify({ shipped: res.shipped, matched: res.matched, set: { ...res.set, taggedMissedByFinder: res.set.taggedMissedByFinder.length } }, null, 0));
