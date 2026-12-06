import { findNumbers } from '../reader/find.js';
import { hybridLabel } from '../reader/hybrid.js';
import { ROLES, ROLE_LABEL } from '../reader/roles.js';
import { CHARGE_RULES } from '../legal/charges.js';
import { PAYDAY_CONDITIONS, PAYDAY_CHARGE_GROUPS } from '../legal/path.js';
import { REVIEW_STATUS } from '../legal/sources.js';
import { extractFields, checkStatedTotals, SETTLEMENTS } from './extract.js';
import { compute, money, validateInput } from './compute.js';
import { confirmationBlockers, confirmButtonState, tryConfirm, reviewItems, isReviewed, markReviewed, chargeKey, totalsSig, confirmationStatus, CONFLICT_STATUS, FEE_CONFLICT_STATUS, feeConflictSig, clashingCharges, scopedVerdict } from './confirm.js';
import { comparisonHtml } from './compare.js';
import { createModelGate } from './model-cache.js';
import { modelSuggestion, modelScoreDetail, separateChargeNote } from './wording.js';
import { SAMPLES, SAMPLE_FUNDING } from './samples.js';
import { buildReport } from './report.js';
import { redactionPreview } from './mask.js';

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const FREQS = [['weekly', 'Weekly'], ['biweekly', 'Every two weeks'], ['semimonthly', 'Twice a month'], ['monthly', 'Monthly'], ['single', 'One payment']];
const PRODUCTS = [['instalment', 'Consumer instalment loan'], ['payday', 'Payday loan'], ['line_of_credit', 'Line of credit'], ['card', 'Credit card'], ['mortgage', 'Mortgage'], ['pawn', 'Pawn loan'], ['commercial', 'Business loan'], ['tax_rebate', 'Tax refund discounting']];

const state = { model: null, heads: null, offers: {} };
const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
window.__aprx = state; // read by the browser tests
state.tryConfirm = tryConfirm;
state.confirmationBlockers = confirmationBlockers;

$('#reviewStatus').textContent = REVIEW_STATUS;

// ---------- model loading (the engine, the rules reader and the manual form work before this finishes) ----------
const MODEL_TIMEOUT_MS = 120000;
const modelGate = createModelGate();
let offlineInfo = null;
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('model load timed out')), ms))]);
function modelBadge() {
  const badge = $('#badge-model');
  if (state.model) {
    badge.textContent = state.modelCached ? 'Model ready offline (suggestions only)' : 'Model: ready on this device (suggestions only)';
    badge.classList.add('ok');
  }
}
async function cacheLoadedModel() {
  if (!offlineInfo?.model || !await modelGate.ready(() => !!state.model)) return;
  await fillCache(offlineInfo.version, offlineInfo.model);
  navigator.serviceWorker?.controller?.postMessage('status');
}
async function loadModel() {
  const badge = $('#badge-model');
  const retry = $('#retryModel');
  modelGate.begin();
  if (retry) retry.hidden = true;
  badge.textContent = 'Model: loading; the calculator works now';
  badge.classList.remove('ok');
  let lastErr;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await withTimeout((async () => {
        const heads = await (await fetch(new URL('../../models/heads.json', import.meta.url))).json();
        const { loadEmbedder } = await import('./embedder.js');
        const embed = await loadEmbedder();
        await embed(['warm up']);
        state.heads = heads;
        state.model = embed;
      })(), MODEL_TIMEOUT_MS);
      modelBadge();
      // Re-read offers labelled before the model was ready, unless the user has already answered, edited or is
      // typing in something: their work is kept, and they can press Read again to use the model.
      let kept = false;
      for (const id of Object.keys(state.offers)) {
        const o = state.offers[id];
        if (o.source !== 'rules') continue;
        const busy = document.activeElement && document.activeElement.closest?.("#forms");
        if (o.touched || busy) { o.modelReady = true; kept = true; } else await read(id, { sample: o.sample });
      }
      if (kept) renderForms();
      modelGate.finish(true);
      await cacheLoadedModel();
      return;
    } catch (e) {
      lastErr = e;
      await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
    }
  }
  console.error(lastErr);
  badge.textContent = 'Model unavailable; rules-only reader active';
  if (retry) retry.hidden = false;
  modelGate.finish(false);
}
$('#retryModel')?.addEventListener('click', async () => {
  await loadModel();
  if (state.model) navigator.serviceWorker?.controller?.postMessage('info');
});

// ---------- reading ----------
async function label(text) {
  // Structured rules first, then the AI model and the keyword rules, which must agree on loan terms.
  const spans = await hybridLabel(text, findNumbers(text), state.model, state.heads);
  return { spans, source: state.model ? 'model' : 'rules' };
}

async function read(id, opts = {}) {
  const text = $(`#text${id}`).value.trim();
  if (!text) { $(`#text${id}`).focus(); return; }
  const { spans, source } = await label(text);
  const prev = state.offers[id];
  // Samples use their documented fictional funding date. A real offer uses today unless the user typed a date.
  const isSample = !!opts.sample && text === SAMPLES[id];
  const fundingStart = isSample ? SAMPLE_FUNDING : prev?.fundingTyped ? prev.input.fundingStart : todayIso();
  const o = { id, text, spans, source, sample: isSample, fundingTyped: !isSample && !!prev?.fundingTyped, answers: {}, typed: {}, reviewed: {}, input: { fundingStart, assumeNew: true, conditions: {} } };
  state.offers[id] = o;
  deriveFields(o);
  renderForms();
  recompute();
}

function deriveFields(o) {
  const spans = o.spans.map((s) => (o.answers[s.start] ? { ...s, role: o.answers[s.start], accepted: true, confirmed: true } : s));
  o.labelled = spans;
  const f = extractFields(o.text, spans);
  o.fields = f;
  const keep = o.input;
  const resolved = o.resolved || {};
  const clash = (role) => f.conflicts.some((c) => c.role === role);
  // A value the user typed is never overwritten when another label is corrected or the model finishes loading.
  const typed = o.typed || {};
  const val = (k, role, fv) => (typed[k] ? keep[k] : clash(role) ? (resolved[k] ? keep[k] : null) : (fv ?? null));
  for (const k of Object.keys(typed)) if (typed[k] && f[k]) f[k] = { typed: true };
  o.input = {
    advance: val('advance', 'advance', f.advance?.value),
    payment: val('payment', 'payment', f.payment?.value),
    count: val('count', 'count', f.count?.value),
    frequency: typed.frequency ? keep.frequency : f.frequency,
    termDays: val('termDays', 'term', f.termDays?.value),
    product: typed.product ? keep.product : f.product,
    // Keep the user's edits to a found charge, drop the ones they removed, and keep charges they added.
    charges: f.charges
      .filter((c) => !(o.removed || []).includes(c.span.start))
      .map((c) => {
        const k = keep.charges?.find((x) => x.span?.start === c.span.start);
        return k ? { ...c, name: k.name, amount: k.amount, kind: k.kind, timing: k.timing, required: k.required ?? null, basis: k.basis ?? c.basis, dollarAmount: k.dollarAmount ?? c.dollarAmount, settlement: k.settlement ?? c.settlement, categoryConfirmed: k.categoryConfirmed ?? false } : { ...c, required: null };
      })
      .concat(o.manual || []),
    fundingStart: keep.fundingStart,
    assumeNew: keep.assumeNew,
    conditions: keep.conditions || {},
    unsupported: f.unsupported || [],
    shapeOk: keep.shapeOk ?? null,
    totalsAck: keep.totalsAck ?? null,
    feeConflictAck: keep.feeConflictAck ?? null,
    confirmed: false,
  };
}

// ---------- form ----------
function marked(o) {
  let h = '', last = 0;
  for (const s of o.labelled) {
    h += esc(o.text.slice(last, s.start));
    const ask = !s.accepted;
    const sug = ask && s.source === 'suggestion' && s.suggested ? ROLE_LABEL[s.suggested] : null;
    const lab = ask ? (sug ? `check · suggested: ${sug}` : 'check') : s.role === 'other' ? '' : ROLE_LABEL[s.role];
    h += `<mark data-role="${s.role}" class="${ask ? 'ask' : ''}" title="${esc(ask ? `Please check: ${s.reason || 'not sure'}` : `${ROLE_LABEL[s.role]}: ${how(s)}`)}">${esc(s.text)}${lab ? `<small>${esc(lab)}</small>` : ''}</mark>`;
    last = s.end;
  }
  return h + esc(o.text.slice(last));
}

const pct = (v) => `${Math.round(v * 100)}%`;
// Where a label came from, in plain words.
function how(s) {
  if (s.confirmed) return 'confirmed by you';
  if (s.source === 'document') return "from the offer's own arithmetic";
  if (s.source === 'structured') return "matched the offer's own wording";
  if (s.source === 'kept-out') return 'no reader calls it a loan term, so it stays out of the calculation';
  if (s.source === 'agree') return 'The model and the keyword rules agree. Check the source; this is not a measure of correctness';
  if (s.source === 'model') return 'Model suggestion. Check the source before choosing';
  return 'keyword rules';
}
function srcLine(f) {
  if (!f) return '<p class="src">Not found in the text. Please type it.</p>';
  if (f.typed) return '<p class="src">Typed by you</p>';
  if (f.derivedFrom) return `<p class="src">Calculated from "${esc(f.span.text)}": ${esc(f.derivedFrom)}</p>`;
  return `<p class="src">From "${esc(f.span.text)}", ${esc(how(f.span))}</p>`;
}

const FREQ_WORDS = { weekly: 'every week', biweekly: 'every two weeks', semimonthly: 'twice a month', monthly: 'every month', single: 'in one payment' };
const BASIS = [['unknown', 'Not sure yet'], ['advance', 'The amount borrowed (charged once)'], ['payment', 'Each payment'], ['dollar', 'I know the dollar amount']];

// Why the app asks about a number: what each reader said, in plain words.
function whyAsk(s) {
  const r = s.readings || {};
  const parts = [];
  if (r.structured) parts.push(`The offer's wording suggests <strong>${esc(ROLE_LABEL[r.structured.role])}</strong>: ${esc(r.structured.reason)}.`);
  if (r.model) parts.push(modelSuggestion(`<strong>${esc(ROLE_LABEL[r.model.role])}</strong>`));
  if (r.rules) parts.push(`The keyword rules read it as <strong>${esc(ROLE_LABEL[r.rules.role])}</strong>.`);
  const tip = s.source === 'suggestion'
    ? 'No explicit loan wording settles this number, so nothing was filled in. These are suggestions only: the number enters the calculation only when you choose a label.'
    : s.source === 'structured-check'
    ? 'No reader agrees with the wording on a number that changes the money, so the app asks you.'
    : s.source === 'disagree'
    ? 'When the two disagree on a number that changes the money, the app does not pick the more confident one. You decide.'
    : 'Neither reader is sure enough to fill it in for you.';
  const detail = r.model ? `<details><summary>Technical detail on the model score</summary><p class="fine">${esc(modelScoreDetail(pct(r.model.confidence)))}</p></details>` : '';
  return `<p class="why">${parts.join(' ')} ${tip}</p>${detail}`;
}
function picks(o, s) {
  const r = s.readings || {};
  const roles = [...new Set([r.structured?.role, r.model?.role, r.rules?.role].filter(Boolean))];
  return `<div class="row picks">${roles.map((role) => `<button type="button" class="ghost small" data-pick="${s.start}" data-offer-id="${o.id}" data-role="${role}">It is: ${esc(ROLE_LABEL[role])}</button>`).join('')}</div>`;
}

// The four plain questions a borrower answers before the detailed form.
function guide(o) {
  const id = o.id, i = o.input, f = o.fields;
  const row = (q, a, extra = '') => `<div class="g-row"><p class="g-q">${q}</p><p class="g-a">${a}</p>${extra}</div>`;
  const items = reviewItems(o);
  // One tick per value: "I checked this against my offer". Changing the value clears it.
  const rv = (key) => {
    const it = items.find((x) => x.key === key);
    return it ? `<label class="rv"><input type="checkbox" data-review="${esc(key)}"${isReviewed(o, it) ? ' checked' : ''}> I checked this against my offer</label>` : '';
  };
  let h = `<div class="guide" aria-labelledby="g${id}"><h3 id="g${id}">Review your loan offer</h3><p class="fine">Check the loan amount, the payment schedule and each charge against your original offer, and tick each one. Confirm stays off until they are ticked. A tick records your review; it cannot catch a charge the app missed, so look for fees paid separately, at signing or taken off the top.</p>`;
  if (o.sample) h += `<p class="fine" data-testid="sample-note-${id}">Fictional sample, funded December 15, 2026 (days divided by 365).</p>`;
  h += row('How much are you borrowing?', i.advance > 0 ? `<strong>${money(i.advance)}</strong> <span class="fine">${f.advance?.span ? `found as "${esc(f.advance.span.text)}"` : 'typed by you'}</span>` : (o.labelled.some((s) => !s.accepted) ? 'Not filled yet. Answer the question below, or type it in the details.' : 'Not found yet. Type it in the details below.'), rv('advance'));
  const pay = i.payment > 0 ? money(i.payment) : '?';
  const often = i.frequency ? FREQ_WORDS[i.frequency] : 'how often is not stated';
  h += row('How often do you pay?', i.count > 0 || i.payment > 0 ? `<strong>${i.count ?? '?'} payment${i.count === 1 ? '' : 's'} of ${pay}</strong>, ${esc(often)}` : 'Not found yet. Type the payment and the number of payments below.', rv('schedule'));
  const ch = i.charges || [];
  h += row('Are there additional charges?', ch.length
    ? ch.map((c) => `<strong>${esc(c.name || 'Charge')}</strong>: ${c.amountType === 'percentage' ? `${c.percent}%` : money(c.amount)}${c.timing === 'per_payment' ? ' per payment' : c.timing === 'unresolved' ? ' (when it is paid is not settled)' : ' up front'}`).join('<br>')
    : f.included?.length
      ? `${esc(separateChargeNote([], f.included))} If your offer has another fee paid separately, at signing or taken off the top, use "Add a missed charge" below.`
      : 'None found in the text. Check your offer for any fee paid separately, at signing or taken off the top, and use "Add a missed charge" below if there is one.');
  if (f.included?.length) h += row('Already inside the repayment', f.included.map((c) => `${esc(c.name || 'Cost')} ${money(c.amount)}: the offer says it is included and its figures agree with ${esc(c.inside)}, so it is not added again.`).join('<br>'), f.included.map((c) => rv(`i${c.span?.start ?? c.name}`)).join(''));
  if (f.contingent?.length) h += row('Only if something goes wrong', f.contingent.map((c) => `${esc(c.name || 'Charge')} ${money(c.amount)}`).join('<br>'), '<p class="fine">Charges such as NSF, late or deferral fees are not part of the scheduled cost, so they are left out of these figures. They are listed here so you know about them.</p>');
  ch.forEach((c, n) => {
    const nm = esc(c.name || 'charge');
    const amt = c.amountType === 'percentage' ? `${c.percent}%` : money(c.amount);
    const clash = c.textSays === 'conflict' ? feeClashNote(c) : '';
    const timingNote = c.timing === 'unresolved'
      ? `The offer's timing for this charge does not match the payment schedule, so it is not counted until you say when it is paid.`
      : c.timing === 'per_payment'
        ? `Is the ${amt} already included in the ${money(i.payment)} payment, or paid on top of it?`
        : `Is the ${amt} taken off the money you receive, paid separately, or already included in the payments?`;
    h += row(`How is the ${nm} (${amt}) paid?`, `<label class="sr" for="gs${id}-${n}">How the ${nm} is paid</label><select id="gs${id}-${n}" data-c="${n}" data-ck="settlement">${opts(SETTLEMENTS, c.settlement || 'unknown')}</select>`, `<p class="fine">${timingNote} This decides whether it is added to your borrowing cost.</p>${clash}${rv(chargeKey(c, n))}`);
    if (c.categoryReview && !c.categoryConfirmed && (c.categoryOptions || []).length > 1) {
      h += row(`What kind of charge is the ${nm}?`, `<label class="sr" for="gk${id}-${n}">Category of the ${nm}</label><select id="gk${id}-${n}" data-c="${n}" data-ck="kind"><option value="">Choose</option>${opts(c.categoryOptions.map((k) => [k, CHARGE_RULES[k]?.label || k]), '')}</select>`, '<p class="fine">The AI model and the keyword rules put this charge in different categories, and the choice changes the APR estimate, so the app asks.</p>');
    }
    if (c.amountType === 'percentage') {
      h += row(`What is the ${c.percent}% ${esc(c.name || 'charge')} charged on?`, `<label class="sr" for="gb${id}-${n}">Basis of the ${c.percent}% charge</label><select id="gb${id}-${n}" data-c="${n}" data-ck="basis">${opts(BASIS, c.basis || 'unknown')}</select>`, '<p class="fine">A percentage is not a dollar amount. 1.99% of $5,000 is $99.50, not $1.99, so the app waits for your answer.</p>');
    }
    if (c.kind === 'addon') {
      h += row(`Is the ${esc(c.name || 'add-on')} required to get the loan?`, `<label class="sr" for="gr${id}-${n}">Required to get the loan?</label><select id="gr${id}-${n}" data-c="${n}" data-ck="required">${opts([['', 'Not sure'], ['yes', 'Yes'], ['no', 'No']], c.required == null ? '' : c.required ? 'yes' : 'no')}</select>`, '<p class="fine">Different answers can change your estimated APR. Not sure keeps both results.</p>');
    }
  });
  if (i.unsupported?.length) {
    h += row('Is this a plain fixed-payment loan?', `<label class="sr" for="shapeOk${id}">Loan shape</label><select id="shapeOk${id}" data-k="shapeOk">${opts([['', 'Not sure'], ['yes', 'Yes: equal payments, fixed rate'], ['no', 'No']], i.shapeOk == null ? '' : i.shapeOk ? 'yes' : 'no')}</select>`, `<p class="fine">The offer mentions ${esc(i.unsupported.join(' and '))}. This calculator only models equal payments at a fixed cost, so it will not give a result for other loan shapes.</p>`);
  }
  h += `<div id="totals${id}">${totalsHtml(o)}</div>`;
  h += feeConflictAckHtml(o);
  return h + `</div>`;
}
function feeClashNote(c) {
  const bits = c.assertions || [];
  const inc = bits.filter((a) => a.relation === 'included' || a.relation === 'excluded');
  const shown = inc.length >= 2 ? inc : bits;
  const quotes = shown.map((a) => `“${esc(a.quote)}”`).join(' and ');
  const opposed = inc.some((a) => a.relation === 'included') && inc.some((a) => a.relation === 'excluded');
  const lead = opposed
    ? 'The offer says both that this fee is included and that it is not'
    : 'The offer gives conflicting instructions for this fee';
  return `<p class="provisional">${lead}${quotes ? `: ${quotes}` : ''}. Choose how it is paid. That choice is your interpretation; both statements stay on the result.</p>`;
}
function feeConflictAckHtml(o) {
  const charges = clashingCharges(o);
  if (!charges.length || charges.some((c) => !c.settlement || c.settlement === 'unknown')) return '';
  const sig = feeConflictSig(charges);
  return `<label class="rv"><input type="checkbox" data-k="feeConflictAck" data-sig="${esc(sig)}"${o.input.feeConflictAck === sig ? ' checked' : ''}> Use this interpretation. The result and report will say: ${esc(FEE_CONFLICT_STATUS)}.</label>`;
}
function totalsHtml(o) {
  const rows = checkStatedTotals(o.input, o.fields.stated || {});
  return rows.map((t) => {
    const what = t.kind === 'repay' ? 'total repayment' : t.kind === 'proceeds' ? 'cash you receive' : 'total cost of borrowing';
    const calc = t.kind === 'repay' ? `${o.input.count} payments of ${money(o.input.payment)} add up to ${money(t.calculated)}` : t.kind === 'proceeds' ? `the amount borrowed minus the charges taken off it comes to ${money(t.calculated)}` : `the payments minus the amount advanced come to ${money(t.calculated)}`;
    return t.ok
      ? `<p class="fine" data-testid="totals-ok">Cross-check: the offer's stated ${what} of ${money(t.stated)} matches the figures (${calc}).</p>`
      : `<p class="provisional" data-testid="totals-mismatch">Cross-check: the offer states a ${what} of ${money(t.stated)}, but ${calc}. Fix the figures, or keep your own figures below. An ordinary confirmation stays off while they conflict.</p>`;
  }).join('') + (rows.some((t) => !t.ok) ? `<label class="rv"><input type="checkbox" data-k="totalsAck" data-sig="${esc(totalsSig(rows))}"${o.input.totalsAck === totalsSig(rows) ? ' checked' : ''}> Keep my figures anyway. The result and report will say: ${CONFLICT_STATUS}.</label>` : '');
}

function opts(list, sel) { return list.map(([v, l]) => `<option value="${v}"${v === sel ? ' selected' : ''}>${esc(l)}</option>`).join(''); }
function timingOpts(sel) {
  const list = [['upfront', 'Up front'], ['per_payment', 'With each payment']];
  if (sel === 'unresolved') list.unshift(['unresolved', 'Not sure yet']);
  return opts(list, sel);
}

function formFor(o) {
  const id = o.id, i = o.input, f = o.fields;
  const unsure = o.labelled.filter((s) => !s.accepted);
  let h = `<div class="offer-form" data-offer="${id}"><h3>Offer ${id}</h3>`;
  if (o.stale) h += `<p class="provisional" data-testid="stale-${id}">The offer text was changed after it was read. Press Read again before relying on these figures.</p>`;
  if (o.modelReady) h += `<p class="fine" data-testid="model-kept-${id}">The AI model is ready. Your answers and edits were kept; press Read again to label this offer with the model.</p>`;
  h += `<div class="marked" aria-label="Offer ${id} text with numbers marked">${marked(o)}</div><p class="fine">Labels shown on the text came from explicit loan wording. A number marked "check" is used only after you choose what it is. Compare every highlighted number with your original offer.</p>`;
  h += guide(o);
  if (unsure.length) {
    h += `<div class="questions"><h3>Please check ${unsure.length === 1 ? 'one number' : `${unsure.length} numbers`}</h3>`;
    for (const s of unsure) {
      const ctx = o.text.slice(Math.max(0, s.start - 40), Math.min(o.text.length, s.end + 30));
      h += `<div class="q"><label for="q${id}-${s.start}">What is "${esc(s.text)}" in "…${esc(ctx)}…"?</label>${whyAsk(s)}${picks(o, s)}<select id="q${id}-${s.start}" data-q="${s.start}"><option value="">Or choose</option>${opts(ROLES.map((r) => [r, ROLE_LABEL[r]]), '')}</select></div>`;
    }
    h += `</div>`;
  }
  for (const c of f.conflicts || []) {
    const label = c.role === 'term' ? 'term' : (ROLE_LABEL[c.role] || c.role);
    const field = c.role === 'term' ? 'termDays' : c.role;
    h += `<div class="questions"><h3>These numbers disagree</h3>`;
    h += `<label for="conf${id}-${c.role}">The text has more than one ${esc(label)}: ${c.spans.map((s) => `"${esc(s.text)}"`).join(' and ')}. Which should be used?</label>`;
    h += `<select id="conf${id}-${c.role}" data-conflict="${field}"><option value="">Choose</option>`;
    for (const s of c.spans) {
      const sel = i[field] === s.value ? ' selected' : '';
      h += `<option value="${s.value}"${sel}>${esc(s.text)} at character ${s.start}</option>`;
    }
    h += `</select><p class="src">The result stays empty for this field until you choose. The app will not keep the higher-confidence label by default.</p></div>`;
  }
  const sure = o.labelled.filter((s) => s.accepted);
  if (sure.length) {
    h += `<details><summary>Change a label (${sure.length} numbers read)</summary><div class="fields">`;
    for (const s of sure) h += `<div><label for="l${id}-${s.start}">"${esc(s.text)}"</label><select id="l${id}-${s.start}" data-q="${s.start}">${opts(ROLES.map((r) => [r, ROLE_LABEL[r]]), s.role)}</select></div>`;
    h += `</div></details>`;
  }
  const num = (k, label, step = '0.01') => `<div><label for="${k}${id}">${label}</label><input id="${k}${id}" data-k="${k}" type="number" min="0" step="${step}" inputmode="decimal" value="${i[k] ?? ''}">${srcLine(f[k])}</div>`;
  h += `<div class="fields">${num('advance', 'Amount advanced ($)')}${num('payment', 'Payment ($)')}${num('count', 'Number of payments', '1')}`;
  h += `<div><label for="frequency${id}">How often</label><select id="frequency${id}" data-k="frequency"><option value="">Choose</option>${opts(FREQS, i.frequency)}</select>${i.frequency ? '<p class="src">From the wording</p>' : '<p class="src">Not stated. Please choose.</p>'}</div>`;
  if (i.frequency === 'single') h += `<div><label for="termDays${id}">Days until due</label><input id="termDays${id}" data-k="termDays" type="number" min="1" step="1" value="${i.termDays ?? ''}"></div>`;
  h += `</div><details class="more" data-more="${id}"${o.moreOpen ? ' open' : ''}><summary>More settings: kind of credit, signing date, funding date</summary><div class="fields">`;
  h += `<div><label for="product${id}">Kind of credit</label><select id="product${id}" data-k="product">${opts(PRODUCTS, i.product)}</select></div>`;
  h += `<div><label for="assumeNew${id}">Offered or signed</label><select id="assumeNew${id}" data-k="assumeNew"><option value="yes"${i.assumeNew ? ' selected' : ''}>On or after Jan 1, 2025</option><option value="no"${!i.assumeNew ? ' selected' : ''}>Before Jan 1, 2025</option></select></div>`;
  h += `<div><label for="fundingStart${id}">Funding date</label><input id="fundingStart${id}" data-k="fundingStart" type="date" value="${i.fundingStart}"><p class="src">The grid also tests the next 365 days</p></div></div></details>`;
  if (i.product === 'payday') {
    const condSel = (k) => `<label for="c${id}-${k}">${esc((PAYDAY_CONDITIONS.find((x) => x[0] === k) || PAYDAY_CHARGE_GROUPS.flatMap((g) => g.keys).find((x) => x[0] === k))[1])}</label><select id="c${id}-${k}" data-cond="${k}">${opts([['', 'Not sure'], ['yes', 'Yes'], ['no', 'No']], i.conditions[k] == null ? '' : i.conditions[k] ? 'yes' : 'no')}</select>`;
    h += `<fieldset class="questions"><legend>Payday exemption conditions (s.347.1)</legend>`;
    for (const [k] of PAYDAY_CONDITIONS) h += condSel(k);
    for (const g of PAYDAY_CHARGE_GROUPS) {
      h += `<p><strong>${esc(g.heading)}</strong></p>`;
      for (const [k] of g.keys) h += condSel(k);
      h += `<p class="fine">${esc(g.note)}</p>`;
    }
    h += `<p class="fine">The payday exemption does not cover a loan given for a guarantee, suretyship, overdraft protection or security on property, or made as a margin loan, pawn, line of credit or credit card. For the $14 test, a provincially authorized default charge is treated separately from a dishonoured-instrument charge; only the latter has a federal $20 condition (SOR/2024-114, s.3(2)). The app asks whether such a charge is already in the figures entered above or is left out of them, and it does not automatically strip a charge from those figures. If those facts are unknown, the exemption is marked insufficient.</p></fieldset>`;
  }
  h += `<h3>Charges</h3>`;
  if (!i.charges.length) h += `<p class="fine">${esc(separateChargeNote(i.charges, f.included))}</p>`;
  {
    i.charges.forEach((c, n) => {
      h += `<div class="charge"><div><label for="cn${id}-${n}">Charge</label><input id="cn${id}-${n}" data-c="${n}" data-ck="name" value="${esc(c.name)}"></div>`;
      if (c.amountType === 'percentage') {
        h += `<div><label for="cb${id}-${n}">${c.percent}% of what?</label><select id="cb${id}-${n}" data-c="${n}" data-ck="basis">${opts(BASIS, c.basis || 'unknown')}</select></div>`;
        if (c.basis === 'dollar') h += `<div><label for="cd${id}-${n}">Dollar amount ($)</label><input id="cd${id}-${n}" data-c="${n}" data-ck="dollarAmount" type="number" min="0" step="0.01" value="${c.dollarAmount ?? ''}"></div>`;
      } else h += `<div><label for="ca${id}-${n}">Amount ($)</label><input id="ca${id}-${n}" data-c="${n}" data-ck="amount" type="number" min="0" step="0.01" value="${c.amount ?? ''}"></div>`;
      h += `<div><label for="ck${id}-${n}">Category</label><select id="ck${id}-${n}" data-c="${n}" data-ck="kind">${opts(Object.entries(CHARGE_RULES).map(([k, r]) => [k, r.label]), c.kind)}</select></div>`;
      h += `<div><label for="cs${id}-${n}">How it is paid</label><select id="cs${id}-${n}" data-c="${n}" data-ck="settlement">${opts(SETTLEMENTS, c.settlement || 'unknown')}</select></div>`;
      h += `<div><label for="ct${id}-${n}">When paid</label><select id="ct${id}-${n}" data-c="${n}" data-ck="timing">${timingOpts(c.timing)}</select></div>`;
      if (c.kind === 'addon' && c.amountType !== 'percentage') h += `<div><label for="cr${id}-${n}">Required to get the loan?</label><select id="cr${id}-${n}" data-c="${n}" data-ck="required">${opts([['', 'Not sure'], ['yes', 'Yes'], ['no', 'No']], c.required == null ? '' : c.required ? 'yes' : 'no')}</select></div>`;
      h += `<div><button type="button" class="ghost small" data-remove-charge="${n}" aria-label="Remove charge ${n + 1}${c.name ? `, ${esc(c.name)}` : ''}">Remove</button></div>`;
      h += `</div><p class="src">${c.span ? `From "${esc(c.span.text)}"` : 'Added by you'}: ${esc(CHARGE_RULES[c.kind].why)}${c.amountType === 'percentage' ? ' The fee is stated as a percentage, so the app will not turn it into dollars until you say what it is charged on.' : ''}</p>`;
    });
    h += `<div class="row"><button type="button" class="ghost" data-add-charge="${id}">Add a missed charge</button></div>`;
  }
  const confirmUi = confirmButtonState(o);
  const inputErrors = validateInput(i);
  const extraErrors = inputErrors.filter((e) => !confirmUi.blockers.includes(e));
  h += `<div class="row"><button type="button" class="${confirmUi.confirmed ? 'ghost' : 'primary'}" data-confirm="${id}"${confirmUi.disabled ? ' disabled' : ''}${confirmUi.blockers.length ? ` aria-describedby="confirmBlock${id}"` : ''}>${esc(confirmUi.label)}</button></div>`;
  h += `<p class="${confirmUi.blockClass}" id="confirmBlock${id}"${confirmUi.blockers.length ? ` data-testid="confirm-block-${id}"` : ''}>${esc(confirmUi.blockText)}</p>`;
  if (extraErrors.length) {
    h += `<p class="provisional" data-testid="input-errors-${id}">${esc(extraErrors.join('; '))}.</p>`;
  }
  return h + `<p class="fine">Explicit loan wording filled the labels above. ${o.source === 'model' ? 'The on-device model only suggests labels for the numbers the wording does not settle; you choose.' : 'The on-device model is not loaded yet; keyword suggestions are shown for the numbers the wording does not settle.'}</p></div>`;
}

function renderForms() {
  $('#checkSection').hidden = false;
  $('#forms').innerHTML = Object.values(state.offers).map(formFor).join('');
}

$('#forms').addEventListener('click', (e) => {
  const add = e.target.closest('[data-add-charge]');
  const rem = e.target.closest('[data-remove-charge]');
  if (add || rem) {
    const o = state.offers[(add || rem).closest('[data-offer]').dataset.offer];
    o.touched = true;
    o.input.confirmed = false;
    if (add) {
      const c = { kind: 'fee', amount: null, timing: 'upfront', required: null, name: 'Missed charge', manual: true, settlement: 'unknown', mid: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}` };
      (o.manual = o.manual || []).push(c);
      o.input.charges.push(c);
    } else {
      const n = +rem.dataset.removeCharge;
      const c = o.input.charges[n];
      if (c.manual) o.manual = (o.manual || []).filter((x) => x !== c);
      else (o.removed = o.removed || []).push(c.span.start);
      o.input.charges.splice(n, 1);
    }
    renderForms();
    recompute();
    const n = o.input.charges.length - 1;
    $(add ? `#ca${o.id}-${n}` : `[data-add-charge="${o.id}"]`)?.focus();
    return;
  }
  const pick = e.target.closest('[data-pick]');
  if (pick) {
    const o = state.offers[pick.dataset.offerId];
    o.touched = true;
    o.answers[pick.dataset.pick] = pick.dataset.role;
    deriveFields(o);
    renderForms();
    recompute();
    $(`[data-offer="${o.id}"] .questions button, [data-offer="${o.id}"] [data-confirm]`)?.focus();
    return;
  }
  const btn = e.target.closest('[data-confirm]');
  if (!btn) return;
  const o = state.offers[btn.dataset.confirm];
  if (!o) return;
  tryConfirm(o);
  renderForms();
  recompute();
});

// Keep "More settings" open across re-renders once the user opens it.
$('#forms').addEventListener('toggle', (e) => {
  const d = e.target;
  if (d.matches?.('details.more') && state.offers[d.dataset.more]) state.offers[d.dataset.more].moreOpen = d.open;
}, true);

$('#forms').addEventListener('change', (e) => {
  const el = e.target, box = el.closest('[data-offer]');
  if (!box) return;
  const o = state.offers[box.dataset.offer];
  o.touched = true;
  if (el.dataset.review) { markReviewed(o, el.dataset.review, el.checked); if (!el.checked) o.input.confirmed = false; recompute(); return; }
  o.input.confirmed = false;
  if (el.dataset.k === 'totalsAck') { o.input.totalsAck = el.checked ? el.dataset.sig : null; recompute(); return; }
  if (el.dataset.k === 'feeConflictAck') { o.input.feeConflictAck = el.checked ? el.dataset.sig : null; recompute(); return; }
  if (el.dataset.q) { if (el.value) { o.answers[el.dataset.q] = el.value; deriveFields(o); renderForms(); recompute(); $(`[data-offer="${o.id}"] select, [data-offer="${o.id}"] input`)?.focus(); } return; }
  if (el.dataset.conflict) {
    const k = el.dataset.conflict;
    o.resolved = o.resolved || {};
    if (el.value === '') { o.resolved[k] = false; o.input[k] = null; }
    else { o.resolved[k] = true; o.input[k] = Number(el.value); }
    recompute();
    return;
  }
  if (el.dataset.k) {
    const k = el.dataset.k;
    if (k === 'fundingStart') o.fundingTyped = true;
    o.input[k] = k === 'assumeNew' ? el.value === 'yes' : k === 'shapeOk' ? (el.value === '' ? null : el.value === 'yes') : ['frequency', 'product', 'fundingStart'].includes(k) ? el.value || null : el.value === '' ? null : Number(el.value);
    if (o.fields[k] && typeof o.input[k] === 'number' && o.fields[k].value !== o.input[k]) o.fields[k] = { typed: true };
    if (['advance', 'payment', 'count', 'termDays', 'frequency', 'product'].includes(k)) (o.typed = o.typed || {})[k] = true;
    if (k === 'frequency' || k === 'product') { renderForms(); $(`#${k}${o.id}`).focus(); }
  }
  if (el.dataset.cond) o.input.conditions[el.dataset.cond] = el.value === '' ? null : el.value === 'yes';
  if (el.dataset.c) {
    const c = o.input.charges[+el.dataset.c], k = el.dataset.ck;
    if (k === 'kind' && !el.value) return;
    if (k === 'kind') c.categoryConfirmed = true;
    c[k] = k === 'amount' || k === 'dollarAmount' ? (el.value === '' ? null : Number(el.value)) : k === 'required' ? (el.value === '' ? null : el.value === 'yes') : el.value;
    if (k === 'kind' || k === 'basis' || k === 'required' || k === 'settlement') { const fid = el.id; renderForms(); $(`#${fid}`)?.focus(); }
  }
  recompute();
});

// ---------- results ----------
function syncConfirmUi(o) {
  const box = document.querySelector(`[data-offer="${o.id}"]`);
  if (!box) return;
  const ui = confirmButtonState(o);
  const btn = box.querySelector('[data-confirm]');
  if (btn) {
    btn.disabled = ui.disabled;
    btn.className = ui.confirmed ? 'ghost' : 'primary';
    btn.textContent = ui.label;
    if (ui.blockers.length) btn.setAttribute('aria-describedby', `confirmBlock${o.id}`);
    else btn.removeAttribute('aria-describedby');
  }
  let p = box.querySelector(`#confirmBlock${o.id}`);
  if (!p) {
    p = document.createElement('p');
    p.id = `confirmBlock${o.id}`;
    const row = btn?.closest('.row');
    if (row) row.after(p);
    else btn?.after(p);
  }
  p.className = ui.blockClass;
  p.textContent = ui.blockText;
  if (ui.blockers.length) p.setAttribute('data-testid', `confirm-block-${o.id}`);
  else p.removeAttribute('data-testid');
  const tot = box.querySelector(`#totals${o.id}`);
  if (tot) tot.innerHTML = totalsHtml(o);
  // A changed value clears its own tick.
  const items = reviewItems(o);
  box.querySelectorAll('[data-review]').forEach((cb) => { const it = items.find((x) => x.key === cb.dataset.review); cb.checked = !!it && isReviewed(o, it); });
  const extra = validateInput(o.input || {}).filter((e) => !ui.blockers.includes(e));
  let err = box.querySelector(`[data-testid="input-errors-${o.id}"]`);
  if (extra.length) {
    if (!err) {
      err = document.createElement('p');
      err.className = 'provisional';
      err.setAttribute('data-testid', `input-errors-${o.id}`);
      p.after(err);
    }
    err.textContent = `${extra.join('; ')}.`;
  } else if (err) {
    err.remove();
  }
}

function recompute() {
  for (const o of Object.values(state.offers)) o.result = compute(o.input);
  for (const o of Object.values(state.offers)) syncConfirmUi(o);
  renderResults();
}

function resultCard(o) {
  const r = o.result;
  if (r.errors?.length) return `<div class="figure"><h3>Offer ${o.id}</h3><p class="provisional" data-testid="status-${o.id}">This offer cannot be scored until the inputs are fixed: ${esc(r.errors.join('; '))}.</p>${r.missing?.length ? `<p>Still needed: ${esc(r.missing.join(', '))}.</p>` : ''}</div>`;
  if (!r.ready) return `<div class="figure"><h3>Offer ${o.id}</h3><p>Still needed: ${esc(r.missing.join(', '))}.</p></div>`;
  const tog = r.toggles.map((t) => t.name).join(', ');
  const above = ['above_all'].includes(r.grid.verdict);
  const sc = r.scenarios;
  let plain = `You receive ${money(sc.without.cash)} and repay ${money(sc.without.repaid)}`;
  // A fee paid at signing comes out of your own pocket, not off the advance. Say so, so "You receive" is not read as less money handed over.
  const paidAtSigning = (o.input.charges || []).filter((c) => c.settlement === 'paid_separately' && c.timing !== 'per_payment' && c.amount > 0 && !(sc.toggleNames || []).includes(c.name)).reduce((a, c) => a + c.amount, 0);
  const signingNote = paidAtSigning > 0 && o.input.advance > 0 ? ` <span data-testid="signing-note-${o.id}">That is the ${money(o.input.advance)} advance less ${money(paidAtSigning)} you pay separately at signing.</span>` : '';
  if (sc.with) plain += sc.with.cash !== sc.without.cash ? `. With ${esc(tog)}, you receive ${money(sc.with.cash)} and repay ${money(sc.with.repaid)}` : `, or ${money(sc.with.repaid)} with ${esc(tog)}`;
  plain += '.';
  plain += signingNote;
  if (r.charges.unusableDeposit) plain += ` ${money(r.charges.unusableDeposit)} is held back as a deposit you cannot use during the loan.`;
  const rangeTxt = r.grid.min != null ? `${r.fmt(r.grid.min)} to ${r.fmt(r.grid.max)} across ${r.grid.count.toLocaleString('en-CA')} tested scenarios` : '';
  const st = confirmationStatus(o);
  const status = st === 'conflict' || st === 'conflicts'
    ? `<p class="provisional" data-testid="status-${o.id}">${CONFLICT_STATUS}. You kept figures that do not match a total stated in the offer, so treat this result with care.</p>`
    : '';
  const feeStatus = st === 'fee-conflict' || st === 'conflicts'
    ? `<p class="provisional" data-testid="fee-status-${o.id}">${FEE_CONFLICT_STATUS}. Both fee statements are kept. This is your interpretation, not an ordinary confirmation.</p>`
    : '';
  const plainStatus = status || feeStatus
    ? ''
    : r.provisional
    ? `<p class="provisional" data-testid="status-${o.id}">Provisional result. Check each value against your offer, answer any open questions, and confirm before treating this as a final reading.</p>`
    : `<p class="fine confirmed" data-testid="status-${o.id}">Confirmed by you. You ticked the loan amount, the payment schedule and each charge as checked against your offer. That records your review; it does not prove the reading is right.</p>`;
  const stale = o.stale ? `<p class="provisional" data-testid="stale-result-${o.id}">The offer text was changed after it was read. These figures belong to the earlier text until you press Read again.</p>` : '';
  if (r.charges.contingent?.length) plain += ` Not counted, because they only apply if something goes wrong: ${esc(r.charges.contingent.map((c) => `${c.name || 'charge'} ${money(c.amount)}`).join(', '))}.`;
  let h = `<article class="offer-result" aria-labelledby="res${o.id}"><h3 id="res${o.id}">Offer ${o.id}</h3>${stale}${status}${feeStatus}${plainStatus}<p class="plain">${plain}</p>`;
  h += summaryStrip(r, tog) + aprScale(r) + `<div class="figures">`;
  const payday14 = r.legal.test === 'payday14';
  h += `<div class="figure${above && !payday14 ? ' alert' : ''}"><h3>${payday14 ? 'Informational APR estimate' : 'Statutory APR estimate'}</h3>${payday14 ? '<p class="fine">For this payday loan the $14 per $100 cost test below is the rule that applies, not the 35% line. The APR is shown for information only.</p>' : ''}<p class="big" data-testid="apr-${o.id}">${r.point.out.aprs.map(r.fmt).join(' / ') || 'no rate'}${r.point.in ? ` to ${r.point.in.aprs.map(r.fmt).join(' / ')}` : ''}</p>`;
  if (r.point.in) h += `<p class="fine">${r.point.out.aprs.map(r.fmt).join(', ')} with ${esc(tog)} left out, ${r.point.in.aprs.map(r.fmt).join(', ')} with it in.</p>`;
  h += `<p class="verdict" data-testid="verdict-${o.id}">${esc(r.legal.test === 'apr35' ? scopedVerdict(o, r.gridText) : r.legal.test === 'insufficient' ? `If the 35% test applies: ${r.gridText.charAt(0).toLowerCase()}${r.gridText.slice(1)}` : 'No 35% verdict: see the test that applies below')}</p><p class="fine">${esc(rangeTxt)}</p></div>`;
  h += `<div class="figure"><h3>All-in cost of borrowing${sc.with ? `, with ${esc(tog)}` : ''}</h3><p class="big" data-testid="cost-${o.id}">${money(sc.with ? sc.with.cost : sc.without.cost)}</p><p class="fine">${sc.with ? `This figure includes ${esc(tog)}. Add-ons left out: ${money(sc.without.cost)}. The side-by-side comparison leaves add-ons out. ` : 'Everything you pay beyond the cash you get.'}</p></div>`;
  if (r.payday) {
    const over = r.payday.with ? !r.payday.without.within || !r.payday.with.within : !r.payday.within;
    const big = r.payday.with ? `$${r.payday.without.per100.toFixed(2)} to $${r.payday.with.per100.toFixed(2)}` : `$${r.payday.per100.toFixed(2)}`;
    const rangeNote = r.payday.with ? ` Unclassified add-ons left out: $${r.payday.without.per100.toFixed(2)} per $100. With them in: $${r.payday.with.per100.toFixed(2)} per $100.` : '';
    const baseNote = r.payday.cashInHand != null && r.payday.advanceUsed != null && r.payday.cashInHand !== r.payday.advanceUsed
      ? ` The test uses the amount advanced (${money(r.payday.advanceUsed)}), not cash received (${money(r.payday.cashInHand)}).`
      : '';
    h += `<div class="figure${over ? ' alert' : ''}"><h3>Payday cost test</h3><p class="big">${big} per $100</p><p class="fine">Limit $14 per $100 for exempt payday loans.${rangeNote}${baseNote} Simple annualization ${(r.payday.simpleAnnualized * 100).toFixed(0)}%, which is not an actuarial APR.</p></div>`;
  }
  if (r.threshold?.out != null) {
    const baseNote = r.threshold.aprPerPaymentExtra > 0 ? ` That is a base instalment of ${money(r.threshold.baseInstalment.out)} plus ${money(r.threshold.aprPerPaymentExtra)} of per-payment charges counted as interest.` : '';
    const inNote = r.threshold.in != null ? ` With ${esc(tog)} counted as a charge for the credit, the base instalment at 35% would be ${money(r.threshold.baseInstalment.in)}.` : '';
    h += `<div class="figure"><h3>Payment equivalent to 35% APR</h3><p class="big">${money(r.threshold.out)}</p><p class="fine">The ${esc(r.threshold.basis)}, under ${esc(r.threshold.assumptions)}.${baseNote}${inNote} This offer's base payment is ${money(o.input.payment)}. Other conventions and funding dates can move the line.</p></div>`;
  }
  h += `</div><div class="legal"><strong>Which borrowing-cost rule may apply?</strong> ${esc(r.legal.reason)}${r.legal.missing.length ? ` <strong>Insufficient information:</strong> ${esc(r.legal.missing.join('; '))}.` : ''} <span class="fine">${r.legal.sources.map((s) => `<a href="${s.url}">${esc(s.title)}</a>`).join(' · ')}</span></div>`;
  h += `<details><summary>How these numbers were worked out</summary><ul>`;
  h += `<li>Calculation scenarios tested: ${r.grid.count.toLocaleString('en-CA')}.</li>`;
  h += `<li>Credit advanced for the APR: ${money(r.charges.aprOffer.received)}; payment counted for the APR: ${money(r.charges.aprOffer.payments[0].amount)}.</li>`;
  for (const l of r.charges.lines) h += `<li>${esc(l.c.name)} (${money(l.c.amount)}${l.c.timing === 'per_payment' ? ' per payment' : ' up front'}): ${esc(l.placement)}.</li>`;
  h += `<li>Effective annual rate i solves the equation of value; APR = 12 × ((1 + i)^(1/12) − 1).</li><li>Headline uses days ÷ 365 from ${esc(o.input.fundingStart)}. The grid adds equal periods and actual/actual, every funding date in the next 365 days${tog ? `, and ${esc(tog)} in and out` : ''}. Lowest: ${r.grid.minScenario ? esc(`${r.grid.minScenario.convention}${r.grid.minScenario.funded ? ' ' + r.grid.minScenario.funded : ''}`) : 'n/a'}. Highest: ${r.grid.maxScenario ? esc(`${r.grid.maxScenario.convention}${r.grid.maxScenario.funded ? ' ' + r.grid.maxScenario.funded : ''}`) : 'n/a'}.</li></ul></details></article>`;
  return h;
}

// The figures a borrower asks first, from one scenario at a time so they never mix.
function summaryStrip(r, tog) {
  const sc = r.scenarios;
  const s = sc.with || sc.without;
  const tag = sc.with ? ` with ${esc(tog)}` : '';
  const cell = (label, value) => `<div class="kpi"><span class="kpi-label">${label}</span><span class="kpi-value">${value}</span></div>`;
  const note = sc.with ? `<p class="fine kpi-note">These key figures include ${esc(tog)}. Add-ons left out: you receive ${money(sc.without.cash)}, repay ${money(sc.without.repaid)} and the borrowing cost is ${money(sc.without.cost)}.</p>` : '';
  return `<div class="kpis" role="group" aria-label="Key figures${tag}">${cell('You receive', money(s.cash))}${cell('You repay', money(s.repaid))}${cell(sc.with ? `Borrowing cost, with ${esc(tog)}` : 'Borrowing cost', money(s.cost))}</div>${note}`;
}

// A simple scale with the 35% line and the tested range. SVG attributes, so no inline styles are needed.
function aprScale(r) {
  if (r.grid.min == null || r.legal.test === 'out_of_scope' || r.legal.test === 'payday14') return '';
  const top = Math.max(0.7, r.grid.max * 1.15);
  if (top > 6) return '';
  const x = (v) => Math.max(0, Math.min(100, (v / top) * 100)).toFixed(2);
  const lo = x(r.grid.min), hi = x(r.grid.max), line = x(0.35);
  const w = Math.max(0.8, hi - lo).toFixed(2);
  const label = `Estimated APR from ${r.fmt(r.grid.min)} to ${r.fmt(r.grid.max)} across the tested scenarios, against the 35% line.`;
  return `<figure class="scale"><svg viewBox="0 0 100 16" preserveAspectRatio="none" role="img" aria-label="${esc(label)}"><rect x="0" y="6" width="100" height="4" fill="#e3e7ef"></rect><rect x="${lo}" y="2" width="${w}" height="12" fill="${r.grid.min > 0.35 ? '#990000' : '#011F5B'}"></rect><rect x="${line}" y="0" width="0.6" height="16" fill="#1a1a1a"></rect></svg><figcaption class="fine"><span>0%</span><span class="line-label">35% line · tested range ${r.fmt(r.grid.min)} to ${r.fmt(r.grid.max)}</span><span>${r.fmt(top).replace(/\.\d+%/, '%')}</span></figcaption></figure>`;
}

function renderResults() {
  const offers = Object.values(state.offers);
  $('#resultSection').hidden = !offers.length;
  $('#results').innerHTML = offers.map(resultCard).join('');
  const ready = offers.filter((o) => o.result?.ready);
  if (ready.length === 2) $('#compare').innerHTML = comparisonHtml(ready[0], ready[1]);
  else $('#compare').innerHTML = '';
  const includeText = $('#includeOfferText')?.checked === true;
  $('#report').innerHTML = buildReport(offers, { mask: $('#maskNames').checked, includeText });
  const preview = $('#redactionPreview');
  if (preview) {
    if (!offers.length) { preview.hidden = true; preview.innerHTML = ''; }
    else {
      preview.hidden = false;
      let html = '<h3>Redaction preview</h3><p class="fine">What the masker would do to the offer text if you include it in a printed report. It is pattern-based and can miss a name.</p>';
      for (const o of offers) {
        const p = redactionPreview(o.text || '');
        html += `<p class="fine"><strong>Offer ${o.id}</strong>${p.changed ? '' : ' (no pattern matched)'}</p><pre class="preview" aria-label="Redaction preview for offer ${o.id}">${esc(p.masked)}</pre>`;
      }
      preview.innerHTML = html;
    }
  }
}

// ---------- wiring ----------
// Editing the pasted text after reading makes the result stale until the text is read again.
for (const id of ['A', 'B']) {
  $(`#text${id}`).addEventListener('input', () => {
    const o = state.offers[id];
    if (!o) return;
    const stale = $(`#text${id}`).value.trim() !== o.text;
    if (stale === !!o.stale) return;
    o.stale = stale;
    if (stale) o.input.confirmed = false;
    renderForms();
    recompute();
  });
}
$('#readA').addEventListener('click', () => read('A'));
$('#readB').addEventListener('click', () => read('B'));
document.querySelectorAll('[data-sample]').forEach((b) => b.addEventListener('click', () => { const id = b.dataset.sample; $(`#text${id}`).value = SAMPLES[id]; read(id, { sample: true }); }));
$('#toggleB').addEventListener('click', (e) => { const col = $('#colB'); col.hidden = !col.hidden; e.target.setAttribute('aria-expanded', String(!col.hidden)); if (!col.hidden) $('#textB').focus(); });
$('#maskNames').addEventListener('change', renderResults);
$('#includeOfferText')?.addEventListener('change', renderResults);
$('#printBtn').addEventListener('click', () => { renderResults(); window.print(); });

// The page downloads every file into the cache, one at a time with retries, so a failed download
// leaves a gap that the next pass fills instead of breaking the install.
async function fillCache(version, files) {
  const base = new URL('../../', import.meta.url);
  const cache = await caches.open(version);
  for (const f of files) {
    const url = new URL(f, base).href;
    if (await cache.match(url, { ignoreSearch: true })) continue;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const r = await fetch(url, { cache: 'reload' });
        if (r.ok) { await cache.put(url, r); break; }
      } catch (e) { /* try again */ }
    }
  }
}
// Offline readiness has two parts. The calculator and rules reader are cached first, straight away. The model and
// its runtime are cached only after the model has loaded, so a slow model never holds the calculator back.
function startOffline() {
  if (!('serviceWorker' in navigator)) { $('#badge-offline').textContent = 'Offline: not available in this browser'; return; }
  navigator.serviceWorker.register(new URL('../../sw.js', import.meta.url), { scope: new URL('../../', import.meta.url).pathname }).then(async (reg) => {
    const worker = () => navigator.serviceWorker.controller || reg.active;
    const ask = () => worker()?.postMessage('status');
    let filling = false;
    let passes = 0;
    navigator.serviceWorker.addEventListener('message', async (e) => {
      if (e.data?.type === 'info' && !filling) {
        filling = true;
        offlineInfo = e.data;
        await fillCache(e.data.version, e.data.core || e.data.files);
        ask();
        if (e.data.model && await modelGate.ready(() => !!state.model)) { await fillCache(e.data.version, e.data.model); ask(); }
        filling = false;
      }
      if (e.data?.type !== 'status') return;
      const b = $('#badge-offline');
      const coreDone = e.data.core != null ? e.data.core >= e.data.coreTotal : e.data.cached >= e.data.total;
      if (coreDone) { b.textContent = 'Calculator ready offline'; b.classList.add('ok'); }
      if (e.data.model != null && e.data.model >= e.data.modelTotal) { state.modelCached = true; modelBadge(); }
      const modelWanted = state.model && !state.modelCached;
      if ((!coreDone || modelWanted) && passes++ < 10) setTimeout(() => worker()?.postMessage('info'), 3000);
      else if (!coreDone) b.textContent = 'Offline: some files did not download; reload to try again';
    });
    await navigator.serviceWorker.ready;
    worker()?.postMessage('info');
  }).catch(() => { $('#badge-offline').textContent = 'Offline: not available'; });
}
startOffline();
loadModel();
