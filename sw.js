// Precaches every file so the app works offline after the first visit.
const VERSION = 'apr-xray-v7';
const FILES = [
  './', 'index.html', 'styles.css', 'manifest.webmanifest', 'assets/icon.svg',
  'src/ui/app.js', 'src/ui/embedder.js', 'src/ui/extract.js', 'src/ui/mask.js', 'src/ui/report.js', 'src/ui/compute.js',
  'src/engine/apr.js', 'src/engine/dates.js', 'src/engine/grid.js',
  'src/legal/charges.js', 'src/legal/path.js', 'src/legal/sources.js',
  'src/reader/find.js', 'src/reader/rules.js', 'src/reader/model.js', 'src/reader/roles.js', 'src/reader/tokenizer.js',
  'models/heads.json',
  'models/Xenova/all-MiniLM-L6-v2/tokenizer.json', 'models/Xenova/all-MiniLM-L6-v2/onnx/model_quantized.onnx',
  'vendor/ort.wasm.min.mjs', 'vendor/ort-wasm-simd-threaded.mjs', 'vendor/ort-wasm-simd-threaded.wasm',
];
// Fetch each file on its own with retries, so one failed download never throws away the whole install.
async function fill() {
  const c = await caches.open(VERSION);
  for (const f of FILES) {
    if (await c.match(f, { ignoreSearch: true })) continue;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const r = await fetch(f, { cache: 'reload' });
        if (r.ok) { await c.put(f, r); break; }
      } catch (e) { /* try again */ }
    }
  }
}
self.addEventListener('install', (e) => {
  e.waitUntil(fill().then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || fetch(e.request)));
});
self.addEventListener('message', async (e) => {
  if (e.data === 'fill') { await fill(); }
  if (e.data === 'status' || e.data === 'fill') {
    const c = await caches.open(VERSION);
    const keys = await c.keys();
    e.source.postMessage({ type: 'status', cached: keys.length, total: FILES.length });
  }
});
