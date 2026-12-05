import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { WordPiece } from '../src/reader/tokenizer.js';
import { embed } from '../tools/embed_node.mjs';

// Expected ids were produced by the reference Hugging Face tokenizer for this model
// (AutoTokenizer, Xenova/all-MiniLM-L6-v2) on December 4, 2026.
const CASES = [["$3,000 today. 78 biweekly payments of $72.", [101, 1002, 1017, 1010, 2199, 2651, 1012, 6275, 12170, 28075, 2135, 10504, 1997, 1002, 5824, 1012, 102]], ["Hi Sam, café naïve résumé! Loan #2219: [AMOUNT] per-payment add-on (optional).", [101, 7632, 3520, 1010, 7668, 15743, 13746, 999, 5414, 1001, 19594, 2683, 1024, 1031, 3815, 1033, 2566, 1011, 7909, 5587, 1011, 2006, 1006, 11887, 1007, 1012, 102]], ["e-transfer 416-555-0142 x2 ##weird ... “smart”", [101, 1041, 1011, 4651, 4601, 2575, 1011, 29541, 1011, 5890, 20958, 1060, 2475, 1001, 1001, 6881, 1012, 1012, 1012, 1523, 6047, 1524, 102]]];
const tok = new WordPiece(JSON.parse(readFileSync(new URL('../models/Xenova/all-MiniLM-L6-v2/tokenizer.json', import.meta.url), 'utf8')));

test('WordPiece tokenizer matches the reference tokenizer', () => {
  for (const [text, ids] of CASES) assert.deepEqual(tok.encode(text), ids, text);
});
test('embeddings are unit length and deterministic', async () => {
  const [a] = await embed(['Borrow [AMOUNT] today.']);
  const [b] = await embed(['Borrow [AMOUNT] today.']);
  assert.equal(a.length, 384);
  let n = 0, d = 0;
  for (let i = 0; i < 384; i++) { n += a[i] * a[i]; d = Math.max(d, Math.abs(a[i] - b[i])); }
  assert.ok(Math.abs(n - 1) < 1e-5);
  assert.equal(d, 0);
});
