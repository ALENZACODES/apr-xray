// Browser check for the model-unavailable path and recovery, from an empty profile.
// 1. Model files are blocked before the app loads. 2. The calculator and rules reader still read,
// calculate and cache. 3. Offline reload repeats the calculation. 4. Model files are unblocked and
// "Retry model download" loads and caches the model. 5. Offline reload with the model included.
// Usage: node tests/e2e/fallback.mjs http://127.0.0.1:9466/
import { writeFileSync } from 'node:fs';
import { launch } from './cdp.mjs';

const BASE = process.argv[2] || 'http://127.0.0.1:9466/';
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`); };
const TEXT = 'Borrow $1,000. Make 12 monthly payments of $100. A $200 administration fee, including tax, is paid at signing.';
const BLOCK = ['*/models/*', '*/vendor/ort*'];

const b = await launch(9468);
const blockedSeen = [];
b.on((m) => { if (m.method === 'Network.loadingFailed' && /BLOCKED/i.test(m.params.blockedReason || m.params.errorText || '')) blockedSeen.push(m.params.requestId); });
const badge = (sel) => b.evaluate(`document.querySelector('${sel}')?.textContent || ''`);
const readPlain = async () => {
  await b.evaluate(`document.querySelector('#textA').value = ${JSON.stringify(TEXT)}, document.querySelector('#readA').click(), true`);
  await b.waitFor(`window.__aprx.offers.A?.text?.includes('including tax') && !!window.__aprx.offers.A.result`, 15000);
  return JSON.parse(await b.evaluate(`JSON.stringify({ cost: window.__aprx.offers.A.result.allInCost?.without, source: window.__aprx.offers.A.source, settle: window.__aprx.offers.A.input.charges.map(c => c.settlement) })`));
};
try {
  await b.send('Network.enable');
  await b.send('Network.setBlockedURLs', { urls: BLOCK });
  await b.send('Network.setBypassServiceWorker', { bypass: true });
  await b.send('Page.navigate', { url: BASE });
  await b.waitFor(`document.readyState === 'complete' && !!document.querySelector('#readA')`, 20000);
  await b.waitFor(`document.querySelector('#badge-model').textContent.startsWith('Model unavailable')`, 120000);
  check('with model files blocked, the app says "Model unavailable; rules-only reader active"', (await badge('#badge-model')) === 'Model unavailable; rules-only reader active', await badge('#badge-model'));
  check('a "Retry model download" button is offered', await b.evaluate(`!document.querySelector('#retryModel').hidden`));
  await b.waitFor(`document.querySelector('#badge-offline').textContent === 'Calculator ready offline'`, 60000);
  check('the calculator and rules reader still cache for offline use', true);
  const r1 = await readPlain();
  check('rules-only reader reads and calculates a plain offer ($400 borrowing cost)', r1.cost === 400 && r1.settle[0] === 'paid_separately', JSON.stringify(r1));

  await b.send('Network.setBypassServiceWorker', { bypass: false });
  await b.send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await b.send('Page.reload', { ignoreCache: false });
  await b.waitFor(`document.readyState === 'complete' && !!document.querySelector('#readA')`, 20000);
  const r2 = await readPlain();
  check('offline reload without a model: the same offer still calculates to $400', r2.cost === 400, JSON.stringify(r2));
  await b.waitFor(`document.querySelector('#badge-model').textContent.startsWith('Model unavailable')`, 120000);
  check('offline without a cached model, the model badge stays honest', true, await badge('#badge-model'));

  await b.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await b.send('Network.setBlockedURLs', { urls: [] });
  await b.evaluate(`document.querySelector('#retryModel').click(), true`);
  await b.waitFor(`document.querySelector('#badge-model').textContent.startsWith('Model ready offline')`, 180000);
  check('after a failed load, "Retry model download" loads the model and caches it offline', true, await badge('#badge-model'));

  await b.send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await b.send('Page.reload', { ignoreCache: false });
  await b.waitFor(`document.readyState === 'complete' && !!document.querySelector('#readA')`, 20000);
  await b.waitFor(`document.querySelector('#badge-model').textContent.includes('ready')`, 90000);
  await b.evaluate(`document.querySelector('[data-sample="A"]').click(), true`);
  await b.waitFor(`window.__aprx.offers.A?.source === 'model' && !!window.__aprx.offers.A.result`, 20000);
  check('offline reload after the retry: the model is used from the cache', true, await badge('#badge-model'));
} catch (e) {
  check('run finished', false, e.message);
} finally {
  b.close();
}
const failed = results.filter((r) => !r.ok).length;
console.log(`${results.length - failed}/${results.length} fallback checks passed`);
writeFileSync(new URL('./last-fallback.json', import.meta.url), JSON.stringify({ base: BASE, date: new Date().toISOString(), results }, null, 1));
process.exit(failed ? 1 : 0);
