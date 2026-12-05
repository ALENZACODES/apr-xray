import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const walk = (d) => readdirSync(join(root, d)).flatMap((f) => (statSync(join(root, d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));

test('the service worker precaches every app module, the model and the runtime', () => {
  const sw = readFileSync(join(root, 'sw.js'), 'utf8');
  const list = sw.slice(sw.indexOf('const FILES'), sw.indexOf('];'));
  const listed = [...list.matchAll(/'([^']+)'/g)].map((m) => m[1]);
  for (const f of walk('src')) assert.ok(listed.includes(f), `${f} missing from sw.js`);
  for (const f of listed.filter((f) => f !== './')) assert.ok(statSync(join(root, f)).isFile(), `${f} listed but not present`);
});
test('the page only connects to its own origin', () => {
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  assert.match(html, /connect-src 'self';/);
  assert.doesNotMatch(html, /https?:\/\/(?!laws-lois|gazette|github\.com)/);
});

test('the service worker only deletes apr-xray caches on this origin', () => {
  const sw = readFileSync(join(root, 'sw.js'), 'utf8');
  const activate = sw.slice(sw.indexOf("addEventListener('activate'"), sw.indexOf("addEventListener('fetch'"));
  assert.match(activate, /k\.startsWith\('apr-xray-'\)/);
  assert.match(activate, /k !== VERSION/);
  assert.doesNotMatch(activate, /filter\(\s*\(k\) => k !== VERSION\s*\)/);
});
