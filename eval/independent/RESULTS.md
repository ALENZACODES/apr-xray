# Outside-text pilot: results

Run 2026-12-05 with the frozen model (hashes checked, see PROTOCOL.md). Regenerate with `node eval/run_independent.mjs`.

24 offers from 15 publishers, 161 numbers found by the finder, 107 tagged loan terms. 0 offers are near copies of another offer's wording. I wrote the labels, the lenders wrote the text. This is a small pilot, not the 150-offer independent test.

## What this shows

On text written by lenders, the shipped model did worse than the keyword rules: 54.0% of numbers labelled right against 62.1%. On my own test set it was 78.9% against 63.3%. The model is good at rates (22 of 22) and payments (20 of 25), and poor on the payday poster wording ("$14 per $100 borrowed", "total cost of borrowing is $42"), where it calls the per-$100 figures fees or advances and misses short terms like "14 days". It also labels totals ("total amount payable of $1,196.02") as payments or fees.

Even with its questions, 17 of 24 offers still had at least one wrong automatic fill. That is why the app makes you confirm the amount advanced, the payments and the dates before a result counts as confirmed, and why the finder and calculator never depend on the model being right. The model was not retrained on this set, so these numbers stay an honest outside check. The script's near-copy rule (same wording with digits blanked) found no exact copies, although the payday poster sentences are close in wording.

## Labelling every number

| Method | All offers | Without near copies |
|---|---|---|
| Keyword rules | 62.1% | 62.1% |
| Shipped model head | 54.0% | 54.0% |

At the shipped threshold (0.72) the model fills 60.2% of numbers on its own and is right on 70.1% of those. The rest become questions.

## By true role

| Role | Numbers | Model right | Rules right |
|---|---|---|---|
| advance | 25 | 16 | 20 |
| payment | 25 | 20 | 11 |
| count | 7 | 6 | 5 |
| fee | 4 | 0 | 3 |
| addon | 0 | 0 | 0 |
| term | 24 | 13 | 22 |
| rate | 22 | 22 | 22 |
| other | 54 | 10 | 17 |

## Whole offers (advance, payment, count or term, fee, add-on)

| Method | Right with no questions | Asked, no wrong fill | At least one wrong fill |
|---|---|---|---|
| Keyword rules | 3 | 0 | 21 |
| Model with questions | 2 | 5 | 17 |
| Model with questions, near copies removed | 2 | 5 | 17 |

## Finder coverage

Every tagged number was returned by the finder.

## Charges

| Offer | Number | Truth | Model | Rules |
|---|---|---|---|---|
| X02 | $0.95 | fee | fee | fee |
| X15 | 1.99% | fee | fee | fee |
| X16 | $20 | fee | fee | fee |
| X17 | $0.95 | fee | fee | fee |

## Every error

| Offer | Number | Truth | Predicted | Confidence | Asked the user? |
|---|---|---|---|---|---|
| X01 | 12 | term | other | 0.496 | yes |
| X01 | $1,196.02 | other | advance | 0.784 | no |
| X02 | $0.95 | fee | payment | 0.434 | yes |
| X02 | 61 | term | other | 0.717 | yes |
| X02 | $183.69 | other | fee | 0.693 | yes |
| X02 | $484.64 | other | payment | 0.989 | no |
| X02 | 2 | term | other | 0.596 | yes |
| X03 | $1,075 | other | fee | 0.868 | no |
| X04 | $640 | other | payment | 0.472 | yes |
| X05 | 98 | term | other | 0.83 | no |
| X05 | $314.93 | other | payment | 0.885 | no |
| X05 | $14.93 | other | fee | 0.594 | yes |
| X06 | $14 | other | advance | 0.903 | no |
| X06 | $100 | other | fee | 0.98 | no |
| X06 | $570 | payment | advance | 0.834 | no |
| X07 | $100 | other | fee | 0.662 | yes |
| X07 | $15.00 | other | fee | 0.688 | yes |
| X07 | $100 | other | fee | 0.859 | no |
| X07 | $500 | advance | other | 0.634 | yes |
| X07 | $75 | other | fee | 0.511 | yes |
| X08 | $17 | other | advance | 0.682 | yes |
| X08 | $300 | advance | other | 0.655 | yes |
| X08 | 12 | term | other | 0.557 | yes |
| X09 | $1,000 | advance | payment | 0.719 | yes |
| X09 | 1 | other | count | 0.375 | yes |
| X09 | $1,268.77 | other | fee | 0.43 | yes |
| X10 | $14 | other | advance | 0.544 | yes |
| X10 | $100 | other | fee | 0.968 | no |
| X10 | $500 | advance | fee | 0.469 | yes |
| X10 | 14 | term | other | 0.735 | no |
| X10 | $70 | other | payment | 0.569 | yes |
| X11 | $14 | other | advance | 0.725 | no |
| X11 | $100 | other | fee | 0.931 | no |
| X11 | $300 | advance | fee | 0.566 | yes |
| X11 | 12 | term | other | 0.848 | no |
| X11 | $42 | other | payment | 0.656 | yes |
| X11 | $342 | payment | advance | 0.361 | yes |
| X12 | $14 | other | fee | 0.453 | yes |
| X12 | $100 | other | fee | 0.956 | no |
| X12 | $300 | advance | fee | 0.519 | yes |
| X12 | $42 | other | fee | 0.47 | yes |
| X12 | $342 | payment | fee | 0.524 | yes |
| X13 | $14 | other | advance | 0.977 | no |
| X13 | $100 | other | fee | 0.529 | yes |
| X13 | $300 | advance | fee | 0.571 | yes |
| X13 | 14 | term | other | 0.82 | no |
| X13 | $342 | payment | advance | 0.362 | yes |
| X14 | $12.50 | other | payment | 0.722 | no |
| X14 | $5 | other | payment | 0.371 | yes |
| X14 | $100 | other | fee | 0.407 | yes |
| X14 | $250 | other | advance | 0.387 | yes |
| X15 | 1.99% | fee | rate | 0.98 | no |
| X15 | $739.72 | other | fee | 0.988 | no |
| X15 | $5,739.72 | other | payment | 0.897 | no |
| X16 | $1,020.00 | other | payment | 0.569 | yes |
| X16 | $20 | fee | advance | 0.392 | yes |
| X16 | $231.94 | other | fee | 0.97 | no |
| X16 | $104.33 | payment | fee | 0.995 | no |
| X17 | 16 | term | other | 0.893 | no |
| X17 | one | other | count | 0.855 | no |
| X17 | $14.71 | other | advance | 0.71 | yes |
| X17 | $0.95 | fee | other | 0.467 | yes |
| X17 | $315.66 | other | payment | 0.866 | no |
| X19 | $500.00 | advance | payment | 0.849 | no |
| X19 | $70.00 | other | payment | 0.483 | yes |
| X20 | $14 | other | advance | 0.645 | yes |
| X20 | $100 | other | fee | 0.535 | yes |
| X20 | $500 | advance | fee | 0.509 | yes |
| X20 | 14 | term | other | 0.936 | no |
| X20 | $70 | other | fee | 0.45 | yes |
| X21 | 14 | term | other | 0.555 | yes |
| X22 | 36 | count | term | 0.61 | yes |
| X24 | $1,169.76 | other | fee | 0.732 | no |
| X24 | $169.76 | other | fee | 0.599 | yes |
