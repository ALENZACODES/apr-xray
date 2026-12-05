# Development set (the 24-offer pilot): rules vs original model vs hybrid

Generated 2026-12-05 by `node eval/run_hybrid.mjs dev`. 24 offers, 15 publishers, 17 wording templates (near copies grouped), 161 numbers found, 107 tagged loan terms. I wrote the labels.

The hybrid's structured rules were written while looking at this set's errors, so these numbers are a development score, not a test. The fresh holdout is in `eval/external-v2/`.

## As shipped

Rules fill a number when their score share is at least 0.5 (the app's fallback), the model fills at its shipped threshold (0.72), the hybrid fills structured matches and numbers where the model and the rules agree.

| Reader | Labels right (all numbers) | Filled without asking | Right when filled | Offers with a wrong fill | Questions per offer | Wrong 35% verdicts (of verdicts given) |
|---|---|---|---|---|---|---|
| Keyword rules | 62.1% | 100.0% | 62.1% | 21 of 24 | 0.00 | 0 of 3 |
| Original AI model | 54.0% | 60.2% | 70.1% | 17 of 24 | 2.67 | 0 of 3 |
| Hybrid | 95.0% | 87.6% | 98.6% | 2 of 24 | 0.83 | 0 of 14 |

## Matched abstention

The rules and the model fill only their 141 most confident numbers, the same number the hybrid fills, so the comparison is at equal coverage.

| Reader | Labels right (all numbers) | Filled without asking | Right when filled | Offers with a wrong fill | Questions per offer | Wrong 35% verdicts (of verdicts given) |
|---|---|---|---|---|---|---|
| Keyword rules | 62.1% | 87.6% | 66.0% | 21 of 24 | 0.83 | 1 of 4 |
| Original AI model | 54.0% | 87.6% | 57.4% | 22 of 24 | 0.83 | 0 of 4 |
| Hybrid | 95.0% | 87.6% | 98.6% | 2 of 24 | 0.83 | 0 of 14 |

## What the AI model adds (ablation)

The same numbers read five ways. "Hybrid with the AI model off" is the app's own fallback before the model loads. The difference between it and the full hybrid is what the local AI model contributes.

| Reader | Labels right (all numbers) | Filled without asking | Right when filled | Offers with a wrong fill | Questions per offer | Wrong 35% verdicts (of verdicts given) |
|---|---|---|---|---|---|---|
| Keyword rules | 62.1% | 100.0% | 62.1% | 21 of 24 | 0.00 | 0 of 3 |
| Original AI model | 54.0% | 60.2% | 70.1% | 17 of 24 | 2.67 | 0 of 3 |
| Structured rules alone | 93.2% | 90.7% | 99.3% | 1 of 24 | 0.63 | 0 of 16 |
| Hybrid with the AI model off (structured + document checks + keyword rules) | 95.0% | 88.8% | 94.4% | 7 of 24 | 0.75 | 0 of 7 |
| Full hybrid | 95.0% | 87.6% | 98.6% | 2 of 24 | 0.83 | 0 of 14 |

At equal coverage (each reader fills only its 141 most confident numbers, the number the full hybrid fills):

| Reader | Labels right (all numbers) | Filled without asking | Right when filled | Offers with a wrong fill | Questions per offer | Wrong 35% verdicts (of verdicts given) |
|---|---|---|---|---|---|---|
| Keyword rules | 62.1% | 87.6% | 66.0% | 21 of 24 | 0.83 | 1 of 4 |
| Original AI model | 54.0% | 87.6% | 57.4% | 22 of 24 | 0.83 | 0 of 4 |
| Hybrid with the AI model off (structured + document checks + keyword rules) | 95.0% | 87.6% | 94.3% | 7 of 24 | 0.83 | 0 of 7 |
| Full hybrid | 95.0% | 87.6% | 98.6% | 2 of 24 | 0.83 | 0 of 14 |

## One offer per wording template

| Reader | Labels right (all numbers) | Filled without asking | Right when filled | Offers with a wrong fill | Questions per offer | Wrong 35% verdicts (of verdicts given) |
|---|---|---|---|---|---|---|
| Keyword rules | 72.8% | 100.0% | 72.8% | 14 of 17 | 0.00 | 0 of 3 |
| Original AI model | 61.4% | 70.2% | 75.0% | 12 of 17 | 2.00 | 0 of 3 |
| Hybrid | 93.9% | 87.7% | 99.0% | 1 of 17 | 0.82 | 0 of 11 |

"Wrong 35% verdicts" counts offers where the reader's own filled numbers were enough to run the 35% grid and the verdict differed from the verdict on my labels, funded December 5, 2026. On my labels 20 of 24 offers give a verdict; the full hybrid's own filled numbers gave a verdict on 14 of those. Reference inputs are built from my labels only (no reader metadata), unsupported loan shapes are not bypassed, and the hybrid's own charge categories are used.

## By publisher

| Publisher | Offers | Rules right | Model right | Hybrid right | Hybrid offers with a wrong fill |
|---|---|---|---|---|---|
| Cash 4 You | 4 | 59.4% | 59.4% | 96.9% | 0 |
| Express Cash | 1 | 88.9% | 44.4% | 88.9% | 0 |
| 365 Loans | 2 | 90.9% | 81.8% | 100.0% | 0 |
| 514Loans | 1 | 100.0% | 57.1% | 100.0% | 0 |
| Government of Ontario | 1 | 50.0% | 50.0% | 83.3% | 1 |
| My Canada Payday | 3 | 21.1% | 15.8% | 94.7% | 1 |
| Speedy Cash | 1 | 28.6% | 28.6% | 100.0% | 0 |
| Lenditt (App Store listing) | 2 | 52.9% | 58.8% | 100.0% | 0 |
| Prudent Financial | 1 | 50.0% | 33.3% | 66.7% | 0 |
| Alter Cash | 1 | 80.0% | 50.0% | 90.0% | 0 |
| Spring Financial | 1 | 100.0% | 100.0% | 100.0% | 0 |
| Loansville | 1 | 83.3% | 66.7% | 100.0% | 0 |
| iCash | 2 | 58.3% | 50.0% | 100.0% | 0 |
| Magical Credit | 2 | 77.8% | 88.9% | 88.9% | 0 |
| Loans Canada | 1 | 66.7% | 66.7% | 100.0% | 0 |

## Template groups with more than one offer

- G7: X07, X08, X10, X11, X12, X13, X20, X21

## Finder coverage

Every tagged number was returned by the finder.

## Every hybrid error

| Offer | Number | Truth | Hybrid | How | Filled without asking? | Model | Rules |
|---|---|---|---|---|---|---|---|
| X02 | $183.69 | other | fee | disagree | no, asked | fee | other |
| X06 | $570 | payment | advance | agree | yes | advance | advance |
| X09 | 1 | other | count | disagree | no, asked | count | other |
| X12 | $342 | payment | other | structured | yes | fee | other |
| X16 | $1,020.00 | other | payment | disagree | no, asked | payment | advance |
| X16 | $20 | fee | advance | disagree | no, asked | advance | fee |
| X17 | one | other | count | disagree | no, asked | count | other |
| X22 | 36 | count | term | disagree | no, asked | term | other |
