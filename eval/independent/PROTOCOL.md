# Outside-text pilot: protocol

Written December 5, 2026, before the model was run on any of these offers.

## What this set is

24 loan cost examples copied word for word from 16 public web pages run by 15 publishers: Canadian lenders, a referral site, a loan-comparison site and the Government of Ontario. None of the text was written by me. Each offer in `offers.jsonl` keeps the page URL, the date it was read (December 5, 2026) and a SHA-256 of the excerpt.

Pages were read with a plain HTTP request. Nothing behind a login, nothing paid, no personal data. Pages that refused the request or had no worked example were skipped (Pay2Day, Cash Money, the FCAC payday page, goPeer, easyfinancial, Fairstone, Mogo).

## What it is not

- Not 150 offers. It is 24.
- Not independent labelling. I wrote the labels in `ground-truth.jsonl` myself, from the rules below.
- Not real signed loan agreements. These are advertised representative examples and regulator samples. Real offers are messier.
- Several are near copies of each other (the Ontario $14 per $100 poster wording shows up on four sites). I kept them because they are what a borrower actually sees, and I report results with and without the duplicates.

## Frozen model

The model was not retrained or tuned for this set. Files as committed at `2b86ade`:

| File | SHA-256 |
|---|---|
| models/heads.json | 77212bfb7807f29caf6d3b78b74b15728804ca059d543413e21dec529854bacc |
| models/Xenova/all-MiniLM-L6-v2/onnx/model_quantized.onnx | afdb6f1a0e45b715d0bb9b11772f032c399babd23bfc31fed1c170afc848bdb1 |
| models/Xenova/all-MiniLM-L6-v2/tokenizer.json | da0e79933b9ed51798a3ae27893d3c5fa4a201126cef75586296df9b4d2c62a0 |
| src/reader/model.js | f30f87cb28d1d389ed1a1249ae53bef98c285bd0d65467a4b803330187970980 |
| src/reader/find.js | bfa0d48e327a98d68585a2007d128a2a2673fae70b7d1cb861c97c36f9dffda2 |

`eval/run_independent.mjs` checks these hashes and refuses to run if any file changed.

## Labelling rules

Every number the finder returns gets one role. Numbers with no tag are "other".

- advance: the amount lent or borrowed.
- payment: the regular instalment. For a one-payment payday loan, the single amount repaid.
- count: the number of payments.
- term: the length of the loan in days, weeks or months.
- rate: any percentage rate (APR, interest rate, monthly rate).
- fee: a named charge for the loan, in dollars or as a percentage.
- addon: an optional product priced in the text (none in this set have a price).
- other: totals, cost of borrowing, per-$100 figures, legal caps, dates, licence numbers.

Totals of an instalment loan are "other" because the app works the total out from the payment and the count. A number that is a term and also appears in another sentence as a different term (X06: "2 weeks (14 days)") is tagged term both times.

## What is measured

The same measures as `eval/RESULTS.md`: labels right on every found number, the share the model fills on its own and how often those are right, whole-offer outcome (right, asked, wrong fill) on the loan terms, and finder coverage (tagged numbers the finder did not return).
