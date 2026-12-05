# Tech

- Static site, plain ES modules in the browser, no build step. Served from GitHub Pages under /apr-xray/.
- Node 24 built-in test runner (`node --test`) for unit and property tests. No test framework dependency.
- Engine code lives in `src/engine/` and must be pure functions with no DOM access so Node can test it.
- A separately written Python standard-library reference lives in `tools/apr_reference.py`.
- Golden vectors live in `tests/golden_vectors.json`; both implementations must reproduce them to 1e-4 percentage points.
- AI: ONNX Runtime Web (WebAssembly) running `Xenova/all-MiniLM-L6-v2` (quantized ONNX) served from the site itself, with our own WordPiece tokenizer (Transformers.js was the first plan),
  no remote model hub. A small softmax head trained offline on labelled snippets maps
  each masked number's context embedding to a role. A rule baseline exists for every AI task.
- Content-Security-Policy meta tag: connect-src 'self'. Service worker precaches all files.
- Colours: Penn Blue #011F5B, Penn Red #990000 on white. WCAG AA contrast, full keyboard use, labelled controls.
