// BERT WordPiece tokenizer for all-MiniLM-L6-v2, written to match the model's tokenizer.json
// (BertNormalizer: clean text, split CJK characters, lowercase and strip accents;
// BertPreTokenizer: split on whitespace and punctuation; WordPiece with "##" continuations).
// tests/tokenizer.test.js checks it against the reference tokenizer's output.

const isWhitespace = (c) => c === ' ' || c === '\t' || c === '\n' || c === '\r' || /\p{Zs}/u.test(c);
const isControl = (c) => !(c === '\t' || c === '\n' || c === '\r') && /\p{Cc}|\p{Cf}/u.test(c);
const isPunct = (c) => {
  const cp = c.codePointAt(0);
  if ((cp >= 33 && cp <= 47) || (cp >= 58 && cp <= 64) || (cp >= 91 && cp <= 96) || (cp >= 123 && cp <= 126)) return true;
  return /\p{P}/u.test(c);
};
const isCJK = (cp) => (cp >= 0x4e00 && cp <= 0x9fff) || (cp >= 0x3400 && cp <= 0x4dbf) || (cp >= 0x20000 && cp <= 0x2a6df) || (cp >= 0x2a700 && cp <= 0x2b73f) || (cp >= 0x2b740 && cp <= 0x2b81f) || (cp >= 0x2b820 && cp <= 0x2ceaf) || (cp >= 0xf900 && cp <= 0xfaff) || (cp >= 0x2f800 && cp <= 0x2fa1f);

export class WordPiece {
  /** @param {object} tokenizerJson parsed tokenizer.json */
  constructor(tokenizerJson) {
    this.vocab = new Map(Object.entries(tokenizerJson.model.vocab));
    this.unk = this.vocab.get('[UNK]');
    this.cls = this.vocab.get('[CLS]');
    this.sep = this.vocab.get('[SEP]');
    this.maxLen = 128;
  }
  normalize(text) {
    let out = '';
    for (const c of text) {
      const cp = c.codePointAt(0);
      if (cp === 0 || cp === 0xfffd || isControl(c)) continue;
      if (isWhitespace(c)) out += ' ';
      else if (isCJK(cp)) out += ` ${c} `;
      else out += c;
    }
    return out.toLowerCase().normalize('NFD').replace(/\p{Mn}/gu, '');
  }
  preTokenize(text) {
    const words = [];
    let cur = '';
    for (const c of text) {
      if (c === ' ') { if (cur) words.push(cur); cur = ''; }
      else if (isPunct(c)) { if (cur) words.push(cur); words.push(c); cur = ''; }
      else cur += c;
    }
    if (cur) words.push(cur);
    return words;
  }
  wordPiece(word) {
    if ([...word].length > 100) return [this.unk];
    const ids = [];
    let start = 0;
    while (start < word.length) {
      let end = word.length, found = null;
      while (start < end) {
        const piece = (start > 0 ? '##' : '') + word.slice(start, end);
        if (this.vocab.has(piece)) { found = this.vocab.get(piece); break; }
        end--;
      }
      if (found == null) return [this.unk];
      ids.push(found);
      start = end;
    }
    return ids;
  }
  encode(text) {
    const ids = this.preTokenize(this.normalize(text)).flatMap((w) => this.wordPiece(w));
    return [this.cls, ...ids.slice(0, this.maxLen - 2), this.sep];
  }
}

/**
 * Sentence embeddings: tokenize, run the ONNX model, mean-pool over real tokens, L2-normalize.
 * `ort` is onnxruntime-web in the browser or onnxruntime-node in Node; `session` is an InferenceSession.
 */
export function makeEmbedder(ort, session, tokenizer, batchSize = 1) {
  // Batch size 1 by default: padding a batch shifts the quantized model's outputs slightly
  // (cosine about 0.99 against the unpadded run), so every text is embedded on its own, the
  // same way in training, in evaluation and in the browser.
  return async (strings) => {
    const out = [];
    const keep = [];
    for (let i = 0; i < strings.length; i += batchSize) {
      const batch = strings.slice(i, i + batchSize).map((s) => tokenizer.encode(s));
      const L = Math.max(...batch.map((b) => b.length));
      const ids = new BigInt64Array(batch.length * L), mask = new BigInt64Array(batch.length * L), types = new BigInt64Array(batch.length * L);
      batch.forEach((b, r) => b.forEach((id, c) => { ids[r * L + c] = BigInt(id); mask[r * L + c] = 1n; }));
      const feeds = { input_ids: new ort.Tensor('int64', ids, [batch.length, L]), attention_mask: new ort.Tensor('int64', mask, [batch.length, L]) };
      if (session.inputNames.includes('token_type_ids')) feeds.token_type_ids = new ort.Tensor('int64', types, [batch.length, L]);
      const res = await session.run(feeds);
      // Keep the input buffers reachable until the output has been read: onnxruntime-node can
      // read them after the call returns control, and a collected buffer gives wrong numbers.
      keep.push(feeds);
      const h = res[session.outputNames[0]];
      const D = h.dims[2];
      for (let r = 0; r < batch.length; r++) {
        const v = new Float32Array(D);
        const n = batch[r].length;
        for (let t = 0; t < n; t++) for (let d = 0; d < D; d++) v[d] += h.data[(r * L + t) * D + d];
        let norm = 0;
        for (let d = 0; d < D; d++) { v[d] /= n; norm += v[d] * v[d]; }
        norm = Math.sqrt(norm) || 1;
        for (let d = 0; d < D; d++) v[d] /= norm;
        out.push(v);
      }
    }
    keep.length = 0;
    return out;
  };
}
