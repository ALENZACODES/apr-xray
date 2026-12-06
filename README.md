# APR X-Ray

Read the offer. Trace the fees. Check the cost.

**A private borrowing-cost auditor for Canadian loan offers.** Paste an instalment or payday loan offer. APR X-Ray reads it in your browser and shows two figures kept apart: an estimate of the Criminal Code APR, and the all-in dollar cost of borrowing. Every figure traces back to your own text in a printable report.

- Live app: https://alenza.dev/apr-xray/
- Judge's guide (current build, evidence table and limits): https://alenza.dev/apr-xray/judges.html
- Built by John Khan, Toronto, Ontario. MIT licence.

![Offer A result](shots/2-result-offer-a.png)

## Why

Since January 1, 2025 the Criminal Code sets the criminal rate at an APR above 35% on the credit advanced ([s.347](https://laws-lois.justice.gc.ca/eng/acts/c-46/section-347.html), in force date in the [SOR/2024-114 analysis](https://gazette.gc.ca/rp-pr/p2/2024/2024-06-19/html/sor-dors114-eng.html)). Exempt payday loans have a separate limit: total cost of borrowing no more than 14% of the amount advanced, which is $14 per $100 ([SOR/2024-114, s.3](https://gazette.gc.ca/rp-pr/p2/2024/2024-06-19/html/sor-dors114-eng.html)). The same government analysis estimates over 600,000 payday borrowers in Canada in 2021.

The trouble is that an offer may not state the APR the law uses. Fees come off the advance, add-ons ride on every payment, and the payment schedule decides how time is counted. The statutory APR and the dollars you pay are different questions, and a payment calculator usually answers only one of them.

## What it does

1. **Find.** Code lists amounts, percentages and counts it recognizes in the pasted text, with their character positions. Some formats and written-number wordings are missed.
2. **Label (explicit wording first, suggestions second).** Structured rules read explicit loan wording ("36 monthly payments of $135", "total cost of borrowing is $70", "$14 per $100 borrowed", "12-month term", "processing fee: 1.99%", "you will receive $1,900") and fill those numbers on their own. A number the wording does not settle stays unresolved whenever any reader calls it a loan term that changes the money. For those, a small sentence-embedding model running in the tab and the keyword rules each suggest a label (amount advanced, payment, number of payments, up-front fee, add-on, stated rate, term, or none of these). The suggestions are shown beside the source text, and a suggestion enters the calculation only when you click it (`conservativeDecide` in `src/reader/hybrid.js`). Each reading carries a semantic type (stated total repayment, cash received, product range, cost per $100, legal limit, charge that only applies if something goes wrong, and so on), and whole-offer checks run last. A fee is treated as already inside the repayment only when the offer says so in that fee's own clause; matching arithmetic alone adds a note but never removes a charge, and "paid separately", "on top" or "deducted" always keep it a charge. Negation is read first, so "does not include a $200 administration fee" keeps the fee as a charge, and when two fees share a sentence each one is judged by its own words. If the offer says both that a fee is included and that it is not, the app asks and will not confirm until you decide. When a figure equals the instalment times the number of payments, it is a total, not a payment. "Cannot exceed", "maximum" and "up to" mark a limit, and "from 24 to 84 months" marks a product range, not this loan.
3. **Sort charges (AI, then code).** The same model sorts each fee or add-on into the s.347 categories. A fixed table then decides where each category goes.
4. **Calculate (code).** The effective annual rate i solves the equation of value on dated cash flows, and APR = 12 × ((1 + i)^(1/12) − 1). The estimate is repeated over a grid: three time conventions (equal periods, days ÷ 365, actual/actual), every funding date in the next 365 days, and up to four unclassified add-ons in and out (up-front and per payment). With more than four, the result is insufficient information. The result stays provisional until you confirm the amount advanced, the payments and the dates, and only after any open number questions or conflicts have been answered. The verdict comes from that range.
5. **Which test applies (code).** A draft decision table picks the 35% APR test, the payday cost test, "out of scope" (commercial, pawn, mortgage, card, line of credit, tax refund discounting under s.347(8)), or "insufficient information" with the missing facts named.
6. **Check the money semantics (code).** A fee stated as a percentage is never turned into dollars on its own (1.99% is not $1.99): the app asks what it is charged on before it can be confirmed. Totals the offer states (total repayment, total cost of borrowing, cash you receive) are kept as cross-checks, and the app flags it when the figures do not add up to them. Cash received is checked against the amount borrowed minus the charges taken off it, so a missed deduction shows up as a conflict. Loan shapes the fixed-payment model does not cover (balloon, interest-only, variable rate, revolving, deferred payments) make the app abstain until you say the loan is a plain one.
7. **Guided review.** Four plain questions come first: how much you borrow, how often you pay, what extra charges there are, and whether an add-on is required. You tick the loan amount, the payment schedule and each charge as checked against the offer. Each unresolved number says why it is unresolved and what each reader suggested, with one-click answers. A tick records your review; it cannot catch a charge the reader missed, so the review also reminds you to look for fees paid separately, at signing or taken off the top.
8. **Fix what was missed.** If the reader missed a fee or add-on, you can add it, or remove one it got wrong. Either change sends the result back to provisional until you confirm again. Each charge also says how it is paid: taken off the advance, paid separately, included in the payments, added to the principal, only if something goes wrong, or not yet known. An unknown settlement or anything not yet ticked keeps the result provisional, and editing the offer text marks an old result as stale. A stated total that does not match the figures blocks an ordinary confirmation. You can keep your own figures anyway, but the result and the report then say "User-selected figures; stated total still conflicts" instead of confirmed.
9. **Compare and report.** Two offers side by side on cash in hand, total repaid, all-in cost and APR. A printable audit report ties each value, charge category and assumption to its source, and states the funding assumptions, how each charge was treated and whether the figures were confirmed. Its length depends on the offer and the print settings. The offer text is left out of the report unless you choose to include it, and when you do, names and account numbers the masker recognizes are hidden by default. The masker is pattern-based and can miss a name.

The two samples in the app are fictional, and the sample buttons always set the funding date to December 15, 2026. Offer A, "Borrow $3,000 today. 78 biweekly payments of $72. Loan Protection Plan, $4 per payment", gives 47.58% with the plan left out and 52.42% with it in (days ÷ 365, funded December 15, 2026), above 35% across the whole grid (47.44% to 52.51%). Offer B ("Borrow $3,000. 36 monthly payments of $135. $99 set-up fee deducted.") delivers $2,901 after its $99 fee and costs $1,959 to borrow, $657 less than A without the plan. Its estimate is 37.26% (37.15% to 37.39% across the grid). If the $99 fee were ignored the estimate would be 34.56%, which would wrongly put it under the line. `tests/r7.test.js` runs both samples through the reader and the engine and checks these figures. Every sample APR quoted in this README, the app, the demo and the Devpost page uses days ÷ 365, funded December 15, 2026. A pasted offer uses today's date unless you enter the funding date. The evaluation harness uses a fixed date of December 5, 2026 for its verdicts, as it always has.

## The AI part, and its limits

- **Model:** [Xenova/all-MiniLM-L6-v2](https://huggingface.co/Xenova/all-MiniLM-L6-v2) (Apache-2.0), quantized ONNX, about 23 MB, run with ONNX Runtime Web (WebAssembly). The WordPiece tokenizer and mean pooling are written in `src/reader/tokenizer.js` and tested against the reference tokenizer's ids. All files are served from this site and a content security policy limits connections to the site itself, so no key, account or server is needed. Pasted loan text is processed in the page and is not sent to a server or an outside AI service.
- **Same vectors everywhere:** training, evaluation and the browser all use the same WebAssembly runtime, one text at a time. The browser test checks that the page's vector for a fixed text matches the training vector (cosine 1.0000000).
- **Heads:** two softmax classifiers on top of the embeddings, trained by `tools/train_head.mjs`. The role head sees three embeddings per number (words before, words after, wider window) and the number type. A second candidate also took the rule scores as inputs; the validation split picked the embeddings-only head. Temperature and the confidence threshold are set on a validation split built from templates the head never trained on.
- **The model never writes a number.** It only labels a span the finder already found, and you can change any label.
- **Evaluation** on 36 offers (166 numbers) written in other formats from the training templates ([eval/RESULTS.md](eval/RESULTS.md)). The set was scored three times (the results file says why), so this is not a pristine first-look held-out test.

| | Keyword rules | Model head (shipped) |
|---|---|---|
| Labels right, every number | 63.3% | 78.9% |
| Offers with at least one wrong fill | 34 of 36 | 11 of 36 (30.6%; 16 more ask a question instead) |
| Charge category right (24 charges) | 95.8% | 100% |

The 78.9% and 63.3% figures are as documented in that results file, not independently reproduced here. After abstention, 11 of 36 offers (30.6%) still had at least one wrong fill. The head fills 78% of numbers by itself and is right on 86.9% of those, below the 95% it reached on validation, so the threshold is not as safe on new wording as I would like. Honest limits: the test offers were written by the same author as the training templates, so this is a first check. English only.

### Round 9: what "included" refers to, conflicts that stay, and model recovery (December 6, 2026)

- **Inclusion needs a link to the payments.** A fee counts as already inside the payments only when the offer ties that fee to the payments, the instalments or the repayment total ("Payments include the $200 fee", "The $200 fee is included in the payments"). "A $200 administration fee, including tax, is paid at signing" is now a separate fee paid on top: 12 × $100 + $200 − $1,000 = $400 borrowing cost. "The fee includes document preparation" describes the fee and leaves how it is paid as a question.
- **Fee conflicts survive your choice.** If one statement includes a fee and another excludes it, both statements are kept with their quotes. Choosing how the fee is paid does not clear the conflict: the result, the comparison and the report say "User-selected fee treatment; the offer's fee wording still conflicts". A later "the fee" or "this fee" is linked only when the offer has a single fee, named or not. It is not attached when more than one fee could fit.
- **Comparison basis.** The $657 line now says it leaves add-ons out, and the with-add-ons costs ($2,928 and $1,959) are shown on their own line.
- **Model wording.** The review no longer shows a model confidence percentage in the main flow. It says "Model suggestion: ... Check the source before choosing." The score sits in a technical detail with a note that it is not a measure of correctness.
- **Model recovery.** A model that loads after a failed attempt is now cached for offline use. A new browser check (`tests/e2e/fallback.mjs`) starts with an empty profile, blocks the model files, confirms "Model unavailable; rules-only reader active", reads and calculates an offer, repeats it offline after a reload, then unblocks the files, uses "Retry model download" and confirms the model is cached and used offline.
- **Evaluation reference.** The next frozen test scores each offer against independent expected financial inputs (amount, payment, count, frequency, each charge's amount, settlement and timing) built through the calculation engine, not through the parser under test. An empty result, a weekly schedule in place of a monthly one, one charge matched to two expected fees, or a percentage fee that has lost its basis does not pass. Each excerpt needs a disposition (`calculate`, `clarify`, or `abstain`). The model-available path and the fallback are both scored, and a safe clarification is reported separately from a correct calculation. Excerpts and labels are hashed in the freeze manifest, which also hashes the scorer. The fresh excerpts have not been collected yet, so there are no new accuracy figures.

### Fee exclusion, a recurring fee, and "the fee"

- **"Not part of the payments" is exclusion.** So are "not built into the payments" and "not already inside the payments". Exclusion does not by itself say whether the fee is paid on top or taken off the advance, so the app asks. On "Borrow $1,000. Make 12 monthly payments of $100. A $200 administration fee is not part of the payments.", choosing paid on top gives a $400 borrowing cost. It is not treated as already included.
- **A monthly fee follows monthly payments.** "A monthly administration fee of $5 is paid separately" and "A $5 administration fee per month is paid separately", each beside 12 monthly payments of $100, add $5 to every payment: borrowing cost $260. The same monthly fee beside biweekly payments is a question. It is not counted once, and it is not multiplied by the biweekly count.
- **One fee, then "the fee".** "A $200 administration fee is included in the payments. The fee must be paid separately at signing." keeps both statements. Choosing paid on top gives a $400 borrowing cost and leaves the fee-conflict status on the result. The same "the fee" is not attached when the offer names more than one fee.

### Round 8: fee wording, scoped conclusions and offline readiness (December 5, 2026)

- **Negation and clause scope.** Review found that "Total of payments: $1,200, which does not include a $200 administration fee" was read as the fee being inside the $1,200. Inclusion wording is now read per charge (each fee gets the words between it and the neighbouring dollar figures, cut at clause breaks such as "; " or ", and"), and negated forms ("does not include", "not included", "excluding", "exclusive of") are resolved before positive ones. That fee now stays a separate charge and the app asks how it is paid; marked as paid on top, the borrowing cost is $400. Choosing "already in the payments" against "does not include" wording is blocked. Contradictory statements about one fee keep a fee-conflict status after an interpretation is chosen; they do not become an ordinary confirmation. "Including tax" describes the fee and is not read as already inside the payments. `tests/r8.test.js` and `tests/r9.test.js` cover these cases through the calculation, the confirmation step and the printed report.
- **Provenance.** A fee the offer places inside its repayment is now labelled an included charge, not a stated total cost of borrowing, and the report lists it under "Already inside the repayment (not added again)".
- **Scoped conclusion.** When your figures do not match a stated total, the 35% conclusion reads "For your selected figures only: ... The offer's stated total still conflicts." in the result and the report. The report's status line now says "Confirmed by you", like the app.
- **Offline readiness.** The calculator and rules reader are cached first, straight away ("Calculator ready offline"). The model and its runtime are cached separately after the model loads ("Model ready offline"). Model loading has a time limit and bounded retries; if it fails, the badge says "Model unavailable; rules-only reader active" and a retry button appears. The model-ready re-read keeps a sample's December 15, 2026 funding date.
- **Fallback.** With the model unavailable, a dollar figure no explicit wording settles is now asked about instead of kept out silently.
- **Harness.** The evaluation now includes the app's real fallback (the conservative default with no model), keeps the structured comparator's semantic metadata when rebuilding verdicts, reports how often the default's suggestions are right, and has `freeze4` and `test4` modes that refuse to run until fresh excerpts and labels are committed ([protocol](eval/external-v4/PROTOCOL.md)). The fresh test has not been run, so there are no round 4 scores.

On the round 3 set rerun as development data, the fallback now matches the default with the model on accepted labels (92.6%, 4 of 34 offers with a wrong money-changing label), against 82.8% and 14 of 34 for the old hybrid with the model off. The fallback change was made while looking at this set, so this is development data too. The same rerun shows the model's current job is weak: of 35 suggestions left for the user, 13 match my label and 22 suggest a wrong money-changing role. That is why a suggestion needs your click before it counts.

### Round 7: a conservative default (December 5, 2026)

Round 3 (below) showed structured rules alone doing better than the full hybrid, so the app now runs a more conservative policy by default:

1. Explicit loan wording fills a number on its own. Agreement between other readers cannot override it.
2. Whole-offer checks look at settlement, cash received and stated totals. A fee only counts as already inside the repayment when the offer says so.
3. Anything the wording does not settle stays unresolved when any reader calls it a money-changing term.
4. The model and keyword suggestions are shown beside the source text, and a suggestion enters the calculation only when you click it.

The model still takes part in the reading workflow, as a suggester. Round 3 does not show that it improves automatic labels over the strongest rules baseline, and I do not claim that it does.

The same round fixed the reader errors behind the round 3 failure categories: percentage fees on either side of the fee wording, "you will receive" kept as cash received, product ranges kept out, plural "total repayments", both spellings of "instalments", and "payday" no longer implying a single repayment. It also fixed a fee bug found in review: "an application fee of $200 is paid separately" next to a $1,200 total had been treated as part of the $1,200, which cut the borrowing cost from $400 to $200. The requirements came from the round 3 error analysis, and the tests in `tests/r7.test.js` use separately written examples, not the round 3 excerpts.

Rerunning the round 3 set through the app's real path gives the table below. **This is development data, not a test.** The default was chosen after seeing round 3 and the fixes target its failure categories, so these numbers cannot validate it. The frozen round 3 results stay as published. ([development rerun](eval/external-v3-dev/RESULTS.md))

| Round 3 set as development data, 183 numbers | Structured rules alone | Round 7 default (app) | Hybrid policy, current code | Old hybrid with the model off (not the app's fallback) |
|---|---|---|---|---|
| Label accuracy, all numbers | 81.4% | 82.0% | 82.5% | 84.7% |
| Labels accepted automatically | 78.1% | 80.9% | 77.0% | 85.8% |
| Accepted labels that are right | 93.0% | 92.6% | 88.7% | 82.8% |
| Incorrect accepted labels | 10 | 11 | 16 | 27 |
| Offers with at least one wrong automatic money-changing label | 3 of 34 | 4 of 34 | 8 of 34 | 14 of 34 |
| Offers with any incorrect accepted label (all roles) | 5 of 34 | 6 of 34 | 10 of 34 | 16 of 34 |
| Questions across the set | 40 | 35 | 42 | 26 |

On this data the default makes about as few automatic mistakes as structured rules alone and half as many money-changing ones as the hybrid policy. A fresh frozen set is still needed before I can say that holds on new wording.

### Round 3: a fresh test set for the revised reader (December 5, 2026)

Round 2 (below) found specific errors, so I added semantic types and whole-offer checks to fix them. That made the 32-offer set development data. I froze the revised reader again with file hashes (commit 810aebe), and only then fetched pages from 19 publishers that are in neither earlier set: US and Australian lenders, two Canadian lenders and Australia's regulator. The 34 excerpts are copied word for word, and my labels were committed (commit 36f6092) before the frozen reader was run on them ([protocol](eval/external-v3/PROTOCOL.md), [results with every error](eval/external-v3/RESULTS.md), [hashes](eval/external-v3/frozen.json)).

| Round 3 fresh set, 34 offers, 183 numbers | Structured rules alone | Full hybrid | Hybrid with the model off | Keyword rules | Original model |
|---|---|---|---|---|---|
| Label accuracy, all numbers (includes numbers left for the user) | 77.0% | 73.8% | 76.5% | 63.9% | 55.2% |
| Labels accepted automatically | 72.1% | 75.4% | 87.4% | 100.0% | 68.9% |
| Accepted labels that are right | 88.6% | 81.9% | 75.0% | 63.9% | 65.1% |
| Offers with at least one wrong automatic money-changing label (6 roles) | 10 of 34 | 14 of 34 | 19 of 34 | 26 of 34 | 22 of 34 |
| Questions per offer | 1.50 | 1.32 | 0.68 | 0.00 | 1.68 |

Label accuracy is number-level label accuracy, not the share of offers read completely right. The money-changing measure only counts the six roles that change the money (amount advanced, payment, payment count, fee, add-on, term). Counting every role, rates and "not a loan term" included, 16 of 34 offers have at least one incorrect accepted label for the full hybrid.

Structured rules alone did best: 117 right of 132 accepted labels, against 113 of 138 for the full hybrid, so ten fewer incorrect automatic labels for six more questions across the set. At matched coverage (each reader fills only its 138 most confident numbers) the keyword rules are right on 65.2% of what they fill, the model on 62.3%, and the full hybrid and the model-off hybrid both on 81.9%, with 14 and 16 offers carrying a wrong money-changing label. That small difference does not show an accuracy advantage over structured rules alone.

This is lower than round 2 and far below the development scores (98.6% and 99.5% right when filled), and I am publishing it as run. Most of this set is US and Australian instalment wording, which the reader was not built around. The main misses: percentage origination fees read as rates (6 numbers), the amount a borrower "will receive" read as the advance (6), general ranges filled as rates or terms (5), and totals read as payments (2). The targets I set (95% right when filled, under 20% of offers with a wrong fill) were missed. On my labels 15 offers give a 35% verdict; the hybrid's own fills reached a verdict on 4 of them, and all 4 matched. That is a small observation, not evidence of a low false-verdict rate. This is why the app is an assisted reader, not an autonomous auditor: you check the loan amount, the payment schedule and each charge against the offer before a result counts.

### Round 2: hybrid reader and a fresh holdout (December 5, 2026)

The pilot below showed the model alone was not good enough, so I built the hybrid reader, tuned its structured rules on the pilot's errors (the pilot is now the development set), froze it with file hashes, and only then collected a fresh holdout: 32 offers from 12 publishers that are not in the pilot (8 lenders, 4 government bodies), labelled and committed before the frozen hybrid was run ([protocol](eval/external-v2/PROTOCOL.md), [results with every error](eval/external-v2/RESULTS.md), [hashes](eval/external-v2/frozen.json)).

| Fresh holdout, 32 offers, 197 numbers | Keyword rules | Original model | Hybrid |
|---|---|---|---|
| Labels right, every number | 53.8% | 46.2% | 80.2% |
| Filled without asking | 98.0% | 58.4% | 88.3% |
| Right when filled | 54.9% | 56.5% | 86.2% |
| Offers with at least one wrong fill | 26 of 32 | 26 of 32 | 14 of 32 |
| Questions per offer | 0.13 | 2.56 | 0.72 |
| Wrong 35% verdicts, of verdicts given | 0 of 0 | 1 of 4 | 0 of 4 |

At matched abstention (rules and model fill only their 174 most confident numbers, the same count the hybrid fills) the rules are right on 59.8% of filled numbers with wrong fills in 26 offers, and the model 49.4% with 29. With one offer per wording template (17 groups), the hybrid gets 77.0% of numbers right against 60.9% for the rules and 55.2% for the model. On the development set the hybrid reaches 92.5% (98.6% right when filled, 2 of 24 offers with a wrong fill), but that set shaped its rules, so the holdout is the number to trust.

The hybrid is a clear step up and still misses the targets I set (95% right when filled, under 20% of offers with a wrong fill). Its holdout errors are specific: a payday "fee is $42" that is really the whole cost of borrowing, NSF and deferral fees that only apply if a payment fails, a "Total Repayment $1,115.04" table cell read as a payment, and legal caps ("14% of the principal") read as rates. They were left unfixed in the frozen reader so the holdout stayed honest. They were fixed afterwards (semantic types and whole-offer checks), which makes this set development data from then on. The results above are the frozen reader's (commit 718557d, results in efe1d8b) and stay as published. The revised reader's rerun on the same set is in `eval/external-v2-dev/` and is a development score, not a test; round 3 above is the test. The labels are mine and most of the holdout is payday wording.

### Outside-text pilot (December 5, 2026)

To test the model on wording I did not write, I copied 24 loan cost examples word for word from 16 public pages run by 15 lenders, comparison sites and the Government of Ontario, labelled them under a written rule set, committed the labels, and only then ran the frozen model (file hashes in [eval/independent/PROTOCOL.md](eval/independent/PROTOCOL.md)). Results, with every error: [eval/independent/RESULTS.md](eval/independent/RESULTS.md).

| | Keyword rules | Model head (shipped) |
|---|---|---|
| Labels right, every number (161 numbers) | 62.1% | 54.0% |
| Offers with at least one wrong fill | 21 of 24 | 17 of 24 (5 more ask a question instead) |
| Fees placed in the right Criminal Code category (4) | 4 of 4 | 4 of 4 |

On outside text the model did worse than the rules. It handles rates and payments well and struggles with payday poster wording ("$14 per $100 borrowed") and with stated totals. The labels are mine, the set is 24 offers rather than 150, and the examples are advertised representative examples, not signed agreements. This result is the reason the app makes you confirm the core figures and lets you correct any label or charge.

## Engine evidence

- `tests/golden_vectors.json` holds 31 golden vectors: level, balloon, irregular dated, leap-year, zero-interest, negative-rate, two-rate, exactly-35% and one-cent-over cases.
- `tools/apr_reference.py` is a separate Python standard-library solver (Newton iteration, plus an annuity bisection check on 13 vectors). It reproduces all 31.
- The JavaScript engine reproduces all 31 to within 0.0001 percentage points, alongside unit and seeded property tests.
- A result within a billionth of a percentage point of 35% reads "within numerical tolerance of 35%; indeterminate". The unrounded payment that prices exactly 35% (G27) reads that way, and the same payment cut to six decimals (G31) reads above. When more than one rate fits, only non-negative rates are reported and there is no single verdict.
- Before the engine existed I wrote 30 golden vectors; G31 (the exactly-35% payment cut to six decimals) was added later.
- `tests/report.test.js` and `tests/ui-logic.test.js` check that cash, repayment and cost always come from the same add-on scenario, that a typed-in charge is priced like a found one, that a charge with no amount blocks the result, and that the 35% payment line says whether it is the base instalment or the payment counted for the APR. `tests/hybrid.test.js` covers the structured wording, the disagreement rule, percentage fees, stated-total checks and loan-shape abstention. `tests/semantics.test.js` covers the semantic types and whole-offer checks on the wording that failed in round 2. `tests/r7.test.js` covers the separately paid fee, percentage fees, cash received, product ranges, totals, payment-count spelling, payday wording, the conservative default, the stated-total conflict and the sample funding date. `tests/r9.test.js` and `tests/r10.test.js` cover what a fee's inclusion wording refers to and contradictory fee statements. 184 tests in all, plus 60 checks in the recorded browser run against the live site (`tests/e2e/last-run.json`, service worker apr-xray-v25) and 8 checks of the model-unavailable path and its retry (`tests/e2e/last-fallback.json`).
- GitHub Actions runs both on every push (`.github/workflows/engine-evidence.yml`).

## Privacy, offline and access

- A service worker caches the calculator and rules reader first, then the model and its runtime, so after one visit the app works with the network off. The two parts report readiness separately. The browser test waits for both, reloads offline and reruns Offer A.
- The browser test logs every request in its session and fails if any leaves the site origin (`tests/e2e/last-run.json`). That shows it for the tested workflow, not for every possible use.
- On the tested page, axe-core reports no WCAG 2.1 A or AA violations. Every control has a label, a skip link comes first, and colours are navy #011F5B and red #990000 on white. The browser check finds no sideways scrolling at 390 px width. Automated checks do not establish full keyboard or screen-reader usability, and no outside user testing has been done yet.

## Run it

```
python3 -m http.server 8000        # then open http://localhost:8000/
node --test tests/*.test.js        # unit, property and golden tests
python3 tools/apr_reference.py     # independent reference
node tests/e2e/run.mjs http://localhost:8000/   # headless Chrome checks (needs google-chrome and npm i axe-core)
```

Retraining and evaluation need nothing beyond Node: `node tools/make_train.mjs && node tools/train_head.mjs && node eval/run_eval.mjs`. The outside-text pilot: `node eval/run_independent.mjs` (it refuses to run if the model files changed). The hybrid on the development set: `node eval/run_hybrid.mjs dev`; the round 2 holdout as frozen: `node eval/run_hybrid.mjs holdout` (it now refuses to run, because the reader changed after that freeze, which is the point); the same set as development data: `node eval/run_hybrid.mjs dev2`; the round 3 fresh set: `node eval/run_hybrid.mjs test3` (it refuses to run if any frozen reader file changed, and the round 7 changes mean it now refuses); the round 3 set as development data for the round 7 default: `node eval/run_hybrid.mjs dev3`.

## What it is not

An estimate and general information, not legal or financial advice. Under s.347(4) a court can rely on an actuary's certificate for the rate. The decision tables are drafts dated December 4, 2026 and have not been reviewed by a lawyer or an actuary. Agreements made before January 1, 2025 fall under transition rules the tool does not apply. Out of scope: commercial, pawn, mortgage, credit card, line of credit and tax refund discounting. The payday exemption also does not apply to an arrangement given for a guarantee, suretyship, overdraft protection or security on property, or made through a margin loan, pawn, line of credit or credit card (s.347.1(1)). For the $14 payday test, SOR/2024-114, s.3(2) leaves out a charge specifically authorized under the applicable provincial law if it is imposed for defaulting in a payment, or for providing a dishonoured cheque or other dishonoured instrument of $20 or less. The federal $20 condition applies only to dishonoured instruments, not to every provincially authorized default charge. The app asks whether such a charge is already in the figures you entered or is left out of them, and it does not automatically strip a charge from those figures. If those facts are unknown, the exemption is marked insufficient.

## Sources

- Criminal Code, section 347: https://laws-lois.justice.gc.ca/eng/acts/c-46/section-347.html
- Criminal Code, section 347.1: https://laws-lois.justice.gc.ca/eng/acts/c-46/section-347.1.html
- Criminal Interest Rate Regulations, SOR/2024-114, with the Regulatory Impact Analysis Statement: https://gazette.gc.ca/rp-pr/p2/2024/2024-06-19/html/sor-dors114-eng.html
- Model card: https://huggingface.co/Xenova/all-MiniLM-L6-v2

All pages read on December 4, 2026.
