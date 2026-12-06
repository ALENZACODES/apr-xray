// Headless browser checks against a served copy of the site.
// Usage: node tests/e2e/run.mjs http://127.0.0.1:9466/ [shotsDir]
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { launch } from './cdp.mjs';

const BASE = process.argv[2] || 'http://127.0.0.1:9466/';
const SHOTS = process.argv[3] || null;
const origin = new URL(BASE).origin;
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`); };

const b = await launch(9467);
const requests = [];
const reqUrl = new Map();
const failedReqs = [];
const consoleErrors = [];
b.on((m) => {
  if (m.method === 'Network.requestWillBeSent') { requests.push(m.params.request.url); reqUrl.set(m.params.requestId, m.params.request.url); }
  if (m.method === 'Network.loadingFailed') failedReqs.push(`${m.params.errorText} ${reqUrl.get(m.params.requestId)}`);
  if (m.method === 'Runtime.exceptionThrown') consoleErrors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') consoleErrors.push(m.params.entry.text);
});
const shot = async (name) => {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  const r = await b.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(`${SHOTS}/${name}.png`, Buffer.from(r.data, 'base64'));
};
const setVal = (sel, v) => b.evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); el.value = ${JSON.stringify(v)}; el.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
const text = (sel) => b.evaluate(`document.querySelector(${JSON.stringify(sel)})?.textContent || ''`);
// Answer every "how is it paid?" question still at "Not sure", one at a time (each answer re-renders the form).
const settle = (id, value) => b.evaluate(`(() => { let n = 0; for (let k = 0; k < 10; k++) { const el = [...document.querySelectorAll('[data-offer="${id}"] select[id^="gs${id}-"]')].find(x => x.value === 'unknown'); if (!el) break; el.value = ${JSON.stringify(value)}; el.dispatchEvent(new Event('change', { bubbles: true })); n++; } return n; })()`);
// Tick "I checked this against my offer" for every value, as a person would after comparing.
const tickAll = (id) => b.evaluate(`(() => { let n = 0; for (let k = 0; k < 20; k++) { const cb = document.querySelector('[data-offer="${id}"] [data-review]:not(:checked)'); if (!cb) break; cb.checked = true; cb.dispatchEvent(new Event('change', { bubbles: true })); n++; } return n; })()`);
const confirmState = (id) => b.evaluate(`JSON.stringify({ disabled: document.querySelector('[data-confirm="${id}"]')?.disabled, label: document.querySelector('[data-confirm="${id}"]')?.textContent, blockers: window.__aprx.confirmationBlockers(window.__aprx.offers.${id}) })`).then(JSON.parse);

try {
  await b.send('Network.enable');
  await b.send('Runtime.enable');
  await b.send('Log.enable');
  await b.send('Page.enable');
  await b.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  const t0 = Date.now();
  await b.send('Page.navigate', { url: BASE });
  await b.waitFor(`document.readyState === 'complete'`);
  check('page loads', true);
  await b.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  await b.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  check('first Tab focuses the skip link', (await b.evaluate(`document.activeElement.className`)) === 'skip');
  // The engine works before the model: keyword rules label the sample at once.
  await b.evaluate(`document.querySelector('[data-sample="A"]').click(), true`);
  await b.waitFor(`!!document.querySelector('#resA') || document.querySelector('#results').textContent.includes('Still needed')`, 10000);
  check('engine works before the model loads', true);
  await b.waitFor(`document.querySelector('#badge-model').textContent.includes('ready')`, 120000);
  const coldMs = Date.now() - t0;
  check('model loads from the site itself', true, `${coldMs} ms to ready`);
  // The model-ready re-read of a sample read by the rules keeps the sample's documented funding date.
  await b.waitFor(`window.__aprx.offers.A?.source === 'model'`, 20000);
  const reFund = await b.evaluate(`window.__aprx.offers.A.input.fundingStart + ' ' + window.__aprx.offers.A.sample`);
  check('the model-ready re-read keeps the sample funded December 15, 2026', reFund === '2026-12-15 true', reFund);
  // The browser's vector for a fixed text must match the one the heads were trained on.
  const { embed } = await import('../../tools/embed_node.mjs');
  const [nodeVec] = await embed(['Borrow [AMOUNT] today.']);
  const browserVec = await b.evaluate(`window.__aprx.model(['Borrow [AMOUNT] today.']).then(v => Array.from(v[0]))`);
  const cosine = browserVec.reduce((s, x, i) => s + x * nodeVec[i], 0);
  check('browser embedding matches the training embedding', cosine > 0.99999, `cosine ${cosine.toFixed(7)}`);

  // Offer A from the concept, funded 2026-12-15.
  await b.evaluate(`document.querySelector('[data-sample="A"]').click(), true`);
  await b.waitFor(`window.__aprx.offers.A?.source === 'model'`, 20000);
  const sA = await b.evaluate(`JSON.stringify(window.__aprx.offers.A.labelled.map(s => [s.text, s.role, +s.confidence.toFixed(2), s.accepted]))`);
  console.log('Offer A labels', sA);
  // Answer any open question, or fix any wrong label, as a user would.
  const answer = async (id, truth) => {
    for (const [t, role] of Object.entries(truth)) {
      const sp = JSON.parse(await b.evaluate(`JSON.stringify(window.__aprx.offers.${id}.labelled.find(s => s.text === ${JSON.stringify(t)}))`));
      if (!sp.accepted || sp.role !== role) await setVal(sp.accepted ? `#l${id}-${sp.start}` : `#q${id}-${sp.start}`, role);
    }
  };
  const truthA = { '$3,000': 'advance', '78': 'count', '$72': 'payment', '$4': 'addon' };
  await answer('A', truthA);
  await setVal('#fundingStartA', '2026-12-15');
  const stA0 = await text('[data-testid="status-A"]');
  check('Offer A is provisional until confirmed', /provisional/i.test(stA0), stA0);
  const blocked = JSON.parse(await b.evaluate(`(() => {
    const o = window.__aprx.offers.A;
    const s = o.labelled.find(x => x.accepted) || o.labelled[0];
    s.accepted = false;
    const r = window.__aprx.tryConfirm(o);
    const out = { confirmed: o.input.confirmed, blockers: r.blockers, provisional: o.result?.provisional };
    s.accepted = true;
    return JSON.stringify(out);
  })()`));
  check('confirm is refused while a number question is open', blocked.confirmed === false && blocked.blockers.some((x) => /label/i.test(x)), JSON.stringify(blocked));
  // Round 6: the plan's settlement must be answered and each value ticked before Confirm turns on.
  const preTick = await confirmState('A');
  check('confirm stays off until each value is checked against the offer and the plan settlement is answered', preTick.disabled === true && preTick.blockers.some((x) => /checked the amount borrowed/.test(x)) && preTick.blockers.some((x) => /Say how the .* is paid/.test(x)), JSON.stringify(preTick));
  await settle('A', 'paid_separately');
  await tickAll('A');
  await b.evaluate(`document.querySelector('[data-confirm="A"]').click(), true`);
  await b.waitFor(`/confirmed/i.test(document.querySelector('[data-testid="status-A"]')?.textContent || '')`, 5000);
  check('Offer A marked confirmed after review', /confirmed/i.test(await text('[data-testid="status-A"]')));
  await b.waitFor(`document.querySelector('[data-testid="apr-A"]')?.textContent.includes('47.58%')`, 10000).catch(() => {});
  const aprA = await text('[data-testid="apr-A"]');
  check('Offer A statutory estimate 47.58% to 52.42%', aprA.includes('47.58%') && aprA.includes('52.42%'), aprA);
  const vA = await text('[data-testid="verdict-A"]');
  check('Offer A above 35% under every assumption', vA.includes('Above 35% under every assumption'), vA);
  const gA = await b.evaluate(`[window.__aprx.offers.A.result.grid.min, window.__aprx.offers.A.result.grid.max].map(x => (x*100).toFixed(4)).join(' ')`);
  check('Offer A grid 47.4444% to 52.5137%', gA === '47.4444 52.5137', gA);
  const cA = await text('[data-testid="cost-A"]');
  check('Offer A all-in cost $2,928 with the plan', cA.includes('2,928'), cA);
  const plainA = await text('#results .plain');
  check('plain words first: receive $3,000, repay $5,616 or $5,928', plainA.includes('$3,000') && plainA.includes('$5,616') && plainA.includes('$5,928'), plainA);
  await b.evaluate(`document.activeElement.blur(), document.querySelector('#h-check').scrollIntoView(), true`);
  await shot('1-read-offer-a');
  await b.evaluate(`document.querySelector('#h-result').scrollIntoView(), true`);
  await shot('2-result-offer-a');

  // Round 4: key figures, the 35% scale, and a missed charge added and removed through the UI.
  const kpiA = await text('#results .kpis');
  check('key figures show cash, repayment and cost from one scenario', kpiA.includes('$3,000') && kpiA.includes('$5,928') && kpiA.includes('$2,928') && !/scenarios tested/i.test(kpiA), kpiA);
  check('the scenario count sits in the workings, not the key figures', /Calculation scenarios tested: [\d,]+/.test(await text('[data-offer-result="A"], #results')));
  const scaleA = await b.evaluate(`document.querySelector('#results .scale svg')?.getAttribute('aria-label') || ''`);
  check('APR scale shows the tested range against the 35% line', /47\.44% to 52\.51%/.test(scaleA) && /35% line/.test(scaleA), scaleA);
  await b.evaluate(`document.querySelector('[data-add-charge="A"]').click(), true`);
  const addedBlocked = JSON.parse(await b.evaluate(`JSON.stringify({ ready: window.__aprx.offers.A.result.ready, confirmed: window.__aprx.offers.A.input.confirmed, n: window.__aprx.offers.A.input.charges.length, focus: document.activeElement?.id })`));
  check('adding a missed charge asks for its amount and drops the confirmation', addedBlocked.ready === false && addedBlocked.confirmed === false && addedBlocked.n === 2 && addedBlocked.focus === 'caA-1', JSON.stringify(addedBlocked));
  await setVal('#caA-1', '50');
  await settle('A', 'deducted_from_advance');
  const aprFee = await text('[data-testid="apr-A"]');
  const stFee = await text('[data-testid="status-A"]');
  check('a $50 up-front fee typed by the user raises the estimate and leaves it provisional', /provisional/i.test(stFee) && !aprFee.includes('47.58%') && parseFloat(aprFee) > 47.58, aprFee);
  await tickAll('A');
  await b.evaluate(`document.querySelector('[data-confirm="A"]').click(), true`);
  check('the offer can be confirmed again with the added charge', /confirmed/i.test(await text('[data-testid="status-A"]')));
  await b.evaluate(`document.querySelector('[data-remove-charge="1"]').click(), true`);
  const removed = JSON.parse(await b.evaluate(`JSON.stringify({ apr: document.querySelector('[data-testid="apr-A"]')?.textContent, confirmed: window.__aprx.offers.A.input.confirmed, n: window.__aprx.offers.A.input.charges.length })`));
  check('removing the charge restores 47.58% to 52.42% and needs a new confirmation', removed.apr.includes('47.58%') && removed.apr.includes('52.42%') && removed.confirmed === false && removed.n === 1, JSON.stringify(removed));
  await tickAll('A');
  await b.evaluate(`document.querySelector('[data-confirm="A"]').click(), true`);
  // Round 6: changing a value after it was ticked clears that tick and the confirmation.
  await setVal('#advanceA', '3100');
  const changed = JSON.parse(await b.evaluate(`JSON.stringify({ tick: document.querySelector('[data-offer="A"] [data-review="advance"]')?.checked, confirmed: window.__aprx.offers.A.input.confirmed, status: document.querySelector('[data-testid="status-A"]')?.textContent || '' })`));
  check('changing a checked value clears its tick and the confirmation', changed.tick === false && changed.confirmed === false && /provisional/i.test(changed.status), JSON.stringify(changed));
  // A typed value survives a label correction elsewhere in the offer.
  const plan = JSON.parse(await b.evaluate(`JSON.stringify(window.__aprx.offers.A.labelled.find(s => s.text === '$4'))`));
  await setVal(`#lA-${plan.start}`, 'fee');
  const kept = await b.evaluate(`window.__aprx.offers.A.input.advance`);
  check('a typed value is kept when another label is corrected', kept === 3100, String(kept));
  await setVal(`#lA-${plan.start}`, 'addon');
  await settle('A', 'paid_separately');
  await setVal('#advanceA', '3000');
  await tickAll('A');
  await b.evaluate(`document.querySelector('[data-confirm="A"]').click(), true`);
  // Editing the pasted text after reading makes the result stale until it is read again.
  await b.evaluate(`(() => { const el = document.querySelector('#textA'); el.value = el.value + ' Extra words.'; el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  const stale = JSON.parse(await b.evaluate(`JSON.stringify({ banner: !!document.querySelector('[data-testid="stale-A"]'), result: !!document.querySelector('[data-testid="stale-result-A"]'), disabled: document.querySelector('[data-confirm="A"]')?.disabled, confirmed: window.__aprx.offers.A.input.confirmed })`));
  check('editing the offer text marks the result stale and turns Confirm off', stale.banner && stale.result && stale.disabled === true && stale.confirmed === false, JSON.stringify(stale));
  await b.evaluate(`(() => { const el = document.querySelector('#textA'); el.value = el.value.replace(' Extra words.', ''); el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  check('restoring the read text clears the stale warning', !(await b.evaluate(`!!document.querySelector('[data-testid="stale-A"]')`)));
  await tickAll('A');
  await b.evaluate(`document.querySelector('[data-confirm="A"]').click(), true`);

  // Offer B and comparison.
  await b.evaluate(`document.querySelector('#toggleB').click(), true`);
  await b.evaluate(`document.querySelector('[data-sample="B"]').click(), true`);
  await b.waitFor(`window.__aprx.offers.B?.source === 'model'`, 20000);
  const sB = await b.evaluate(`JSON.stringify(window.__aprx.offers.B.labelled.map(s => [s.text, s.role, +s.confidence.toFixed(2), s.accepted, s.charge]))`);
  console.log('Offer B labels', sB);
  const truthB = { '$3,000': 'advance', '36': 'count', '$135': 'payment', '$99': 'fee' };
  const qB = await b.evaluate(`!!document.querySelector('[data-offer="B"] .questions')`);
  if (qB) { await b.evaluate(`document.querySelector('[data-offer="B"]').scrollIntoView(), true`); await shot('3-question-offer-b'); }
  await answer('B', truthB);
  await setVal('#fundingStartB', '2026-12-15');
  const settleB = await b.evaluate(`window.__aprx.offers.B.input.charges[0]?.settlement`);
  check('Offer B: "$99 set-up fee deducted" is read as taken off the advance', settleB === 'deducted_from_advance', String(settleB));
  await tickAll('B');
  await b.evaluate(`document.querySelector('[data-confirm="B"]').click(), true`);
  const r = await b.evaluate(`JSON.stringify({cash: window.__aprx.offers.B.result.cashInHand, cost: window.__aprx.offers.B.result.allInCost.without, timing: window.__aprx.offers.B.input.charges[0]?.timing, kind: window.__aprx.offers.B.input.charges[0]?.kind})`);
  const rb = JSON.parse(r);
  check('Offer B: $99 fee read as an up-front fee', rb.kind === 'fee' && rb.timing === 'upfront', r);
  check('Offer B: cash in hand $2,901 and cost $1,959', rb.cash === 2901 && rb.cost === 1959, r);
  const cmp = await text('[data-testid="compare-line"]');
  check('comparison: B costs $657 less', cmp.includes('$657'), cmp);
  // Round 9: the $657 line names its basis, and the with-add-ons figures are shown separately.
  const cmpWith = await text('[data-testid="compare-with"]');
  check('comparison says add-ons are left out of the $657 and shows the with-add-ons costs', /^Add-ons left out/.test(cmp) && cmpWith.includes('$2,928') && cmpWith.includes('$1,959'), `${cmp} | ${cmpWith}`);
  await b.evaluate(`document.querySelector('#compare').scrollIntoView(), true`);
  await shot('4-compare');

  // Printed report masks personal details.
  await b.evaluate(`document.querySelector('#textA').value = 'Hi Sam Patel, account number 88213377. Borrow $3,000 today. 78 biweekly payments of $72. Loan Protection Plan, $4 per payment.', true`);
  await b.evaluate(`document.querySelector('#readA').click(), true`);
  await b.waitFor(`window.__aprx.offers.A.text.startsWith('Hi Sam')`, 10000);
  await answer('A', { ...truthA, '88213377': 'other' });
  const preview = await b.evaluate(`document.querySelector('#redactionPreview')?.textContent || ''`);
  check('redaction preview masks the name and account number', preview.includes('[name]') && preview.includes('[number]') && !preview.includes('Sam Patel') && !preview.includes('88213377'), preview.slice(0, 200));
  let rep = await b.evaluate(`document.querySelector('#report').textContent`);
  check('report omits offer text by default', !rep.includes('Hi Sam') && !rep.includes('Sam Patel') && /left out/i.test(rep), rep.slice(0, 200));
  await b.evaluate(`(() => { const el = document.querySelector('#includeOfferText'); el.checked = true; el.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  rep = await b.evaluate(`document.querySelector('#report').textContent`);
  if (!rep.includes('[name]')) console.log('report text:', rep.slice(0, 400));
  check('report masks names and account numbers when offer text is included', rep.includes('[name]') && rep.includes('[number]') && !rep.includes('Sam Patel') && !rep.includes('88213377'));
  // The report screenshot shows a confirmed review, not a provisional one.
  await settle('A', 'paid_separately');
  await tickAll('A');
  await b.evaluate(`document.querySelector('[data-confirm="A"]').click(), true`);
  await b.waitFor(`/Confirmed by you/.test(document.querySelector('[data-testid="status-A"]')?.textContent || '')`, 5000).catch(() => {});
  const repHtml = await b.evaluate(`document.querySelector('#report').innerHTML`);
  check('report of a reviewed offer says Confirmed and records each check', /Confirmation status: Confirmed by you\./.test(repHtml) && !/<td>No<\/td>/.test(repHtml) && /<td>Yes<\/td>/.test(repHtml), repHtml.replace(/<[^>]+>/g, ' ').slice(0, 160));
  await b.send('Emulation.setEmulatedMedia', { media: 'print' });
  await b.evaluate(`window.scrollTo(0, 0), true`);
  await shot('6-report');
  await b.send('Emulation.setEmulatedMedia', { media: 'screen' });

  // Accessibility: axe-core rules (WCAG 2 A and AA) on the filled page.
  const require = createRequire(import.meta.url);
  const axeSrc = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
  await b.evaluate(axeSrc + '; true');
  const ax = JSON.parse(await b.evaluate(`axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa'] }).then(r => JSON.stringify(r.violations.map(v => ({id: v.id, n: v.nodes.length, t: v.nodes[0]?.target}))))`));
  check('axe: no WCAG 2.1 A/AA violations', ax.length === 0, JSON.stringify(ax));
  // Keyboard: every control is reachable (none has a negative tabindex) and labelled.
  check('no control is removed from the tab order', (await b.evaluate(`document.querySelectorAll('[tabindex="-1"]').length`)) === 0);
  const unlabeled = await b.evaluate(`[...document.querySelectorAll('input,select,textarea')].filter(e => !e.labels?.length && !e.getAttribute('aria-label')).length`);
  check('every form control has a label', unlabeled === 0, `${unlabeled} unlabelled`);

  // Privacy: nothing left the origin.
  // chrome-extension:// entries come from the browser's own built-in components, not the page.
  const foreign = requests.filter((u) => !u.startsWith(origin) && !u.startsWith('data:') && !u.startsWith('blob:') && !u.startsWith('chrome-extension:'));
  check('no request leaves the site origin', foreign.length === 0, foreign.slice(0, 3).join(' '));

  // Offline: reload with the network cut and run Offer A again.
  await b.waitFor(`document.querySelector('#badge-offline').textContent === 'Calculator ready offline'`, 60000);
  check('calculator reports ready offline', true);
  await b.waitFor(`document.querySelector('#badge-model').textContent.startsWith('Model ready offline')`, 90000);
  check('model reports ready offline as a separate state', true);
  await b.send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await b.send('Page.reload', { ignoreCache: false });
  await b.waitFor(`document.readyState === 'complete' && !!document.querySelector('#readA')`, 20000);
  await b.waitFor(`document.querySelector('#badge-model').textContent.includes('ready')`, 60000);
  await b.evaluate(`document.querySelector('[data-sample="A"]').click(), true`);
  await b.waitFor(`window.__aprx.offers.A?.source === 'model' && !!window.__aprx.offers.A.result`, 20000);
  check('works offline after a reload, model included', true);
  await b.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });

  // Mobile width renders without horizontal scroll.
  await b.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  const hScroll = await b.evaluate(`document.documentElement.scrollWidth > window.innerWidth + 1`);
  check('no horizontal scroll at 390 px', !hScroll);
  await b.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });

  // Payday example for the gallery.
  await b.evaluate(`document.querySelector('#textA').value = 'Payday advance: we lend you $500 today. Repay $570 on your next payday in 14 days.', document.querySelector('#readA').click(), true`);
  await b.waitFor(`window.__aprx.offers.A.text.startsWith('Payday') && !!window.__aprx.offers.A.result`, 10000);
  // A user corrects any label the model got wrong, then picks the schedule if it is not stated.
  const pdTruth = { '$500': 'advance', '$570': 'payment', '14': 'term' };
  await answer('A', pdTruth);
  const pd = await b.evaluate(`JSON.stringify({ready: window.__aprx.offers.A.result.ready, per100: window.__aprx.offers.A.result.payday?.per100, legal: window.__aprx.offers.A.result.legal?.test, labels: window.__aprx.offers.A.labelled.map(s => [s.text, s.role, s.accepted])})`);
  console.log('payday', pd);
  check('payday example: $14 per $100 and insufficient information on unknown conditions', Math.abs(JSON.parse(pd).per100 - 14) < 1e-9 && JSON.parse(pd).legal === 'insufficient', pd);
  await b.evaluate(`document.querySelector('#textA').value = 'Payday advance: we lend you $500 today. Repay $575 on your next payday in 14 days.', document.querySelector('#readA').click(), true`);
  await b.waitFor(`window.__aprx.offers.A.text.includes('$575') && !!window.__aprx.offers.A.result`, 10000);
  await answer('A', { '$500': 'advance', '$575': 'payment', '14': 'term' });
  const pdOver = JSON.parse(await b.evaluate(`JSON.stringify({ready: window.__aprx.offers.A.result.ready, per100: window.__aprx.offers.A.result.payday?.per100, legal: window.__aprx.offers.A.result.legal?.test, errors: window.__aprx.offers.A.result.errors})`));
  check('payday $500 repaid at $575 is not treated as an exempt payday loan', pdOver.ready && Math.abs(pdOver.per100 - 15) < 1e-9 && pdOver.legal !== 'payday14', JSON.stringify(pdOver));
  const pdOverKnown = JSON.parse(await b.evaluate(`(() => {
    const o = window.__aprx.offers.A;
    Object.assign(o.input.conditions, { defaultAuthorized: true, defaultInFigures: false, dishonourQualifies: true, dishonourInFigures: false });
    for (const [k, v] of [['defaultAuthorized','yes'],['defaultInFigures','no'],['dishonourQualifies','yes'],['dishonourInFigures','no']]) {
      const el = document.querySelector('#cA-' + k);
      if (el) { el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); }
    }
    const r = o.result;
    return JSON.stringify({ legal: r.legal?.test, per100: r.payday?.per100 });
  })()`));
  check('payday $500 repaid at $575 applies the 35% test once excluded charges are known not to be in the figures', pdOverKnown.legal === 'apr35' && Math.abs(pdOverKnown.per100 - 15) < 1e-9, JSON.stringify(pdOverKnown));
  const badCount = JSON.parse(await b.evaluate(`(() => {
    const el = document.querySelector('#countA');
    el.value = '1.5';
    el.dispatchEvent(new Event('change', { bubbles: true }));
    const r = window.__aprx.offers.A.result;
    const status = document.querySelector('[data-testid="status-A"]')?.textContent || '';
    const btn = document.querySelector('[data-confirm="A"]');
    const block = document.querySelector('#confirmBlockA, [data-testid="confirm-block-A"]')?.textContent || '';
    return JSON.stringify({ ready: r.ready, errors: r.errors, status, confirmed: window.__aprx.offers.A.input.confirmed, disabled: btn?.disabled, block });
  })()`));
  check('fractional payment count shows an error and no verdict', badCount.ready === false && /whole number/i.test((badCount.errors || []).join(' ')) && /cannot be scored|whole number/i.test(badCount.status), JSON.stringify(badCount));
  check('confirm stays disabled while the payment count is invalid', badCount.disabled === true && /whole number/i.test(badCount.block), JSON.stringify(badCount));
  const fixedCount = JSON.parse(await b.evaluate(`(() => {
    const el = document.querySelector('#countA');
    el.value = '1';
    el.dispatchEvent(new Event('change', { bubbles: true }));
    const btn = document.querySelector('[data-confirm="A"]');
    const block = document.querySelector('#confirmBlockA, [data-testid="confirm-block-A"]')?.textContent || '';
    return JSON.stringify({ disabled: btn?.disabled, block, blockers: window.__aprx.confirmationBlockers(window.__aprx.offers.A), ready: window.__aprx.offers.A.result.ready });
  })()`));
  check('blockers refresh after the invalid count is corrected (only the schedule tick remains)', fixedCount.ready === true && !/whole number/i.test(fixedCount.block) && (fixedCount.blockers || []).every((x) => /^Tick that you checked/.test(x)), JSON.stringify(fixedCount));
  await tickAll('A');
  const afterTick = await confirmState('A');
  check('confirm turns on once the changed schedule is checked again', afterTick.disabled === false && afterTick.blockers.length === 0, JSON.stringify(afterTick));
  // A stated total that does not match the figures blocks an ordinary confirmation; keeping them is marked as a conflict.
  await b.evaluate(`document.querySelector('#textA').value = '$1,000 loan. 12 monthly payments of $99.67. Total amount payable: $1,300.', document.querySelector('#readA').click(), true`);
  await b.waitFor(`window.__aprx.offers.A.text.includes('$1,300') && !!window.__aprx.offers.A.result`, 10000);
  await answer('A', { '$1,000': 'advance', '12': 'count', '$99.67': 'payment', '$1,300': 'other' });
  await tickAll('A');
  const mism = await confirmState('A');
  check('a stated-total mismatch blocks confirmation', mism.disabled === true && mism.blockers.some((x) => /stated total/.test(x)) && !!(await b.evaluate(`!!document.querySelector('[data-testid="totals-mismatch"]')`)), JSON.stringify(mism));
  await b.evaluate(`(() => { const el = document.querySelector('[data-offer="A"] [data-k="totalsAck"]'); el.checked = true; el.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  const acked = await confirmState('A');
  check('keeping the figures is offered only as a marked conflict, not an ordinary confirmation', acked.disabled === false && acked.blockers.length === 0 && /stated total still conflicts/.test(acked.label || ''), JSON.stringify(acked));
  await b.evaluate(`document.querySelector('[data-offer="A"] [data-confirm]').click(), true`);
  const keptStatus = await b.evaluate(`document.querySelector('[data-testid="status-A"]')?.textContent || ''`);
  check('the result says "User-selected figures; stated total still conflicts"', /User-selected figures; stated total still conflicts/.test(keptStatus), keptStatus);
  const scoped = await text('[data-testid="verdict-A"]');
  check('the 35% conclusion is scoped to the selected figures while the total conflicts', /^For your selected figures only: .*The offer's stated total still conflicts\.$/.test(scoped), scoped);
  await b.evaluate(`document.querySelector('#results').scrollIntoView(), true`);
  await shot('5-conflict');
  // "does not include a $200 administration fee" keeps the fee and asks how it is paid.
  await b.evaluate(`document.querySelector('#textA').value = 'Borrow $1,000. Make 12 monthly payments of $100. Total of payments: $1,200, which does not include a $200 administration fee.', document.querySelector('#readA').click(), true`);
  await b.waitFor(`window.__aprx.offers.A.text.includes('does not include') && !!window.__aprx.offers.A.fields`, 10000);
  const neg = JSON.parse(await b.evaluate(`JSON.stringify({ charges: window.__aprx.offers.A.input.charges.map(c => [c.amount, c.settlement]), included: window.__aprx.offers.A.fields.included.length, blockers: window.__aprx.confirmationBlockers(window.__aprx.offers.A) })`));
  check('"does not include a $200 fee" keeps the fee as a charge and asks how it is paid', neg.included === 0 && neg.charges.length === 1 && neg.charges[0][0] === 200 && neg.charges[0][1] === 'unknown' && neg.blockers.some((x) => /Say how the administration fee is paid/i.test(x)), JSON.stringify(neg));

  // Round 9: "including tax" describes the fee, not the payments. Paid at signing, it is counted once on top: $400.
  await b.evaluate(`document.querySelector('#textA').value = 'Borrow $1,000. Make 12 monthly payments of $100. A $200 administration fee, including tax, is paid at signing.', document.querySelector('#readA').click(), true`);
  await b.waitFor(`window.__aprx.offers.A.text.includes('including tax') && !!window.__aprx.offers.A.fields`, 10000);
  await tickAll('A');
  await b.evaluate(`document.querySelector('[data-confirm="A"]').click(), true`);
  await b.waitFor(`/confirmed/i.test(document.querySelector('[data-testid="status-A"]')?.textContent || '')`, 5000).catch(() => {});
  const tax = JSON.parse(await b.evaluate(`JSON.stringify({ charges: window.__aprx.offers.A.input.charges.map(c => [c.amount, c.settlement]), included: window.__aprx.offers.A.fields.included.length, cost: window.__aprx.offers.A.result?.allInCost?.without, status: document.querySelector('[data-testid="status-A"]')?.textContent || '', note: document.querySelector('[data-testid="signing-note-A"]')?.textContent || '' })`));
  check('the result explains that the $800 is the $1,000 advance less the $200 paid at signing', tax.note === 'That is the $1,000 advance less $200 you pay separately at signing.', tax.note);
  check('"$200 fee, including tax, is paid at signing" is paid on top: borrowing cost $400, confirmed by you', tax.included === 0 && tax.charges.length === 1 && tax.charges[0][1] === 'paid_separately' && tax.cost === 400 && /Confirmed by you/.test(tax.status), JSON.stringify(tax));

  // Round 9: contradictory fee wording. Choosing how it is paid keeps the fee-conflict status.
  await b.evaluate(`document.querySelector('#textA').value = 'Borrow $1,000. Make 12 monthly payments of $100. Total of payments: $1,200, which includes a $200 administration fee, though the fee is not included in the payments.', document.querySelector('#readA').click(), true`);
  await b.waitFor(`window.__aprx.offers.A.text.includes('though the fee') && !!window.__aprx.offers.A.fields`, 10000);
  const clash0 = JSON.parse(await b.evaluate(`JSON.stringify({ says: window.__aprx.offers.A.input.charges.map(c => c.textSays), settle: window.__aprx.offers.A.input.charges.map(c => c.settlement) })`));
  await settle('A', 'paid_separately');
  await tickAll('A');
  const clash1 = await confirmState('A');
  check('contradictory fee wording: after choosing "paid on top", ordinary confirmation is still refused', clash0.says[0] === 'conflict' && clash0.settle[0] === 'unknown' && clash1.disabled === true && clash1.blockers.some((x) => /fee wording still conflicts/i.test(x)), JSON.stringify({ clash0, clash1 }));
  await b.evaluate(`(() => { const el = document.querySelector('[data-offer="A"] [data-k="feeConflictAck"]'); el.checked = true; el.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  await b.evaluate(`document.querySelector('[data-confirm="A"]').click(), true`);
  await b.waitFor(`!!document.querySelector('[data-testid="fee-status-A"]')`, 5000).catch(() => {});
  const clash2 = JSON.parse(await b.evaluate(`JSON.stringify({ cost: window.__aprx.offers.A.result?.allInCost?.without, fee: document.querySelector('[data-testid="fee-status-A"]')?.textContent || '', status: document.querySelector('[data-testid="status-A"]')?.textContent || '' })`));
  check('contradictory fee wording: the result keeps "fee wording still conflicts" and costs $400 once paid on top', clash2.cost === 400 && /fee wording still conflicts/.test(clash2.fee) && !/Confirmed by you/.test(clash2.status), JSON.stringify(clash2));

  check('no console errors', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | ') + (consoleErrors.length ? ` [failed requests: ${failedReqs.slice(0, 4).join(', ')}]` : ''));
} catch (e) {
  check('run finished', false, e.message);
  console.log('console errors:', consoleErrors.slice(0, 5).join(' | '));
} finally {
  b.close();
}
const failed = results.filter((r) => !r.ok).length;
console.log(`${results.length - failed}/${results.length} browser checks passed`);
writeFileSync(new URL('./last-run.json', import.meta.url), JSON.stringify({ base: BASE, date: new Date().toISOString(), results, requests: [...new Set(requests)] }, null, 1));
process.exit(failed ? 1 : 0);
