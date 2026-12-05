// Serves the app from its cache so it works offline after the first visit. The page fills the cache.
const VERSION = 'apr-xray-v21';
const FILES = [
  './', 'index.html', 'judges.html', 'styles.css', 'manifest.webmanifest', 'assets/icon.svg',
  'src/ui/app.js', 'src/ui/embedder.js', 'src/ui/extract.js', 'src/ui/mask.js', 'src/ui/report.js', 'src/ui/compute.js', 'src/ui/confirm.js', 'src/ui/samples.js',
  'src/engine/apr.js', 'src/engine/dates.js', 'src/engine/grid.js',
  'src/legal/charges.js', 'src/legal/path.js', 'src/legal/sources.js',
  'src/reader/find.js', 'src/reader/rules.js', 'src/reader/model.js', 'src/reader/hybrid.js', 'src/reader/roles.js', 'src/reader/tokenizer.js',
  'models/heads.json',
  'models/Xenova/all-MiniLM-L6-v2/tokenizer.json', 'models/Xenova/all-MiniLM-L6-v2/onnx/model_quantized.onnx',
  'vendor/ort.wasm.min.mjs', 'vendor/ort-wasm-simd-threaded.mjs', 'vendor/ort-wasm-simd-threaded.wasm',
];
// The page fills the cache (see fillCache in src/ui/app.js); the worker only serves it and reports on it.
self.addEventListener('install', (e) => { e.waitUntil(self.skipWaiting()); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('apr-xray-') && k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || fetch(e.request)));
});
self.addEventListener('message', async (e) => {
  if (e.data === 'info') e.source.postMessage({ type: 'info', version: VERSION, files: FILES });
  if (e.data === 'status') {
    const c = await caches.open(VERSION);
    const keys = await c.keys();
    e.source.postMessage({ type: 'status', cached: keys.length, total: FILES.length });
  }
});
