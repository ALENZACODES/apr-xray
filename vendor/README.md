# Third-party files

- `ort.wasm.min.mjs`, `ort-wasm-simd-threaded.mjs` and `ort-wasm-simd-threaded.wasm` are the WebAssembly build of ONNX Runtime Web from the npm package `onnxruntime-web` 1.31.0-dev.20260914-8d85527a0 (MIT licence, Microsoft Corporation, https://github.com/microsoft/onnxruntime). They are served from this site so the app never calls a CDN.
- The model in `../models/Xenova/all-MiniLM-L6-v2/` is the quantized ONNX export of sentence-transformers/all-MiniLM-L6-v2 published as `Xenova/all-MiniLM-L6-v2` (Apache-2.0), commit 751bff37182d3f1213fa05d7196b954e230abad9. Only `tokenizer.json` and `onnx/model_quantized.onnx` are used.
- `../models/heads.json` and `../models/head-model-only.json` are the small classifier heads trained by `tools/train_head.mjs` in this repository.
