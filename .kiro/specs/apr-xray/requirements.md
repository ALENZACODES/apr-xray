# Requirements: APR X-Ray

## Introduction

APR X-Ray is a private, browser-only auditor for Canadian consumer instalment and payday loan offers, in English. A person pastes the offer text. The app finds the numbers, labels them, asks about anything unclear, and reports two results kept apart: an estimate of the Criminal Code annual percentage rate (section 347), and the all-in cost of borrowing in dollars. Every result is an estimate and information, not advice.

The requirements cover five areas: apr-engine, charge-and-legal, offer-reader, auditor-ui and evidence.

Terms used below:

- **Cash received**: the advance less any up-front deduction.
- **Statutory APR estimate**: the effective annual rate i, converted to APR, from the dated cash flows that the charge table places in the APR.
- **All-in cost**: total repayments less cash received, including optional add-ons the borrower takes.
- **Scenario**: one combination of time convention, funding date and unclassified-charge state in the sensitivity grid.
- **Golden vectors**: the reference inputs and APR values in `tests/golden_vectors.json`.

## Requirement 1: apr-engine

**User story:** As a reviewer, I want the APR and the dollar cost computed by pure, reproducible functions from dated cash flows, so that every figure can be checked against the golden vectors and a second implementation.

Acceptance criteria:

1.1 WHEN the user confirms the offer fields, THE SYSTEM SHALL build a dated cash-flow list with the cash received at the funding date and one negative entry for each scheduled payment.

1.2 WHEN the engine computes a rate, THE SYSTEM SHALL solve the equation of value sum(a_k * (1 + i)^(-t_k)) = 0 for the effective annual rate i, where a_k is the cash flow amount and t_k is its time in years from the funding date.

1.3 WHEN an effective annual rate i is found, THE SYSTEM SHALL report the APR as 12 * ((1 + i)^(1/12) - 1), expressed in percentage points.

1.4 WHEN the equation of value has exactly one real rate above -100%, THE SYSTEM SHALL report that rate, including when the rate is negative.

1.5 IF the equation of value has several real rates, THEN THE SYSTEM SHALL report only the non-negative rates and SHALL NOT produce a single verdict.

1.6 IF the equation of value has no real rate in the scan range, THEN THE SYSTEM SHALL report no rate, name the cash flows as the cause, and SHALL NOT produce a verdict.

1.7 WHEN the engine searches for rates, THE SYSTEM SHALL scan a fixed grid of rates for sign changes and bisect each sign change until the APR is accurate to 1e-10 percentage points.

1.8 THE SYSTEM SHALL compute the APR under three time conventions: equal periods, days divided by 365, and actual/actual.

1.9 THE SYSTEM SHALL show the time convention beside every APR it displays, and SHALL use days divided by 365 as the headline convention.

1.10 WHEN the golden vectors are run, THE SYSTEM SHALL reproduce each golden APR to within 1e-4 percentage points, and the Python reference in `tools/apr_reference.py` SHALL reproduce the same values.

1.11 THE SYSTEM SHALL implement every engine function without DOM access so that Node can run the engine tests.

1.12 WHEN the statutory APR is compared with 35, THE SYSTEM SHALL use unrounded values and SHALL report "at the limit, not above it" IF the APR differs from 35 by no more than 1e-9 percentage points.

1.13 WHEN the statutory APR differs from 35 by more than 1e-9 percentage points, THE SYSTEM SHALL report "above 35%" or "below 35%" according to the sign of the difference.

1.14 WHEN an APR is within 0.01 percentage points of 35, THE SYSTEM SHALL display it to four decimal places; otherwise THE SYSTEM SHALL display it to two decimal places.

1.15 THE SYSTEM SHALL compute the all-in cost in dollars as total repayments minus cash received, where total repayments include each payment the borrower takes.

1.16 THE SYSTEM SHALL present the statutory APR estimate and the all-in cost as separate output values, and SHALL NOT combine them into one figure.

## Requirement 2: charge-and-legal

**User story:** As a borrower, I want each fee and add-on placed in the right part of the analysis, and I want the legal test for my product shown, so that I can see which rule applies and why.

Acceptance criteria:

2.1 WHEN a charge is recorded, THE SYSTEM SHALL assign the charge to exactly one row of the charge table.

2.2 WHEN a fee, commission, penalty or broker charge is classified, THE SYSTEM SHALL treat the charge as interest in the statutory APR estimate and SHALL include it in the all-in cost.

2.3 WHEN a charge is an up-front deduction, THE SYSTEM SHALL also reduce the cash received by the deduction amount.

2.4 WHEN insurance on the lender's risk is classified and its face amount is within the credit advanced, THE SYSTEM SHALL exclude the insurance from the statutory APR estimate and SHALL include it in the all-in cost if the borrower takes it.

2.5 WHEN an insurance product or add-on has not been classified, THE SYSTEM SHALL compute the statutory APR both with and without the charge and SHALL include the charge in the all-in cost if the borrower takes it.

2.6 WHEN an official fee or a qualifying overdraft charge is classified, THE SYSTEM SHALL exclude the charge from the statutory APR estimate and SHALL include it in the all-in cost.

2.7 WHEN a required deposit balance is classified, THE SYSTEM SHALL net the deposit from the credit advanced to obtain the cash received, and SHALL show the deposit as unusable cash rather than as a cost.

2.8 WHEN a loan meets every payday condition, THE SYSTEM SHALL test the cost of borrowing against 14% of the credit advanced, leaving out provincially authorized default charges and a dishonoured-instrument charge of up to $20.

2.9 IF any payday condition is unknown, THEN THE SYSTEM SHALL return "insufficient information" and SHALL name each unknown condition.

2.10 IF a payday condition has failed, or the credit is other consumer instalment credit, THEN THE SYSTEM SHALL apply the 35% APR test.

2.11 IF the product is commercial, pawn, mortgage, credit card, line of credit, or tax-refund discounting excluded by section 347(8), THEN THE SYSTEM SHALL return "out of scope" and SHALL NOT compute an estimate.

2.12 IF a loan was signed before January 1, 2025, THEN THE SYSTEM SHALL compare the effective rate with the former 60% limit: at or under the limit, the payments received under it fall outside the 35% test; above the limit, the 35% test applies. The 14% payday test SHALL NOT apply to these loans.

2.13 IF a loan signed before January 1, 2025 was renewed on or after January 1, 2025, THEN THE SYSTEM SHALL return "insufficient information" and SHALL state that renewals are not modelled.

2.14 WHEN a default charge is needed, THE SYSTEM SHALL take the amount from the dated province table. IF the province is not verified in that table, THEN THE SYSTEM SHALL return "insufficient information" and SHALL name the province. For Ontario, the table SHALL give 2.5% per month, simple, not compounded.

2.15 THE SYSTEM SHALL display the review status of the charge table and the legal decision table, stating the reviewers' roles and dates, or "not independently reviewed" where no review has happened.

2.16 THE SYSTEM SHALL phrase every legal result as an estimate and information, and SHALL NOT use the word "illegal" in any result.

## Requirement 3: offer-reader

**User story:** As a borrower, I want the app to find every number in my pasted offer, suggest what each one means, and ask me about anything it is unsure of, so that I do not have to type each field myself.

Acceptance criteria:

3.1 WHEN offer text is pasted, THE SYSTEM SHALL find every amount, percentage, count, duration and date, and SHALL record the start and end character offsets of each one.

3.2 THE SYSTEM SHALL show each found number as a highlighted span of the pasted text.

3.3 WHEN a found number is labelled, THE SYSTEM SHALL embed the words on each side of the number, pass the embedding to the softmax head, and produce a role and a temperature-scaled confidence.

3.4 IF the calibrated confidence is below the threshold, THEN THE SYSTEM SHALL ask the user a question about that number instead of filling the field.

3.5 WHEN the calibrated confidence is at or above the threshold, THE SYSTEM SHALL fill the field and SHALL mark the field "unconfirmed" until the user accepts it.

3.6 THE SYSTEM SHALL take every number in a field, result or report from a found span or from a value the user typed. The model SHALL NOT generate a number.

3.7 WHEN fee and add-on sentences are found, THE SYSTEM SHALL match each sentence to a clause pattern in the clause library and SHALL assign the charge to one row of the charge table.

3.8 THE SYSTEM SHALL provide a keyword rule baseline for every AI task, and the baseline SHALL run without the model.

3.9 IF the rule baseline scores at least as well as the model in per-role F1 on the validation split for number labelling, THEN THE SYSTEM SHALL label numbers with the rules and SHALL use the model only for charge sorting, scored against its own keyword baseline.

3.10 IF the model fails to load or fails to run, THEN THE SYSTEM SHALL keep the number finder, the rule baseline, the manual form and the engine working.

3.11 WHILE the model files are loading, THE SYSTEM SHALL allow the manual form and the engine to run.

3.12 IF a date could be read as more than one calendar date, THEN THE SYSTEM SHALL ask the user to choose and SHALL NOT choose a reading itself.

3.13 WHEN the user answers a question, THE SYSTEM SHALL use the answer in place of the model label and SHALL recalculate the results.

3.14 THE SYSTEM SHALL load the model files only from the site origin, with remote model loading disabled.

## Requirement 4: auditor-ui

**User story:** As a borrower or a credit counsellor, I want the plain-language result first, the two measures kept apart, and only the open questions listed, so that I can understand the cost and see where each figure came from.

Acceptance criteria:

4.1 WHEN the analysis completes, THE SYSTEM SHALL show the plain-language result first, stating in dollars the cash received and the total repaid.

4.2 THE SYSTEM SHALL show the statutory APR estimate and the all-in cost in separate panels, each labelled with what it measures.

4.3 WHEN the analysis completes, THE SYSTEM SHALL list only the unresolved items, each as a question.

4.4 THE SYSTEM SHALL state the verdict using only the verdict set defined in the design document, and SHALL name any missing item or assumption the verdict depends on.

4.5 WHEN a verdict depends on an assumption, THE SYSTEM SHALL name the assumption and show the lowest and highest APR across the sensitivity grid.

4.6 WHEN the user marks an optional add-on as taken or not taken, THE SYSTEM SHALL recalculate the statutory APR and the all-in cost and SHALL show both states of the add-on.

4.7 WHEN two offers are analysed, THE SYSTEM SHALL show them side by side on cash received, all-in cost, and both rates.

4.8 THE SYSTEM SHALL produce a one-page printable audit report that ties each value, charge classification, assumption and calculation step to its source span or to the value the user typed.

4.9 WHEN the user prints a report, THE SYSTEM SHALL mask detected personal names and account-number-like digit runs unless the user turns masking off.

4.10 WHILE a result depends on an item that is unresolved or not yet accepted by the user, THE SYSTEM SHALL label that result "unconfirmed".

4.11 THE SYSTEM SHALL meet WCAG AA contrast with Penn Blue #011F5B and Penn Red #990000 on white, SHALL label every control, and SHALL allow every function to be used from the keyboard alone.

4.12 THE SYSTEM SHALL keep loan text and personal details in memory only. THE SYSTEM SHALL NOT write them to storage, cookies or logs, and SHALL NOT send them in any network request.

4.13 THE SYSTEM SHALL send no network request outside the site origin, enforced by a meta-tag content-security policy with `connect-src 'self'`.

4.14 WHEN the app has loaded once and the device is offline, THE SYSTEM SHALL start from the service worker precache and SHALL analyse offers, and SHALL show the "Offline ready" badge.

4.15 WHEN the viewport is narrower than the mobile breakpoint, THE SYSTEM SHALL show the form, the findings and the results in one column with no horizontal scrolling.

4.16 WHEN the full sensitivity grid runs, THE SYSTEM SHALL run it in a Web Worker, show progress, and keep the page responsive.

4.17 THE SYSTEM SHALL state on every result that the result is an estimate and information, not advice.

## Requirement 5: evidence

**User story:** As a reviewer, I want every published number tied to the code and data that produced it, so that I can rerun the checks myself and judge the claims.

Acceptance criteria:

5.1 THE SYSTEM SHALL publish each results table together with the commit hash that produced it.

5.2 WHEN code is pushed, THE SYSTEM SHALL run the engine tests, the golden vector check and the Python reference in a GitHub Actions workflow named `engine-evidence.yml`, and the public pass or fail result SHALL be linked from the repository.

5.3 THE SYSTEM SHALL have at least one automated test for each row of the charge table and each row of the legal decision table.

5.4 WHEN the classifier is evaluated, THE SYSTEM SHALL report per-role precision, recall and F1, clause classification accuracy, a reliability table, the abstention rate, complete-offer accuracy and failure cases, and SHALL report each measure next to the rule baseline.

5.5 THE SYSTEM SHALL evaluate on 150 held-out offers gathered from sources absent from training. Before model training starts, the SYSTEM SHALL commit the SHA-256 hash of each offer, and near-duplicate offers SHALL be removed.

5.6 THE SYSTEM SHALL tune thresholds and the temperature only on the validation split, and SHALL score the test split once, after the tuned values are frozen.

5.7 WHEN the comparison with other tools is published, THE SYSTEM SHALL list each tool tested, the date of each dated screenshot, and the single claim tested: whether the tool reports a Criminal Code APR estimate apart from all-in cost, with a source-linked report, offline.

5.8 WHEN user sessions are run, THE SYSTEM SHALL publish the correct answers and the time per task for each session as raw counts, with task order counterbalanced across sessions.

5.9 THE SYSTEM SHALL publish a headless-browser network log showing that no request left the site origin during an analysis.

5.10 THE SYSTEM SHALL publish offline reload results, cold-start times on real iOS and Android phones, and keyboard-only and axe check results.
