# Reader evaluation

Commit f629012, run 2026-12-04. Test set: 36 held-out offers, 166 numbers, 24 charges. Regenerate with `node eval/run_eval.mjs`.

The test offers were written separately from the training templates, in other layouts and channels (texts, emails, disclosure boxes, ads). They were written by the same author as the templates, so this is a first check, not the independent 150-offer test the project still needs.

One disclosure: the test set has been scored three times. Run 1 (December 4, 2026) showed the generator had no payday-style templates, so I added eight and retrained; run 1 scored 72.3% for the head and 63.3% for the rules. After run 2 I found that the Node runtime I had used for embeddings gave nondeterministic numbers on padded batches, so training and evaluation moved to the same WebAssembly runtime the browser uses, one text at a time, and the heads were retrained with no other change. The table below is run 3. The thresholds were still set on the validation split only.

## Labelling every number

| Method | Accuracy | Macro F1 |
|---|---|---|
| Keyword rules | 63.3% | 68.0% |
| Embedding head alone | 78.9% | 79.0% |
| Shipped head (model), before abstaining | 78.9% | 79.0% |

With the confidence threshold of 0.72 (temperature 0.75, both set on the validation split), the shipped head fills 78.3% of numbers on its own and is right on 86.9% of those. The rest become questions.

## Whole offers (advance, payment, count or term, fee, add-on)

| Method | Right with no questions | Asked at least one question, no wrong fill | At least one wrong fill |
|---|---|---|---|
| Keyword rules | 2 | 0 | 34 |
| Embedding head alone | 12 | 0 | 24 |
| Shipped head with questions | 9 | 16 | 11 |

## Sorting charges into Criminal Code categories

| Method | Accuracy |
|---|---|
| Keyword rules | 95.8% |
| Embedding head | 100.0% |

## Per-role scores (shipped head, before abstaining)

| Role | Support | Precision | Recall | F1 | Rules F1 |
|---|---|---|---|---|---|
| advance | 36 | 93.3% | 77.8% | 84.8% | 63.5% |
| payment | 36 | 76.1% | 97.2% | 85.4% | 67.8% |
| count | 27 | 73.3% | 81.5% | 77.2% | 66.7% |
| fee | 14 | 76.5% | 92.9% | 83.9% | 62.9% |
| addon | 10 | 100.0% | 60.0% | 75.0% | 72.7% |
| rate | 4 | 80.0% | 100.0% | 88.9% | 88.9% |
| term | 9 | 64.3% | 100.0% | 78.3% | 72.0% |
| other | 30 | 77.8% | 46.7% | 58.3% | 49.4% |

## Reliability (shipped head)

| Confidence | Numbers | Mean confidence | Accuracy |
|---|---|---|---|
| 0.00-0.50 | 14 | 41.9% | 42.9% |
| 0.50-0.70 | 21 | 60.3% | 57.1% |
| 0.70-0.85 | 24 | 79.4% | 75.0% |
| 0.85-0.95 | 30 | 89.8% | 83.3% |
| 0.95-1.00 | 77 | 98.3% | 90.9% |

## Every error on the test set

| Offer | Number | Truth | Predicted | Confidence | Asked the user? |
|---|---|---|---|---|---|
| 1 | $98.40 | payment | other | 0.563 | yes |
| 3 | $1,500 | other | advance | 0.7 | yes |
| 5 | 20 | count | term | 0.917 | no |
| 5 | 12,000 | other | count | 0.68 | yes |
| 6 | 2219 | other | count | 0.969 | no |
| 7 | 4.8 | other | count | 0.572 | yes |
| 9 | $2,000 | advance | other | 0.675 | yes |
| 13 | 14 | count | term | 0.902 | no |
| 13 | $2 | addon | payment | 0.994 | no |
| 14 | $8,000 | advance | other | 0.37 | yes |
| 15 | $3,600 | advance | fee | 0.333 | yes |
| 16 | $2,750 | advance | fee | 0.369 | yes |
| 17 | $1,250 | advance | payment | 0.947 | no |
| 17 | $45 | other | fee | 0.913 | no |
| 18 | $1,140 | other | payment | 0.844 | no |
| 18 | one | other | term | 0.309 | yes |
| 19 | 78 | count | other | 0.462 | yes |
| 21 | 28 | count | term | 0.968 | no |
| 21 | $3.80 | addon | payment | 0.738 | no |
| 22 | $56 | other | payment | 0.341 | yes |
| 23 | 1 | other | count | 0.817 | no |
| 23 | 2 | other | count | 0.577 | yes |
| 23 | 3 | other | count | 0.854 | no |
| 24 | $9.99 | addon | payment | 0.719 | yes |
| 25 | $30 | fee | payment | 0.784 | no |
| 26 | $15,000 | other | advance | 0.977 | no |
| 26 | $3,500 | advance | payment | 0.629 | yes |
| 26 | 40 | count | term | 0.989 | no |
| 27 | $2,300 | advance | fee | 0.535 | yes |
| 28 | 0% | other | rate | 0.998 | no |
| 28 | 30 | other | count | 0.418 | yes |
| 28 | $1,100 | advance | payment | 0.995 | no |
| 29 | 15 | other | count | 0.788 | no |
| 35 | $25 | other | payment | 0.415 | yes |
| 36 | $4.50 | addon | payment | 0.521 | yes |
