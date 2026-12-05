// Node-side embedder. Same model file, same tokenizer and the same ONNX Runtime Web (WebAssembly)
// build the browser uses, so training, evaluation and the app see identical vectors.
import { readFileSync } from 'node:fs';
import * as ort from '../vendor/ort.wasm.min.mjs';
import { WordPiece, makeEmbedder } from '../src/reader/tokenizer.js';
const M = new URL('../models/Xenova/all-MiniLM-L6-v2/', import.meta.url);
ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmPaths = new URL('../vendor/', import.meta.url).href;
let fn;
export async function embed(strings) {
  if (!fn) {
    const session = await ort.InferenceSession.create(readFileSync(new URL('onnx/model_quantized.onnx', M)));
    fn = makeEmbedder(ort, session, new WordPiece(JSON.parse(readFileSync(new URL('tokenizer.json', M), 'utf8'))));
  }
  return fn(strings);
}
