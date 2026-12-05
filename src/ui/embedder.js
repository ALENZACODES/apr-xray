// Loads the embedding model from this site only: ONNX Runtime Web (WebAssembly), the quantized
// all-MiniLM-L6-v2 file and its vocabulary. No model hub, no CDN, no key.
import * as ort from '../../vendor/ort.wasm.min.mjs';
import { WordPiece, makeEmbedder } from '../reader/tokenizer.js';

const base = new URL('../../', import.meta.url);
ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmPaths = new URL('vendor/', base).href;

export async function loadEmbedder() {
  const dir = new URL('models/Xenova/all-MiniLM-L6-v2/', base);
  const [tokJson, model] = await Promise.all([
    fetch(new URL('tokenizer.json', dir)).then((r) => r.json()),
    fetch(new URL('onnx/model_quantized.onnx', dir)).then((r) => r.arrayBuffer()),
  ]);
  const session = await ort.InferenceSession.create(new Uint8Array(model), { executionProviders: ['wasm'] });
  return makeEmbedder(ort, session, new WordPiece(tokJson));
}
