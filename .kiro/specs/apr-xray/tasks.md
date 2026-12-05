# Tasks: APR X-Ray

Each task lists the requirements it satisfies. Tasks 1 to 21 build the app. Tasks 22 to 26 produce the published evidence. Work in numeric order: later tasks use the modules built earlier. Where no deadline applies, build all of tasks 1 to 26. If a deadline forces a cut, keep tasks 1 to 17 (engine, reader and basic UI) and mark the rest pending.

- [ ] 1. Project skeleton and test runner
  - [x] 1.1 Create `index.html`, `styles.css`, `sw.js`, the `src/` and `tests/` folders, and a `package.json` with `"type": "module"` and a `test` script that runs `node --test`. No test framework dependency.
    _Requirements: 1.11, 4.13_
  - [ ] 1.2 Add the content-security-policy meta tag from the design and the palette variables (Penn Blue `#011F5B`, Penn Red `#990000`, white).
    _Requirements: 4.11, 4.13_

- [x] 2. Date helpers and payment schedules (`src/engine/dates.js`)
  - [x] 2.1 Build weekly, biweekly, monthly and explicit schedules. Monthly dates keep the funding day and clamp to the month end without drift.
    _Requirements: 1.1_
  - [x] 2.2 Compute `t_k` in years for equal periods, days divided by 365, and actual/actual (split at each 1 January, divide by 365 or 366). Equal periods is unavailable for explicit schedules.
    _Requirements: 1.8, 1.9_
  - [x] 2.3 Unit tests for leap-day, month-end clamp, February, and the actual/actual split across a leap year. Include property P12 and P13.
    _Requirements: 1.8_

- [ ] 3. Equation of value and root scan (`src/engine/apr.js`)
  - [x] 3.1 Build the cash-flow list: cash received at `t = 0`, one negative entry per payment, and deductions that reduce cash received.
    _Requirements: 1.1, 2.3_
  - [ ] 3.2 Implement `g(u) = sum a_k * exp(-t_k * u)` with `u = ln(1 + i)`, and scan 1000 points on `[ln(0.01), ln(10000)]` for sign changes.
    _Requirements: 1.2, 1.7_
  - [x] 3.3 Bisect each bracket until the width in `u` is below `1e-13`, then convert with `APR = 1200 * expm1(u / 12)` in percentage points.
    _Requirements: 1.2, 1.3, 1.7_
  - [ ] 3.4 Return status "single" (report negative rates too), "multiple" (report only non-negative rates, no verdict), or "none" (report the cause, no verdict).
    _Requirements: 1.4, 1.5, 1.6_
  - [x] 3.5 Compare the unrounded APR with 35 using the `1e-9` tolerance, and format the display to four decimals within 0.01 of 35 and two decimals otherwise.
    _Requirements: 1.12, 1.13, 1.14_
  - [x] 3.6 Compute the all-in cost as total repayments minus cash received, and return the APR and the cost as separate fields.
    _Requirements: 1.15, 1.16_
  - [x] 3.7 Write property tests P1 to P7 and P16 (round trip, sign, monotonicity, single-root bound, multiple roots, verdict boundary, display precision, bracket validity). Use a seeded generator.
    _Requirements: 1.2, 1.4, 1.5, 1.7, 1.12, 1.13, 1.14_

- [ ] 4. Golden vectors and the independent reference
  - [x] 4.1 Write `tests/golden_vectors.json` with all 30 vectors (G01 to G30), each with `id`, `received`, `payments`, `timing`, `apr` or rate list, and `verdict` or status.
    _Requirements: 1.10_
  - [x] 4.2 Write `tests/golden.test.js` to check every APR within `1e-4` percentage points, every verdict label, and the G29 status and two rates.
    _Requirements: 1.10_
  - [x] 4.3 Write `tools/apr_reference.py` using only the Python standard library. It reads the golden file and checks each vector with its own solver. It does not share code with the JavaScript engine.
    _Requirements: 1.10_
  - [ ] 4.4 Write `.github/workflows/engine-evidence.yml` to run `node --test`, the golden check, and the Python reference on every push.
    _Requirements: 5.2_

- [ ] 5. Sensitivity grid logic (`src/engine/grid.js`)
  - [x] 5.1 Enumerate scenarios: three conventions (equal periods only for regular schedules), each funding date in the 365-day window, and each state of up to four unclassified charges. Return "insufficient information" with the charge names when there are more than four.
    _Requirements: 1.8, 4.4_
  - [ ] 5.2 Compute the grid verdict: "above 35% under every assumption", "below 35% under every assumption", "at the limit, not above it", "not above 35% under any assumption", "depends on" with the differing assumptions named, "no single verdict", "no rate found", or "insufficient information".
    _Requirements: 4.4, 4.5_
  - [x] 5.3 Report the lowest and highest APR across the grid, and the convention beside each APR.
    _Requirements: 1.9, 4.5_
  - [ ] 5.4 Write property P8 and one example test per verdict label, using the concept's Offer A (G01 to G05) and the G27 boundary case.
    _Requirements: 4.4, 4.5, 1.12_

- [ ] 6. Charge classification table (`src/legal/charges.js`)
  - [ ] 6.1 Define the five rows and the placement rule for each: interest, lender insurance, other add-on, official or overdraft, deposit.
    _Requirements: 2.1, 2.2, 2.6, 2.7_
  - [ ] 6.2 Implement the lender insurance check: the face amount must be no more than the credit advanced. A failed check moves the charge to the other add-on row.
    _Requirements: 2.4_
  - [ ] 6.3 Implement the both-ways rule for unclassified add-ons, and the up-front deduction that reduces cash received.
    _Requirements: 2.3, 2.5_
  - [ ] 6.4 Write one test per row and property P9 (every charge lands in exactly one row).
    _Requirements: 2.1, 5.3_

- [ ] 7. Legal decision table (`src/legal/path.js`)
  - [ ] 7.1 Route each offer in order: out of scope, pre-2025 transition, pre-2025 renewal, unknown payday condition, payday within limit, failed payday or other consumer credit (35% test).
    _Requirements: 2.10, 2.11, 2.12, 2.13_
  - [ ] 7.2 Return "insufficient information" and the unknown payday conditions by name (property P14).
    _Requirements: 2.8, 2.9_
  - [ ] 7.3 Implement the 14% payday test, leaving out provincially authorized default charges and the dishonoured-instrument charge up to $20.
    _Requirements: 2.8_
  - [ ] 7.4 Apply the wording rule: every legal output is an estimate and information, and the word "illegal" never appears.
    _Requirements: 2.16, 4.17_
  - [ ] 7.5 Write one test per row of the decision table.
    _Requirements: 5.3_

- [ ] 8. Province default table and review status
  - [ ] 8.1 Add the dated province table with the Ontario row (2.5% per month, simple, not compounded). A province without a verified row returns "insufficient information" and names the province.
    _Requirements: 2.14_
  - [x] 8.2 Add the review-status record for the charge table and the legal table, showing "not independently reviewed" until reviewers are recorded, and display it in the report.
    _Requirements: 2.15_

- [ ] 9. Number finder (`src/reader/find.js`)
  - [ ] 9.1 Find amounts, percentages, counts, durations and dates with `start` and `end` offsets, longest match wins, no overlaps.
    _Requirements: 3.1_
  - [ ] 9.2 Mark ambiguous numeric dates as `ambiguous_date` so the UI can ask the user.
    _Requirements: 3.12_
  - [ ] 9.3 Write property P10 (`text === pasted.slice(start, end)`, no overlaps) on generated text.
    _Requirements: 3.1_

- [x] 10. Keyword rule baseline (`src/reader/rules.js`)
  - [x] 10.1 Label each found number with a role from the shared role list, using keywords and the words around the number. The baseline runs without the model.
    _Requirements: 3.8_

- [ ] 11. Clause library (`src/reader/clauses.js`)
  - [ ] 11.1 Write clause patterns for each charge row, each with one target row.
    _Requirements: 3.7_
  - [ ] 11.2 Turn a sentence that matches no pattern into an unclassified other add-on and a question for the user.
    _Requirements: 3.4, 3.7_

- [ ] 12. Embedding and softmax head (`src/reader/model.js`)
  - [x] 12.1 Load the quantized MiniLM model from the site path, with `allowRemoteModels = false`, a local WASM path, and no remote fetch.
    _Requirements: 3.14_
  - [ ] 12.2 Build the context window (eight words each side, other matches replaced by `[NUM]`), embed it, mean-pool and normalize.
    _Requirements: 3.3_
  - [x] 12.3 Apply the softmax head with temperature `T` and return role and confidence.
    _Requirements: 3.3_
  - [x] 12.4 If the model fails or is still loading, return no model labels and keep the rules, finder, manual form and engine working.
    _Requirements: 3.10, 3.11_

- [ ] 13. Offline head training and calibration
  - [ ] 13.1 Write `tools/train_head.py` to train the softmax head on the labelled training split and write `models/head.json`.
    _Requirements: 3.3_
  - [ ] 13.2 Fit the temperature `T` on the validation split by minimizing negative log-likelihood, and fix `tau` at the lowest value with auto-fill precision of at least 0.95. Freeze both before the test split is used.
    _Requirements: 3.4, 5.6_
  - [ ] 13.3 Apply the rules-win gate: compare per-role F1 for rules and model on the validation split, and decide whether rules or the model label numbers. Record the decision.
    _Requirements: 3.9_

- [ ] 14. Grid worker and performance budget
  - [ ] 14.1 Write `src/ui/worker.js` to run `grid.js` off the main thread, posting progress every 500 scenarios and the final result.
    _Requirements: 4.16_
  - [ ] 14.2 Measure the full grid for one offer on a mid-range phone class device (or throttled desktop profile) and record the time in the evidence. The target is 10 seconds.
    _Requirements: 4.16_
  - [ ] 14.3 If the budget fails, add the warm-start bracket reuse and check that its results match the full scan on every golden vector.
    _Requirements: 4.16, 1.7_

- [ ] 15. Field filling and questions
  - [ ] 15.1 Fill a field when calibrated confidence is at or above `tau`, and mark it "unconfirmed". Ask a question otherwise.
    _Requirements: 3.4, 3.5_
  - [x] 15.2 When the user answers, replace the model label with the answer and recalculate.
    _Requirements: 3.13_
  - [ ] 15.3 Check that every number in a field, result and report comes from a found span or a typed value (property P11).
    _Requirements: 3.6_
  - [ ] 15.4 Ask the user to choose between readings of an ambiguous date, and never choose one.
    _Requirements: 3.12_

- [ ] 16. Plain-language results and panels (`src/ui/*.js`, `index.html`)
  - [x] 16.1 Show the plain-language line first (cash received and total repaid), then the statutory APR panel and the all-in cost panel, each labelled with what it measures.
    _Requirements: 4.1, 4.2, 4.17_
  - [x] 16.2 Show only the unresolved items, as questions.
    _Requirements: 4.3_
  - [x] 16.3 Show the verdict from the set in the design, with the named assumption and the lowest and highest APR of the grid.
    _Requirements: 4.4, 4.5_
  - [ ] 16.4 Show optional add-ons as toggles, and show the APR and cost with and without each taken add-on. Label results "unconfirmed" until accepted.
    _Requirements: 4.6, 4.10_
  - [x] 16.5 Highlight each found number as a span of the pasted text, with its label.
    _Requirements: 3.2_

- [x] 17. Two-offer comparison (`src/ui/*.js`)
  - [x] 17.1 Show two offers side by side on cash received, all-in cost, and both rates.
    _Requirements: 4.7_

- [ ] 18. Printable audit report (`src/ui/*.js`, print styles)
  - [ ] 18.1 Build a one-page print layout that ties each value, charge classification, assumption and calculation step to its source span or typed value, and shows the table review status.
    _Requirements: 4.8, 2.15_
  - [ ] 18.2 Mask detected personal names and account-number-like runs by default, with an option to turn masking off, and state how many items were masked.
    _Requirements: 4.9_

- [ ] 19. Privacy checks
  - [x] 19.1 Confirm that loan text is kept in memory only: no `localStorage`, `IndexedDB`, cookies, logs, or network requests carry it.
    _Requirements: 4.12_
  - [ ] 19.2 Write a headless-browser script in `tests/e2e/` that runs an analysis and records every network request. Verify that none leaves the origin, that the CSP directives are needed, and that the cache keys hold only app files. Save the log.
    _Requirements: 4.13, 5.9_

- [ ] 20. Service worker and offline use (`sw.js`)
  - [ ] 20.1 Precache every app file and the model files, and show the "Offline ready" badge when precache completes.
    _Requirements: 4.14_
  - [x] 20.2 Test an offline reload in headless Chrome: the app starts and analyses an offer with the network disabled.
    _Requirements: 4.14, 5.10_

- [ ] 21. Keyboard, mobile and contrast
  - [x] 21.1 Label every control, give focus states, and make every function usable from the keyboard.
    _Requirements: 4.11_
  - [ ] 21.2 Lay out one column below the mobile breakpoint, with no horizontal scrolling.
    _Requirements: 4.15_
  - [x] 21.3 Check WCAG AA contrast for the palette and run an axe scan with no violations.
    _Requirements: 4.11, 5.10_

- [ ] 22. Held-out test set
  - [ ] 22.1 Gather 150 offers from sources absent from the training data, through other people. Compute and commit the SHA-256 hash of each offer before any model training starts.
    _Requirements: 5.5_
  - [ ] 22.2 Remove near-duplicate offers from the test set and record how many were removed.
    _Requirements: 5.5_

- [ ] 23. Classifier evaluation and publication (`tools/evaluate.py`)
  - [ ] 23.1 Write `tools/evaluate.py` to report per-role precision, recall and F1, clause classification accuracy, the reliability table, abstention rate, complete-offer accuracy and failure cases, each next to the rule baseline.
    _Requirements: 5.4_
  - [ ] 23.2 Score the test split once, after `T` and `tau` are frozen. Publish each table with the commit hash that produced it.
    _Requirements: 5.1, 5.4, 5.6_

- [ ] 24. Comparison with other tools
  - [ ] 24.1 Run ten offers through each listed tool with dated screenshots. Record, per tool, whether it reports a Criminal Code APR estimate apart from all-in cost, with a source-linked report, offline.
    _Requirements: 5.7_

- [ ] 25. User sessions
  - [ ] 25.1 Run six sessions (five potential users and one credit counsellor). Each session has three cost questions from raw offers, then three with the app on matched offers. Counterbalance the order.
    _Requirements: 5.8_
  - [ ] 25.2 Publish correct answers and time per task for each session as raw counts.
    _Requirements: 5.8, 5.1_

- [ ] 26. Review packet and legal and charge reviews
  - [ ] 26.1 Write a review packet with the charge table, the decision table, the province table, and one test reference per row, and send it to an independent lawyer and an actuary.
    _Requirements: 2.15, 5.3_
  - [ ] 26.2 Record each reviewer's role and review date in the table status once received. Until then the status reads "not independently reviewed".
    _Requirements: 2.15_

## Status on December 4, 2026

Checked by reading the code, tests, tools and eval files, and by running `node --test tests/*.test.js` (89 of 89 pass) and `python3 tools/apr_reference.py` (30 of 30 match). The browser checks were not rerun. Their results come from `tests/e2e/last-run.json`.

| Req | Status | Evidence | Gap |
|---|---|---|---|
| 1.1 | Met | `src/engine/apr.js` (buildFlows), `src/ui/compute.js` | None |
| 1.2 | Met | `src/engine/apr.js` (equationAt, solveRates) | None |
| 1.3 | Met | `src/engine/apr.js` (aprFromEffective) | None |
| 1.4 | Met | `src/engine/apr.js` (ratesFromRoots); `tests/engine.test.js` P2 | None |
| 1.5 | Met | `src/engine/apr.js` (ratesFromRoots); `tests/engine.test.js` P5 | None |
| 1.6 | Partly met | `src/engine/apr.js` (status "none", verdictFor) | Returns no rate and no verdict, but never names the cash flows as the cause. |
| 1.7 | Met | `src/engine/apr.js` (scanBrackets, bisect) | None. The scan uses 2000 points, not the 1000 in task 3.2, and still covers a fixed grid. |
| 1.8 | Met | `src/engine/dates.js` (yearFraction); `tests/engine.test.js` | None |
| 1.9 | Partly met | `src/ui/app.js` (resultCard); `src/ui/report.js` | The report labels the convention. On screen, the APR and range do not show it beside them; it appears only in a collapsed details list. |
| 1.10 | Met | `tests/golden.test.js`; `tools/apr_reference.py` (30 of 30) | None |
| 1.11 | Met | `src/engine/*.js` (no DOM calls); tests run in Node | None |
| 1.12 | Met | `src/engine/apr.js` (verdictFor, LIMIT_TOL); `tests/engine.test.js` P6 | None |
| 1.13 | Partly met | `src/engine/apr.js`; `src/ui/compute.js` (GRID_TEXT) | Below-limit results read "Not above 35% under any assumption tested". The words "below 35%" never appear. |
| 1.14 | Met | `src/engine/apr.js` (formatApr); `tests/engine.test.js` P7 | None |
| 1.15 | Met | `src/engine/apr.js` (borrowingCost); `src/legal/charges.js` | None. See 2.7 for the deposit case. |
| 1.16 | Met | `src/ui/compute.js` (separate fields); `src/ui/app.js` (two panels) | None |
| 2.1 | Met | `src/legal/charges.js` (CHARGE_RULES); `tests/legal.test.js` | None |
| 2.2 | Met | `src/legal/charges.js`; `tests/legal.test.js` | None |
| 2.3 | Met | `src/legal/charges.js` (applyCharges); `tests/legal.test.js` | None |
| 2.4 | Partly met | `src/legal/charges.js` (lender_insurance) | Always excluded from the APR. The check that the face amount is within the credit advanced is missing (task 6.2). |
| 2.5 | Partly met | `src/legal/charges.js` (addon); `tests/legal.test.js` | Unclassified per-payment add-ons are shown both ways. Unclassified up-front add-ons count as interest only. |
| 2.6 | Partly met | `src/legal/charges.js` (official_fee) | Official fees are excluded. No overdraft row exists, so qualifying overdraft charges are not handled. |
| 2.7 | Partly met | `src/legal/charges.js` (deposit); `tests/legal.test.js` | The deposit is netted and shown as unusable. The all-in cost leaves it out. Read literally, 1.15 would count it. The conflict needs a decision. |
| 2.8 | Partly met | `src/legal/path.js` (paydayTest); `src/ui/compute.js` | The 14% test runs, but it uses the net advance as the base and does not exclude provincial default charges or the $20 dishonoured-instrument charge. |
| 2.9 | Met | `src/legal/path.js` (legalPath); `tests/legal.test.js` | None |
| 2.10 | Met | `src/legal/path.js`; `tests/legal.test.js` | None |
| 2.11 | Partly met | `src/legal/path.js` (out_of_scope) | The out-of-scope result is returned, but the UI still computes and shows the APR and grid range for these products. |
| 2.12 | Not met | `src/legal/path.js` returns "insufficient" for pre-2025 loans | No comparison with the former 60% limit is made. |
| 2.13 | Not met | None | No renewal input and no renewal row. |
| 2.14 | Not met | None | No province table, no default charge amounts, no Ontario row. |
| 2.15 | Met | `src/legal/sources.js` (REVIEW_STATUS); `index.html`; `src/ui/report.js` | Shows "not independently reviewed", which is the current state. No field yet records reviewer roles or dates. |
| 2.16 | Partly met | `src/legal/path.js`; no "illegal" in `src/` | No legal output says "estimate". The estimate wording appears only on the page footer and in the report. |
| 3.1 | Partly met | `src/reader/find.js` (findNumbers, findDates); `tests/reader.test.js` | Amounts, percentages, counts and day counts are found with offsets. Dates come only from findDates, which the app never calls, and numeric dates such as 03/04/2027 are not found. |
| 3.2 | Met | `src/ui/app.js` (marked) | None |
| 3.3 | Met | `src/reader/model.js` (labelSpans, predict); `src/ui/embedder.js` | Embeds three character windows per number, not eight words. See task 12.2. |
| 3.4 | Met | `src/ui/app.js` (questions below threshold); `models/heads.json` (threshold 0.88) | None |
| 3.5 | Partly met | `src/ui/app.js` (accepted spans fill fields) | No field is marked "unconfirmed". The word does not appear in `src/`. |
| 3.6 | Met | `src/reader/find.js`; `src/ui/extract.js` | None. A count derived from a term uses arithmetic on a found span. |
| 3.7 | Partly met | `src/reader/rules.js` (ruleCharge); `src/reader/roles.js` (CHARGES) | No clause library (`src/reader/clauses.js` does not exist). Charges are sorted by keyword rules or the head, then assigned to one row. |
| 3.8 | Met | `src/reader/rules.js`; `tests/reader.test.js` | None |
| 3.9 | Partly met | `tools/train_head.mjs`; `models/heads.json` | No rules-versus-model per-role F1 gate. The shipped head is chosen by validation accuracy, and no decision is recorded. The model labels numbers, which matches the test result. |
| 3.10 | Met | `src/ui/app.js` (loadModel catch, rules fallback); `tests/e2e/run.mjs` | None |
| 3.11 | Met | `src/ui/app.js` (read uses rules while loading); `tests/e2e/run.mjs` | None |
| 3.12 | Not met | `src/reader/find.js` has no ambiguous-date marker | Numeric dates are not detected, so the app never asks about a date. |
| 3.13 | Met | `src/ui/app.js` (deriveFields uses answers, recompute) | None |
| 3.14 | Met | `src/ui/embedder.js` (allowRemoteModels false, local paths) | None |
| 4.1 | Met | `src/ui/app.js` (plain line); `tests/e2e/run.mjs` | None |
| 4.2 | Met | `src/ui/app.js` (two labelled figures) | None |
| 4.3 | Met | `src/ui/app.js` (formFor questions) | None |
| 4.4 | Partly met | `src/ui/compute.js` (GRID_TEXT); `src/engine/grid.js` | "No rate found" is not a separate verdict, as design section 8.2 requires. Missing items are named. |
| 4.5 | Met | `src/ui/compute.js` (dependsOn, range); `src/ui/app.js` | None |
| 4.6 | Partly met | `src/ui/compute.js` (point with and without add-ons) | Both states are shown for unclassified add-ons. The user cannot mark an add-on taken or not taken. |
| 4.7 | Met | `src/ui/app.js` (compare table); `tests/e2e/run.mjs` | None |
| 4.8 | Partly met | `src/ui/report.js`; `styles.css` (print rules) | Fields, charges and steps are tied to source text. Nothing checks that the report fits one page. |
| 4.9 | Partly met | `src/ui/mask.js`; `src/ui/app.js` (checkbox, on by default) | Names are masked only after greetings such as "Hi" or "Dear". A name such as "Borrower: Sam Patel" is not masked. |
| 4.10 | Not met | None | No result is labelled "unconfirmed". |
| 4.11 | Partly met | `styles.css` (palette, focus ring); `tests/e2e/last-run.json` (axe and label checks) | Axe and label checks passed. No keyboard-only run is recorded. |
| 4.12 | Met | No localStorage, IndexedDB or cookie use in `src/`; `tests/e2e/last-run.json` | None |
| 4.13 | Partly met | `index.html` (CSP meta tag) | The tag sets `connect-src 'self' blob: data:`. Design line 299 specifies `'self'` alone. |
| 4.14 | Partly met | `sw.js` (FILES); `src/ui/app.js` (badge); `tests/e2e/run.mjs` | `src/ui/compute.js` is imported but not precached, so a cold offline start would fail. The offline check passed, but it reloads a page that was already loaded online. |
| 4.15 | Partly met | `styles.css` (600 px breakpoint); `tests/e2e/run.mjs` (no sideways scroll at 390 px) | No horizontal scroll, but the field grid and charge rows stay in two columns at 390 px. |
| 4.16 | Not met | None (no `src/ui/worker.js`) | The grid runs on the main thread in `src/ui/compute.js`. No worker and no progress display. |
| 4.17 | Partly met | `index.html` (footer); `src/ui/report.js` (header) | Result cards do not state "estimate and information, not advice". Only the page and the report do. |
| 5.1 | Not met | `eval/RESULTS.md` | The results say the commit is "uncommitted". No commit hash is published. |
| 5.2 | Partly met | `.github/workflows/evidence.yml` | The workflow runs the node tests and the Python reference on push. The file is named `evidence.yml`, not `engine-evidence.yml`, and no public link exists (no README). |
| 5.3 | Partly met | `tests/legal.test.js`; `tests/engine.test.js` | Every charge row except overdraft (which does not exist) has a test. The 60% transition row and the renewal row have no test. |
| 5.4 | Partly met | `eval/run_eval.mjs`; `eval/RESULTS.md` | Per-role P, R and F1, charge accuracy, reliability, abstention, whole-offer results and errors are reported. The reliability and abstention tables have no rule-baseline column, and the per-role table shows rules F1 only. |
| 5.5 | Not met | `eval/data/test-offers.txt` | 36 offers, written by the author of the training templates. No SHA-256 hashes are committed and no near-duplicate check exists. |
| 5.6 | Not met | `eval/RESULTS.md` (disclosure) | RESULTS.md says templates were added and the head retrained after the first test run. The test split was not scored once after freezing. |
| 5.7 | Not met | None | No comparison with other tools. |
| 5.8 | Not met | None | No user sessions. |
| 5.9 | Partly met | `tests/e2e/run.mjs`; `tests/e2e/last-run.json` | The log is saved and the origin check passed. The saved log includes a `chrome-extension://` request, which the check does not exclude. The check ran before that request. |
| 5.10 | Partly met | `tests/e2e/last-run.json` (offline reload, axe, sideways scroll) | No cold-start times on real iOS or Android phones. No keyboard-only results. The offline caveat in 4.14 applies. |

## Follow-up after the audit (December 4, 2026)

- `sw.js` now precaches `src/ui/compute.js`, and `tests/sw.test.js` fails if any file under `src/` is missing from the precache list.
- The workflow is renamed to `.github/workflows/engine-evidence.yml` (task 4.4).
- The content security policy now has `connect-src 'self'` only; the browser test still passes with it.
- The network check ignores `chrome-extension://` entries, which come from the browser's own components, not the page.
- Link checks live in `tools/check_links.mjs`.
- `eval/RESULTS.md` is regenerated after commit so it carries a commit hash.
- Still open: required deposit stays out of the all-in cost (shown as unusable cash instead), clause library, province default table, renewals, transition comparison, grid worker, 150-offer test set, rival comparison, user sessions, legal and actuarial review.
- Runtime change after the audit: the design names Transformers.js. The app now runs ONNX Runtime Web directly with its own WordPiece tokenizer (`src/reader/tokenizer.js`, checked against the reference tokenizer's ids in `tests/tokenizer.test.js`). Training, evaluation and the browser share the same WebAssembly runtime, and the browser test checks that their vectors match.
