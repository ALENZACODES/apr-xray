# Fresh test set, round 3: protocol

Written December 5, 2026, after the revised reader was frozen and before any page for this set was fetched.

## Why a new set

The 32-offer holdout in `eval/external-v2/` was a clean test of the reader frozen in commit 718557d. Its results are kept as published there. I then used its errors to add semantic types, document checks and the agreement rule for structured readings, so that set is now development data (`eval/external-v2-dev/`). A new claim about how the revised reader generalizes needs offers it has never seen.

## Order of work

1. The revised reader was finished and tested on the two development sets (the 24-offer pilot and the 32-offer holdout).
2. The reader was frozen. `frozen.json` holds the SHA-256 of the model, the tokenizer, the finder, the keyword rules, the model code, the hybrid, the extractor, the calculator, the charge rules, the legal path, the engine and the scoring script. `node eval/run_hybrid.mjs test3` refuses to run if any of those files changed. The freeze is committed before any page is fetched.
3. Pages are fetched only after that commit, from publishers that are in neither development set (27 publishers are excluded, listed in `build_set.py`).
4. Offers are copied word for word. Labels are written by hand, by the rules below, and committed before the frozen reader is run on them.
5. The reader is not changed after the run. Whatever the numbers are, they are published.

## Labelling rules

The same rules as `eval/external-v2/PROTOCOL.md`:

- advance: the amount lent or borrowed in the example. Legal maximums and "up to" marketing amounts are other.
- payment: the regular instalment. For a loan repaid in one amount, the amount repaid. Totals of an instalment loan are other.
- count: the number of payments, in digits or words.
- term: the length of the loan in days, weeks, months or years, in digits or words. Both ends of a range are term. A legal maximum term is other.
- rate: an APR or interest rate stated for the loan in the example. A range of rates offered in general ("APRs from 8.99% to 35.99%") is other, because it is not this loan's rate. A legal cap is other.
- fee: a named charge for the loan itself, in dollars or as a percentage. Charges that only apply if something goes wrong (NSF, late, default, deferral) are other. A fee that the example's own figures show is the whole cost already inside the stated repayment is other.
- addon: an optional or separate product priced with the loan (insurance, protection plan, membership).
- other: totals, cost of borrowing, per-$100 figures, legal caps, contingent charges, ranges offered in general, dates, licence numbers.

Numbers without a tag are other.

## The set as built (written before the frozen reader was run on it)

Pages were fetched on December 5, 2026, after the freeze commit. 34 excerpts from 19 publishers: Avant, Best Egg, Citi, Discover, Happy Money, Harmoney, LendingClub, MONEYME, Moneysmart (ASIC), OneMain Financial, OppLoans, Plenti, Prosper, Upgrade, Upstart, Wells Fargo, Wisr, LendingMate and SkyCap Financial. Most are US and Australian instalment-loan examples, with two Canadian lenders and one Australian regulator page. That is a different market mix from the two development sets, which were mostly Canadian payday pages, so this is also a test of how the reader handles wording it was not built around.

Pages that refused the fetch or returned no readable text were skipped, not replaced by hand-picked text: CFPB, Fairstone, FCNB, Marcus, Mogo, Oportun, Rise, SoFi, PNC, Universal Credit, Cashco, Nyble, Symple, Money Mart. Pages that loaded but had no worked example with dollar figures were skipped too (Achieve, CashNetUSA, ForaCredit, LightStream, NetCredit, Possible, the Saskatchewan FCAA page). Eight excerpts carry no tagged numbers on purpose (a default rate increase, an income threshold, general rate and amount ranges, legal fee caps, state minimum loan sizes), so a reader that fills those numbers is scored wrong.

How the rules were applied where the wording was new:

- The amount a borrower "will receive", has "deposited", the "amount financed" or the "Advance Proceeds" is other. The advance is the loan amount.
- A comparison rate (Australia) is a rate stated for the example loan, so it is rate.
- A stated total of all repayments, interest totals and "total cost" figures are other.
- A $0 establishment fee is still a named fee, so it is fee.
- Where one sentence gives two separate example loans (Best Egg), each loan is its own excerpt, cut at the semicolon or comma between them.
