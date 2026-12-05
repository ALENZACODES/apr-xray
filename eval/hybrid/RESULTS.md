# Development set (the 24-offer pilot): rules vs original model vs hybrid

Generated 2026-12-05 by `node eval/run_hybrid.mjs dev`. 24 offers, 15 publishers, 17 wording templates (near copies grouped), 161 numbers found, 107 tagged loan terms. I wrote the labels.

The hybrid's structured rules were written while looking at this set's errors, so these numbers are a development score, not a test. The fresh holdout is in `eval/external-v2/`.

## As shipped

Rules fill a number when their score share is at least 0.5 (the app's fallback), the model fills at its shipped threshold (0.72), the hybrid fills structured matches and numbers where the model and the rules agree.

| Reader | Labels right (all numbers) | Filled without asking | Right when filled | Offers with a wrong fill | Questions per offer | Wrong 35% verdicts (of verdicts given) |
|---|---|---|---|---|---|---|
| Keyword rules | 62.1% | 100.0% | 62.1% | 21 of 24 | 0.00 | 0 of 3 |
| Original AI model | 54.0% | 60.2% | 70.1% | 17 of 24 | 2.67 | 0 of 3 |
| Hybrid | 92.5% | 90.1% | 98.6% | 2 of 24 | 0.67 | 0 of 14 |

## Matched abstention

The rules and the model fill only their 145 most confident numbers, the same number the hybrid fills, so the comparison is at equal coverage.

| Reader | Labels right (all numbers) | Filled without asking | Right when filled | Offers with a wrong fill | Questions per offer | Wrong 35% verdicts (of verdicts given) |
|---|---|---|---|---|---|---|
| Keyword rules | 62.1% | 90.1% | 66.2% | 21 of 24 | 0.67 | 0 of 3 |
| Original AI model | 54.0% | 90.1% | 55.9% | 22 of 24 | 0.67 | 0 of 4 |
| Hybrid | 92.5% | 90.1% | 98.6% | 2 of 24 | 0.67 | 0 of 14 |

## One offer per wording template

| Reader | Labels right (all numbers) | Filled without asking | Right when filled | Offers with a wrong fill | Questions per offer | Wrong 35% verdicts (of verdicts given) |
|---|---|---|---|---|---|---|
| Keyword rules | 72.8% | 100.0% | 72.8% | 14 of 17 | 0.00 | 0 of 3 |
| Original AI model | 61.4% | 70.2% | 75.0% | 12 of 17 | 2.00 | 0 of 3 |
| Hybrid | 91.2% | 88.6% | 99.0% | 1 of 17 | 0.76 | 0 of 11 |

"Wrong 35% verdicts" counts offers where the reader's own filled numbers were enough to run the 35% grid and the verdict differed from the verdict on my labels, funded December 5, 2026. Offers where a reader left a needed number to the user give no verdict, so they are not counted as wrong.

## By publisher

| Publisher | Offers | Rules right | Model right | Hybrid right | Hybrid offers with a wrong fill |
|---|---|---|---|---|---|
| Cash 4 You | 4 | 59.4% | 59.4% | 93.8% | 0 |
| Express Cash | 1 | 88.9% | 44.4% | 100.0% | 0 |
| 365 Loans | 2 | 90.9% | 81.8% | 100.0% | 0 |
| 514Loans | 1 | 100.0% | 57.1% | 85.7% | 0 |
| Government of Ontario | 1 | 50.0% | 50.0% | 83.3% | 1 |
| My Canada Payday | 3 | 21.1% | 15.8% | 94.7% | 1 |
| Speedy Cash | 1 | 28.6% | 28.6% | 85.7% | 0 |
| Lenditt (App Store listing) | 2 | 52.9% | 58.8% | 100.0% | 0 |
| Prudent Financial | 1 | 50.0% | 33.3% | 66.7% | 0 |
| Alter Cash | 1 | 80.0% | 50.0% | 80.0% | 0 |
| Spring Financial | 1 | 100.0% | 100.0% | 100.0% | 0 |
| Loansville | 1 | 83.3% | 66.7% | 100.0% | 0 |
| iCash | 2 | 58.3% | 50.0% | 100.0% | 0 |
| Magical Credit | 2 | 77.8% | 88.9% | 88.9% | 0 |
| Loans Canada | 1 | 66.7% | 66.7% | 83.3% | 0 |

## Template groups with more than one offer

- G7: X07, X08, X10, X11, X12, X13, X20, X21

## Finder coverage

Every tagged number was returned by the finder.

## Every hybrid error

| Offer | Number | Truth | Hybrid | How | Filled without asking? | Model | Rules |
|---|---|---|---|---|---|---|---|
| X05 | $14.93 | other | fee | disagree | no, asked | fee | other |
| X06 | $570 | payment | advance | agree | yes | advance | advance |
| X09 | 1 | other | count | disagree | no, asked | count | other |
| X09 | $1,268.77 | other | fee | disagree | no, asked | fee | other |
| X12 | $342 | payment | other | structured | yes | fee | other |
| X13 | $342 | payment | advance | disagree | no, asked | advance | other |
| X16 | $1,020.00 | other | payment | disagree | no, asked | payment | advance |
| X16 | $20 | fee | advance | disagree | no, asked | advance | fee |
| X17 | one | other | count | disagree | no, asked | count | other |
| X17 | $14.71 | other | advance | disagree | no, asked | advance | other |
| X22 | 36 | count | term | disagree | no, asked | term | other |
| X24 | $169.76 | other | fee | disagree | no, asked | fee | other |
