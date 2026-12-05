# Fresh test set (round 3): rules vs original model vs hybrid

Generated 2026-12-05 by `node eval/run_hybrid.mjs test3`. 34 offers, 19 publishers, 26 wording templates (near copies grouped), 183 numbers found, 140 tagged loan terms. I wrote the labels.

The reader files were frozen and hashed (`frozen.json`) before these offers were collected, and the labels were committed before this script was first run on them.

## As shipped

Rules fill a number when their score share is at least 0.5 (the app's fallback), the model fills at its shipped threshold (0.72), the hybrid fills structured matches and numbers where the model and the rules agree.

| Reader | Labels right (all numbers) | Filled without asking | Right when filled | Offers with a wrong fill | Questions per offer | Wrong 35% verdicts (of verdicts given) |
|---|---|---|---|---|---|---|
| Keyword rules | 63.9% | 100.0% | 63.9% | 26 of 34 | 0.00 | 1 of 5 |
| Original AI model | 55.2% | 68.9% | 65.1% | 22 of 34 | 1.68 | 0 of 2 |
| Hybrid | 73.8% | 75.4% | 81.9% | 14 of 34 | 1.32 | 0 of 4 |

## Matched abstention

The rules and the model fill only their 138 most confident numbers, the same number the hybrid fills, so the comparison is at equal coverage.

| Reader | Labels right (all numbers) | Filled without asking | Right when filled | Offers with a wrong fill | Questions per offer | Wrong 35% verdicts (of verdicts given) |
|---|---|---|---|---|---|---|
| Keyword rules | 63.9% | 75.4% | 65.2% | 24 of 34 | 1.32 | 1 of 5 |
| Original AI model | 55.2% | 75.4% | 62.3% | 25 of 34 | 1.32 | 0 of 2 |
| Hybrid | 73.8% | 75.4% | 81.9% | 14 of 34 | 1.32 | 0 of 4 |

## What the AI model adds (ablation)

The same numbers read five ways. "Hybrid with the AI model off" is the app's own fallback before the model loads. The difference between it and the full hybrid is what the local AI model contributes.

| Reader | Labels right (all numbers) | Filled without asking | Right when filled | Offers with a wrong fill | Questions per offer | Wrong 35% verdicts (of verdicts given) |
|---|---|---|---|---|---|---|
| Keyword rules | 63.9% | 100.0% | 63.9% | 26 of 34 | 0.00 | 1 of 5 |
| Original AI model | 55.2% | 68.9% | 65.1% | 22 of 34 | 1.68 | 0 of 2 |
| Structured rules alone | 77.0% | 72.1% | 88.6% | 10 of 34 | 1.50 | 0 of 8 |
| Hybrid with the AI model off (structured + document checks + keyword rules) | 76.5% | 87.4% | 75.0% | 19 of 34 | 0.68 | 0 of 4 |
| Full hybrid | 73.8% | 75.4% | 81.9% | 14 of 34 | 1.32 | 0 of 4 |

At equal coverage (each reader fills only its 138 most confident numbers, the number the full hybrid fills):

| Reader | Labels right (all numbers) | Filled without asking | Right when filled | Offers with a wrong fill | Questions per offer | Wrong 35% verdicts (of verdicts given) |
|---|---|---|---|---|---|---|
| Keyword rules | 63.9% | 75.4% | 65.2% | 24 of 34 | 1.32 | 1 of 5 |
| Original AI model | 55.2% | 75.4% | 62.3% | 25 of 34 | 1.32 | 0 of 2 |
| Hybrid with the AI model off (structured + document checks + keyword rules) | 76.5% | 75.4% | 81.9% | 16 of 34 | 1.32 | 0 of 4 |
| Full hybrid | 73.8% | 75.4% | 81.9% | 14 of 34 | 1.32 | 0 of 4 |

## One offer per wording template

| Reader | Labels right (all numbers) | Filled without asking | Right when filled | Offers with a wrong fill | Questions per offer | Wrong 35% verdicts (of verdicts given) |
|---|---|---|---|---|---|---|
| Keyword rules | 62.4% | 100.0% | 62.4% | 18 of 26 | 0.00 | 1 of 4 |
| Original AI model | 54.9% | 67.7% | 64.4% | 14 of 26 | 1.65 | 0 of 2 |
| Hybrid | 69.9% | 72.9% | 80.4% | 9 of 26 | 1.38 | 0 of 3 |

"Wrong 35% verdicts" counts offers where the reader's own filled numbers were enough to run the 35% grid and the verdict differed from the verdict on my labels, funded December 5, 2026. On my labels 15 of 34 offers give a verdict; the full hybrid's own filled numbers gave a verdict on 4 of those. Reference inputs are built from my labels only (no reader metadata), unsupported loan shapes are not bypassed, and the hybrid's own charge categories are used.

## By publisher

| Publisher | Offers | Rules right | Model right | Hybrid right | Hybrid offers with a wrong fill |
|---|---|---|---|---|---|
| Avant | 1 | 33.3% | 50.0% | 66.7% | 1 |
| Best Egg | 4 | 60.0% | 40.0% | 100.0% | 0 |
| Citi | 2 | 83.3% | 83.3% | 83.3% | 0 |
| Discover | 2 | 83.3% | 83.3% | 83.3% | 0 |
| Happy Money | 2 | 60.0% | 40.0% | 40.0% | 0 |
| Harmoney | 1 | 50.0% | 62.5% | 87.5% | 0 |
| LendingClub | 2 | 53.8% | 53.8% | 53.8% | 2 |
| MONEYME | 1 | 87.5% | 62.5% | 75.0% | 1 |
| Moneysmart (ASIC) | 4 | 80.0% | 26.7% | 60.0% | 1 |
| OneMain Financial | 2 | 85.7% | 42.9% | 42.9% | 1 |
| OppLoans | 1 | 20.0% | 20.0% | 40.0% | 1 |
| Plenti | 1 | 75.0% | 50.0% | 100.0% | 0 |
| Prosper | 2 | 50.0% | 56.3% | 75.0% | 2 |
| Upgrade | 2 | 61.1% | 61.1% | 66.7% | 2 |
| Upstart | 2 | 81.3% | 68.8% | 81.3% | 2 |
| Wells Fargo | 1 | 50.0% | 75.0% | 75.0% | 0 |
| Wisr | 1 | 71.4% | 57.1% | 71.4% | 1 |
| LendingMate | 2 | 55.6% | 66.7% | 100.0% | 0 |
| SkyCap Financial | 1 | 60.0% | 100.0% | 100.0% | 0 |

## Template groups with more than one offer

- G1: R01, R20
- G2: R02, R03, R04, R05
- G13: R13, R28, R29
- G15: R15, R31
- G24: R24, R25

## Finder coverage

Every tagged number was returned by the finder.

## Every hybrid error

| Offer | Number | Truth | Hybrid | How | Filled without asking? | Model | Rules |
|---|---|---|---|---|---|---|---|
| R01 | $5,130.57 | other | advance | structured | yes | fee | advance |
| R01 | 36 | count | other | agree | yes | other | other |
| R07 | 2.00% | other | rate | structured | yes | rate | rate |
| R09 | $25,000 | other | payment | disagree | no, asked | payment | other |
| R11 | 8.95% | other | rate | structured | yes | rate | rate |
| R11 | 35.99% | other | rate | structured | yes | rate | rate |
| R11 | $5,000 | other | payment | disagree | no, asked | payment | other |
| R11 | $50,000 | other | fee | disagree | no, asked | fee | advance |
| R11 | $15,000 | other | advance | disagree | no, asked | advance | other |
| R11 | 11.09% | other | rate | structured | yes | rate | rate |
| R12 | $21,884 | other | advance | disagree | no, asked | advance | payment |
| R13 | 6% | fee | rate | structured | yes | rate | rate |
| R13 | $14,346 | other | advance | agree | yes | advance | advance |
| R14 | $1,000 | other | advance | agree | yes | advance | advance |
| R14 | $75,000 | other | fee | disagree | no, asked | fee | advance |
| R14 | 24 | other | term | structured | yes | term | term |
| R14 | 84 | other | term | structured | yes | term | term |
| R15 | $38,973.48 | other | payment | structured | yes | payment | other |
| R15 | $495 | fee | payment | disagree | no, asked | payment | fee |
| R16 | $3,360 | other | payment | structured | yes | payment | other |
| R16 | $1,360 | other | payment | disagree | no, asked | payment | other |
| R17 | $240 | fee | payment | disagree | no, asked | payment | fee |
| R17 | $816 | other | fee | disagree | no, asked | fee | other |
| R18 | $400 | fee | advance | disagree | no, asked | advance | fee |
| R18 | $80 | fee | payment | disagree | no, asked | payment | fee |
| R20 | 60 | count | other | agree | yes | other | other |
| R21 | $2,100 | other | advance | disagree | no, asked | advance | other |
| R21 | $3,000 | other | fee | disagree | no, asked | fee | other |
| R21 | $3,100 | other | fee | disagree | no, asked | fee | other |
| R22 | $100 | fee | advance | disagree | no, asked | advance | fee |
| R22 | $1,000 | advance | fee | agree | yes | fee | fee |
| R22 | $900 | other | advance | agree | yes | advance | advance |
| R24 | 8.99% | fee | rate | structured | yes | rate | rate |
| R24 | $9,101.00 | other | payment | disagree | no, asked | payment | advance |
| R25 | 8.99% | fee | rate | structured | yes | rate | rate |
| R25 | $9,101.00 | other | payment | disagree | no, asked | payment | advance |
| R26 | 5% | fee | rate | structured | yes | rate | rate |
| R26 | $9,500 | other | fee | agree | yes | fee | fee |
| R27 | 5% | fee | rate | agree | yes | rate | rate |
| R27 | $9,500 | other | fee | disagree | no, asked | fee | advance |
| R27 | $10,000 | advance | fee | disagree | no, asked | fee | advance |
| R27 | $9,500 | other | advance | structured-check | no, asked | fee | fee |
| R28 | $1000 | other | advance | agree | yes | advance | advance |
| R29 | 8.31% | fee | rate | structured | yes | rate | rate |
| R29 | $9,169 | other | advance | agree | yes | advance | advance |
| R30 | $15,000 | advance | payment | disagree | no, asked | payment | other |
| R31 | $650 | fee | advance | disagree | no, asked | advance | fee |
| R31 | $37,103.74 | other | fee | agree | yes | fee | fee |
