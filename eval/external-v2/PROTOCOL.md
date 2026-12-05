# Fresh holdout: protocol

Written December 5, 2026, after the hybrid reader was frozen and before it was run on any of these offers.

## Order of work

1. The hybrid reader was finished and tested on the 24-offer pilot in `eval/independent/`. Its structured rules were written while looking at that pilot's errors, so the pilot is now the development set.
2. The reader was frozen. `frozen.json` (created 2026-12-05T18:43:05.359Z, committed in 718557d) holds the SHA-256 of the model, the tokenizer, the finder, the keyword rules, the model code, the hybrid, the extractor, the calculator and the scoring script. `node eval/run_hybrid.mjs holdout` refuses to run if any of those files changed.
3. Only after the freeze were new pages fetched and these 32 offers copied out of them.
4. The labels in `ground-truth.jsonl` were written and committed before the frozen reader was run on these offers.

## What this set is

32 loan cost examples copied word for word from 15 public pages run by 12 publishers: 8 lenders (GoDay, Captain Cash, Credit2Go, EasyCap, Dolli, Unity Loans, Tide Water Financial, Cash Stop Loans) and 4 government bodies (Nova Scotia, Manitoba, Alberta, Consumer Protection BC). None of these publishers is in the development set. Pages were read on December 5, 2026 with a plain HTTP request: nothing behind a login, nothing paid, no personal data. Whitespace was collapsed; the words and numbers are unchanged. `build_set.py` checks that each excerpt is a verbatim piece of the fetched page and records its SHA-256 in `offers.jsonl`. Excerpts are short quotations kept for research and attribution, with the page URL on each one.

Pages that could not be read with a plain request were skipped (canada.ca timed out from this machine; PAY2DAY, Cash Money, LendCare and easyfinancial refused or returned no content).

## What it is not

- Not independent labelling. I wrote the labels myself, from the rules below.
- Not signed loan agreements. These are advertised representative examples and regulator explanations.
- Mostly payday wording: 22 of the 32 offers are payday or short-term disclosures, because those pages publish worked examples most often. Several are near copies of each other (the same disclosure template across provinces, or the same example on sister sites). The results are reported for all offers, for one offer per template group, and by publisher.
- Small. The numbers below are a second outside check, not a measure of real-world accuracy.

## Labelling rules

The same rules as `eval/independent/PROTOCOL.md`, with three written down here before the run because these pages use them:

- advance: the amount lent or borrowed in the example, including the hypothetical "$100" in "if your payday loan was $100". Legal maximums ("a loan of $1,500 or less") are other.
- payment: the regular instalment. For a payday loan with one stated repayment, the amount repaid. Totals of an instalment loan are other.
- count: the number of payments, in digits or words.
- term: the length of the loan in days, weeks or months, in digits or words. Both ends of a range ("90–150 days") are term. A legal maximum term ("cannot exceed 62 days") is other.
- rate: an APR or interest rate stated for the loan in the example. A legal cap written as a percentage ("14% of the principal", "up to 30% interest ... if you default") is other.
- fee: a named charge for the loan itself. Charges that only apply if something goes wrong (NSF, default, deferral) are other, because they are not part of the loan's cost unless they happen. A payday "fee" that is the whole cost of borrowing and is already inside the stated repayment ("the fee is $42, so you repay $342") is other, like "total cost of borrowing".
- other: totals, cost of borrowing, per-$100 figures, legal caps, contingent charges, licence numbers, hours of notice.

Numbers without a tag are other.

## What is measured

For the keyword rules, the original model and the hybrid: labels right on every number the finder returns, the share filled without asking, how often filled labels are right, offers with at least one wrong fill on a loan term, questions per offer, and wrong 35% verdicts (the reader's own filled numbers run through the calculator, funded December 5, 2026, compared with the verdict on my labels). Also a matched-abstention comparison where the rules and the model fill only as many numbers as the hybrid does, chosen by their own confidence.
