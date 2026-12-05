# The 32-offer holdout, rerun as development data for the revised reader: rules vs original model vs hybrid

Generated 2026-12-05 by `node eval/run_hybrid.mjs dev2`. 32 offers, 12 publishers, 17 wording templates (near copies grouped), 197 numbers found, 110 tagged loan terms. I wrote the labels.

The revised reader's semantic types and document checks were written while looking at this set's errors, so these numbers are a development score, not a test. The original frozen-reader results on this set are unchanged in `eval/external-v2/RESULTS.md`. The fresh test set is in `eval/external-v3/`.

## As shipped

Rules fill a number when their score share is at least 0.5 (the app's fallback), the model fills at its shipped threshold (0.72), the hybrid fills structured matches and numbers where the model and the rules agree.

| Reader | Labels right (all numbers) | Filled without asking | Right when filled | Offers with a wrong fill | Questions per offer | Wrong 35% verdicts (of verdicts given) |
|---|---|---|---|---|---|---|
| Keyword rules | 53.8% | 98.0% | 54.9% | 26 of 32 | 0.13 | 0 of 0 |
| Original AI model | 46.2% | 58.4% | 56.5% | 26 of 32 | 2.56 | 1 of 4 |
| Hybrid | 99.0% | 92.4% | 99.5% | 1 of 32 | 0.47 | 0 of 9 |

## Matched abstention

The rules and the model fill only their 182 most confident numbers, the same number the hybrid fills, so the comparison is at equal coverage.

| Reader | Labels right (all numbers) | Filled without asking | Right when filled | Offers with a wrong fill | Questions per offer | Wrong 35% verdicts (of verdicts given) |
|---|---|---|---|---|---|---|
| Keyword rules | 53.8% | 92.4% | 58.2% | 26 of 32 | 0.47 | 0 of 0 |
| Original AI model | 46.2% | 92.4% | 47.8% | 30 of 32 | 0.47 | 1 of 4 |
| Hybrid | 99.0% | 92.4% | 99.5% | 1 of 32 | 0.47 | 0 of 9 |

## What the AI model adds (ablation)

The same numbers read five ways. "Hybrid with the AI model off" is the app's own fallback before the model loads. The difference between it and the full hybrid is what the local AI model contributes.

| Reader | Labels right (all numbers) | Filled without asking | Right when filled | Offers with a wrong fill | Questions per offer | Wrong 35% verdicts (of verdicts given) |
|---|---|---|---|---|---|---|
| Keyword rules | 53.8% | 98.0% | 54.9% | 26 of 32 | 0.13 | 0 of 0 |
| Original AI model | 46.2% | 58.4% | 56.5% | 26 of 32 | 2.56 | 1 of 4 |
| Structured rules alone | 98.0% | 98.0% | 97.9% | 4 of 32 | 0.13 | 0 of 17 |
| Hybrid with the AI model off (structured + document checks + keyword rules) | 99.0% | 84.3% | 99.4% | 1 of 32 | 0.97 | 0 of 1 |
| Full hybrid | 99.0% | 92.4% | 99.5% | 1 of 32 | 0.47 | 0 of 9 |

At equal coverage (each reader fills only its 182 most confident numbers, the number the full hybrid fills):

| Reader | Labels right (all numbers) | Filled without asking | Right when filled | Offers with a wrong fill | Questions per offer | Wrong 35% verdicts (of verdicts given) |
|---|---|---|---|---|---|---|
| Keyword rules | 53.8% | 92.4% | 58.2% | 26 of 32 | 0.47 | 0 of 0 |
| Original AI model | 46.2% | 92.4% | 47.8% | 30 of 32 | 0.47 | 1 of 4 |
| Hybrid with the AI model off (structured + document checks + keyword rules) | 99.0% | 92.4% | 99.5% | 1 of 32 | 0.47 | 0 of 9 |
| Full hybrid | 99.0% | 92.4% | 99.5% | 1 of 32 | 0.47 | 0 of 9 |

## One offer per wording template

| Reader | Labels right (all numbers) | Filled without asking | Right when filled | Offers with a wrong fill | Questions per offer | Wrong 35% verdicts (of verdicts given) |
|---|---|---|---|---|---|---|
| Keyword rules | 60.9% | 100.0% | 60.9% | 13 of 17 | 0.00 | 0 of 0 |
| Original AI model | 55.2% | 62.1% | 66.7% | 11 of 17 | 1.94 | 1 of 2 |
| Hybrid | 97.7% | 94.3% | 98.8% | 1 of 17 | 0.29 | 0 of 5 |

"Wrong 35% verdicts" counts offers where the reader's own filled numbers were enough to run the 35% grid and the verdict differed from the verdict on my labels, funded December 5, 2026. On my labels 17 of 32 offers give a verdict; the full hybrid's own filled numbers gave a verdict on 9 of those. Reference inputs are built from my labels only (no reader metadata), unsupported loan shapes are not bypassed, and the hybrid's own charge categories are used.

## By publisher

| Publisher | Offers | Rules right | Model right | Hybrid right | Hybrid offers with a wrong fill |
|---|---|---|---|---|---|
| GoDay | 11 | 50.7% | 40.3% | 98.5% | 0 |
| Captain Cash | 2 | 61.5% | 53.8% | 100.0% | 0 |
| Credit2Go | 3 | 75.0% | 87.5% | 100.0% | 0 |
| EasyCap | 1 | 77.8% | 66.7% | 100.0% | 0 |
| Dolli | 1 | 77.8% | 66.7% | 100.0% | 0 |
| Unity Loans | 1 | 77.8% | 55.6% | 100.0% | 0 |
| Tide Water Financial | 6 | 47.7% | 38.6% | 97.7% | 1 |
| Cash Stop Loans | 2 | 46.2% | 46.2% | 100.0% | 0 |
| Government of Nova Scotia | 2 | 33.3% | 33.3% | 100.0% | 0 |
| Government of Manitoba | 1 | 25.0% | 25.0% | 100.0% | 0 |
| Consumer Protection BC | 1 | 33.3% | 0.0% | 100.0% | 0 |
| Government of Alberta | 1 | 0.0% | 0.0% | 100.0% | 0 |

## Template groups with more than one offer

- G1: H01, H06, H07, H23
- G21: H02, H03, H05, H08, H21, H22, H24, H25, H26
- G9: H09, H10, H11
- G17: H17, H18, H19

## Finder coverage

Every tagged number was returned by the finder.

## Every hybrid error

| Offer | Number | Truth | Hybrid | How | Filled without asking? | Model | Rules |
|---|---|---|---|---|---|---|---|
| H04 | $14.00 | other | payment | disagree | no, asked | payment | advance |
| H20 | $539.45 | other | payment | structured | yes | payment | other |
