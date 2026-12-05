# Fresh holdout: rules vs original model vs hybrid

Generated 2026-12-05 by `node eval/run_hybrid.mjs holdout`. 32 offers, 12 publishers, 17 wording templates (near copies grouped), 197 numbers found, 110 tagged loan terms. I wrote the labels.

The reader files were frozen and hashed (`frozen.json`) before these offers were collected, and the labels were committed before this script was first run on them.

## As shipped

Rules fill a number when their score share is at least 0.5 (the app's fallback), the model fills at its shipped threshold (0.72), the hybrid fills structured matches and numbers where the model and the rules agree.

| Reader | Labels right (all numbers) | Filled without asking | Right when filled | Offers with a wrong fill | Questions per offer | Wrong 35% verdicts (of verdicts given) |
|---|---|---|---|---|---|---|
| Keyword rules | 53.8% | 98.0% | 54.9% | 26 of 32 | 0.13 | 0 of 0 |
| Original AI model | 46.2% | 58.4% | 56.5% | 26 of 32 | 2.56 | 1 of 4 |
| Hybrid | 80.2% | 88.3% | 86.2% | 14 of 32 | 0.72 | 0 of 4 |

## Matched abstention

The rules and the model fill only their 174 most confident numbers, the same number the hybrid fills, so the comparison is at equal coverage.

| Reader | Labels right (all numbers) | Filled without asking | Right when filled | Offers with a wrong fill | Questions per offer | Wrong 35% verdicts (of verdicts given) |
|---|---|---|---|---|---|---|
| Keyword rules | 53.8% | 88.3% | 59.8% | 26 of 32 | 0.72 | 0 of 0 |
| Original AI model | 46.2% | 88.3% | 49.4% | 29 of 32 | 0.72 | 1 of 4 |
| Hybrid | 80.2% | 88.3% | 86.2% | 14 of 32 | 0.72 | 0 of 4 |

## One offer per wording template

| Reader | Labels right (all numbers) | Filled without asking | Right when filled | Offers with a wrong fill | Questions per offer | Wrong 35% verdicts (of verdicts given) |
|---|---|---|---|---|---|---|
| Keyword rules | 60.9% | 100.0% | 60.9% | 13 of 17 | 0.00 | 0 of 0 |
| Original AI model | 55.2% | 62.1% | 66.7% | 11 of 17 | 1.94 | 1 of 2 |
| Hybrid | 77.0% | 88.5% | 81.8% | 8 of 17 | 0.59 | 0 of 1 |

"Wrong 35% verdicts" counts offers where the reader's own filled numbers were enough to run the 35% grid and the verdict differed from the verdict on my labels, funded December 5, 2026. Offers where a reader left a needed number to the user give no verdict, so they are not counted as wrong.

## By publisher

| Publisher | Offers | Rules right | Model right | Hybrid right | Hybrid offers with a wrong fill |
|---|---|---|---|---|---|
| GoDay | 11 | 50.7% | 40.3% | 82.1% | 5 |
| Captain Cash | 2 | 61.5% | 53.8% | 69.2% | 2 |
| Credit2Go | 3 | 75.0% | 87.5% | 93.8% | 1 |
| EasyCap | 1 | 77.8% | 66.7% | 88.9% | 1 |
| Dolli | 1 | 77.8% | 66.7% | 88.9% | 1 |
| Unity Loans | 1 | 77.8% | 55.6% | 88.9% | 1 |
| Tide Water Financial | 6 | 47.7% | 38.6% | 81.8% | 2 |
| Cash Stop Loans | 2 | 46.2% | 46.2% | 84.6% | 0 |
| Government of Nova Scotia | 2 | 33.3% | 33.3% | 66.7% | 0 |
| Government of Manitoba | 1 | 25.0% | 25.0% | 50.0% | 0 |
| Consumer Protection BC | 1 | 33.3% | 0.0% | 0.0% | 0 |
| Government of Alberta | 1 | 0.0% | 0.0% | 50.0% | 1 |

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
| H03 | 14% | other | rate | agree | yes | rate | rate |
| H04 | $100.00 | advance | other | structured | yes | payment | advance |
| H04 | $14.00 | other | payment | disagree | no, asked | payment | advance |
| H05 | $14 | other | fee | structured | yes | fee | fee |
| H05 | $100 | other | fee | agree | yes | fee | fee |
| H08 | $100.00 | other | fee | disagree | no, asked | fee | payment |
| H08 | $342.00 | payment | fee | disagree | no, asked | fee | other |
| H08 | $14.00 | other | payment | disagree | no, asked | payment | other |
| H08 | $100.00 | other | fee | disagree | no, asked | fee | payment |
| H09 | $42 | other | fee | structured | yes | fee | fee |
| H10 | $70 | other | fee | structured | yes | fee | fee |
| H11 | $140 | other | fee | structured | yes | fee | fee |
| H12 | $750 | other | payment | structured | yes | payment | other |
| H13 | $750 | other | payment | structured | yes | payment | other |
| H13 | $45 | other | fee | structured | yes | fee | fee |
| H13 | $25 | other | fee | structured | yes | fee | fee |
| H16 | $257.48 | payment | other | structured | yes | payment | payment |
| H17 | $1,115.04 | other | payment | structured | yes | payment | other |
| H18 | $1,115.04 | other | payment | structured | yes | payment | other |
| H19 | $1,115.04 | other | payment | structured | yes | payment | other |
| H20 | $39.45 | other | payment | disagree | no, asked | payment | other |
| H20 | $539.45 | other | payment | structured | yes | payment | other |
| H21 | 14% | other | rate | agree | yes | rate | rate |
| H21 | $42 | other | fee | disagree | no, asked | fee | advance |
| H22 | 14% | other | fee | structured | yes | rate | rate |
| H22 | $42 | other | fee | disagree | no, asked | fee | other |
| H24 | $70 | other | fee | disagree | no, asked | fee | other |
| H25 | $42 | other | fee | disagree | no, asked | fee | other |
| H26 | 14% | other | rate | agree | yes | rate | rate |
| H26 | $342 | payment | advance | disagree | no, asked | advance | other |
| H28 | $20 | other | advance | disagree | no, asked | advance | fee |
| H28 | 30% | other | rate | structured | yes | rate | rate |
| H30 | 14 per cent | other | rate | agree | yes | rate | rate |
| H30 | $100 | advance | payment | disagree | no, asked | payment | other |
| H31 | 14% | other | rate | agree | yes | rate | rate |
| H31 | $100 | advance | fee | disagree | no, asked | fee | other |
| H31 | $14 | other | fee | disagree | no, asked | fee | other |
| H32 | $1,500 | other | advance | structured | yes | advance | advance |
| H32 | 62 | other | term | structured | yes | term | term |
