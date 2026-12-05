# Design: APR X-Ray

This design covers the requirements in `requirements.md`. It follows `.kiro/steering/` where the steering and any other source disagree.

## 1. Scope and current state

- The repository holds the steering files and this spec. It has no engine, reader, UI or test code yet. The tasks in `tasks.md` build all of it.
- The concept describes a TypeScript engine with a Vite build. The steering requires plain ES modules, no build step, and a Node 24 test runner. This design uses plain ES modules. If an existing TypeScript engine is found elsewhere, its golden-vector results are a reference to compare against, not code to copy into the repository.
- Files added beyond `structure.md`: `src/reader/clauses.js` (clause library), `src/ui/worker.js` (grid Web Worker), `tools/train_head.py` (offline head training), `tools/evaluate.py` (classifier evaluation), `models/` (quantized model files and head weights, served from the site), `tests/golden_vectors.json`, `tests/properties.test.js`, `tests/e2e/`, and `.github/workflows/engine-evidence.yml`.

## 2. Architecture

Three layers, with one-way dependencies:

```
  UI (src/ui)            index.html, app wiring, report, comparison, grid worker
     |  calls
     v
  Reader (src/reader)    find -> rules / model -> clauses     (may use the model)
  Legal  (src/legal)     charges.js, path.js                  (pure)
     |  supplies cash flows and verdict inputs
     v
  Engine (src/engine)    dates.js -> apr.js -> grid.js        (pure, no DOM)
```

- The engine and legal modules are pure functions. They take plain objects and return plain objects. Node runs them directly.
- The reader turns text into candidate fields. It never computes an APR.
- The UI owns state, rendering and the worker. It never embeds a number in the output that did not come from a span, a typed value or the engine.

Request flow for one analysis:

1. The user pastes text. `find.js` lists every number with offsets.
2. `rules.js` labels each number. When the model is loaded, `model.js` also labels each number. The threshold decides between filling a field and asking a question.
3. `clauses.js` matches fee and add-on sentences. `charges.js` assigns each charge to one row.
4. The user answers the questions. The UI rebuilds the offer object.
5. `path.js` picks the legal test. `dates.js` builds the schedule. `apr.js` solves the base case.
6. The UI posts the offer to the worker. `grid.js` runs the scenarios and returns the verdict.
7. The UI renders the plain result, the two panels and the unresolved items.

## 3. Module boundaries

| File | Owns | Does not own |
|---|---|---|
| `src/engine/dates.js` | Calendar arithmetic, payment schedules (monthly with clamping, weekly, biweekly, explicit list), the three time conventions producing t in years | Amounts, rates |
| `src/engine/apr.js` | Cash-flow builder, equation of value, rate scan, bisection, APR conversion, verdict for one scenario, all-in cost | Scenarios, charge rows |
| `src/engine/grid.js` | Scenario enumeration (conventions, funding dates, unclassified-charge states), per-scenario calls to `apr.js`, grid verdict and "depends on" naming | Solving equations |
| `src/legal/charges.js` | The charge classification table (5 rows), the rule that checks insurance face amount against the credit advanced, and the table's review status | Legal path |
| `src/legal/path.js` | The legal decision table: transition, payday conditions, 35% test, out of scope, and the default-charge lookup from the province table | Solving APR |
| `src/reader/find.js` | Number, date and duration finder with character offsets | Labels |
| `src/reader/rules.js` | Keyword rule labeller for number roles (the baseline) | Model |
| `src/reader/clauses.js` | Clause patterns for fee and add-on sentences, each mapped to a charge row | Amounts |
| `src/reader/model.js` | Transformers.js loader, context embedding, softmax head, temperature scaling, confidence | Writing numbers |
| `src/ui/*.js` | App wiring, state, report, comparison, print layout, the grid worker entry (`worker.js`) | Engine logic |

Dependencies inside the engine: `grid.js` imports `apr.js` and `dates.js`; `apr.js` imports `dates.js`. Nothing in `src/engine/` or `src/legal/` imports from `src/ui/` or `src/reader/`.

## 4. Data model

All monetary values are decimal numbers in dollars, rounded only for display. Rates are decimals inside the engine and percentage points in output.

```
Offer {
  id: string
  text: string                       // pasted text, in memory only
  product: "instalment" | "payday" | "out_of_scope"
  fields: {
    advance: Field<number>           // credit advanced
    paymentAmount: Field<number>
    paymentCount: Field<integer>
    frequency: Field<"weekly"|"biweekly"|"monthly"|"explicit">
    fundingDate: Field<Date>         // ISO date, calendar day
    firstPaymentDate: Field<Date> | null
    paymentDates: Field<Date[]> | null   // only for explicit schedules
    province: Field<string> | null
    lenderLicensed: Field<boolean | null>
    signedBefore2025: Field<boolean | null>
    renewed: Field<boolean | null>
    // payday conditions, each true | false | null (null = unknown)
    payday: { amountOk, termOk, licensed, designatedProvince, notExcludedInstitution }
  }
  charges: Charge[]
}

Field<T> {
  value: T
  source: "found" | "typed"
  span: { start: number, end: number } | null   // offsets into text
  role: string                                  // e.g. "payment_amount"
  confidence: number | null                     // calibrated, null when typed
  state: "suggested" | "confirmed" | "unresolved"
}

Charge {
  id: string
  text: string
  span: { start, end }
  amount: number
  row: "interest" | "lender_insurance" | "other_addon"
     | "official_or_overdraft" | "deposit"
  faceWithinCredit: boolean | null  // for lender_insurance only, computed in code
  taken: boolean                    // borrower takes the add-on
  state: "unclassified" | "classified"
}

CashFlow { t: number, amount: number, kind: "advance" | "payment" | "deduction" | "deposit_release", ref: string }
// t in years from the funding date; amount positive = to borrower (advance), negative = from borrower

Scenario { convention, fundingDate, chargeStates: {chargeId: boolean}, result: SolveResult, verdict }

SolveResult {
  status: "single" | "multiple" | "none"
  rates: number[]                   // APR in percentage points (see section 6.4)
  reason: string | null             // for "none"
}

TableStatus { table: "charges" | "legal", version: string, date: string,
              reviews: { role: string, name: string, date: string }[] | "not independently reviewed" }
```

Persistence: none. The `Offer` object lives in memory and is discarded when the page closes.

## 5. Time conventions (`dates.js`)

Let `d_0` be the funding date, and `d_k` the date of payment k (k = 1 .. n).

Schedules:
- Weekly: `d_k = d_0 + 7k` days.
- Biweekly: `d_k = d_0 + 14k` days.
- Monthly: day-of-month of `d_0`, in month `m_0 + k`, clamped to the last day of that month. The clamp is applied to the funding day each month, not cumulatively. For example, funding on 2027-01-31 gives 2027-02-28, 2027-03-31, 2027-04-30.
- Explicit: the dates listed in the offer, used as written.

Conventions, giving `t_k` in years:

1. **Equal periods.** `t_k = k / m`, where `m` is the number of periods per year: 52 weekly, 26 biweekly, 12 monthly. Available only for regular schedules. Explicit schedules have no equal-period form.
2. **Days divided by 365.** `t_k = (d_k - d_0) / 365`, with days counted as whole calendar days.
3. **Actual/actual.** Split the interval `[d_0, d_k]` at each 1 January. For each calendar year `y` in the interval, add the days inside the interval divided by the number of days in `y` (365 or 366). `t_k` is the sum over the segments.

Headline convention: days divided by 365. The report shows the convention beside each APR (requirement 1.9).

Check against the concept's demo: the Offer A payments at 72 biweekly with the plan left out give 47.58% under days divided by 365 (golden vector G01), and 47.44% under equal periods (G02).

## 6. Root finding (`apr.js`)

### 6.1 Equation of value

For a cash-flow list `(t_k, a_k)` with `a_0 > 0` at `t = 0` (the cash received) and `a_k < 0` for each payment:

    f(i) = sum over k of a_k * (1 + i)^(-t_k)

A root with `i > -1` is an effective annual rate.

### 6.2 Variable change

Let `u = ln(1 + i)`, so `i = exp(u) - 1` always exceeds -1. Then `(1 + i)^(-t) = exp(-t * u)`, and `f` becomes `g(u) = sum a_k * exp(-t_k * u)`. Working in `u` avoids powers of small or large bases and keeps the scan even on a log scale.

### 6.3 Scan and bisection

1. Scan `N = 1000` evenly spaced points `u_j` on `[ln(0.01), ln(10000)]`. This range covers effective rates from -99% to 9999%.
2. Evaluate `g(u_j)` at each point. A sign change between neighbours `u_j` and `u_{j+1}` brackets a root. A grid point where `g = 0` counts as a bracket of zero width.
3. Bisect each bracket. Keep the sign at the low end. Stop when the bracket width is below `1e-13` in `u`, or after 200 halvings. The root is the midpoint.
4. A tangent root (no sign change) is not detected. Two roots that fall inside one grid interval are also missed, because the grid spacing in `u` is about 0.014 (about 1.4% in `1 + i`). The property suite checks that the scan finds both roots of the known two-root case G29, which is a real limit of the method and is stated in section 15.

Why the bisection width is `1e-13`: the APR in percentage points is `100 * exp(u/12) * du` for a small change `du`, so an error of `1e-13` in `u` moves the APR by under `2e-11` percentage points at APRs near 1000%. That is inside the `1e-9` comparison tolerance.

### 6.4 APR conversion and reporting

For a root `u*`:

    i = exp(u*) - 1
    APR (percentage points) = 1200 * expm1(u* / 12)

`expm1` keeps precision for small rates. This equals `100 * 12 * ((1 + i)^(1/12) - 1)`.

Reporting rules by the number of roots found:

- **Exactly one root** (status "single"): report the APR, including a negative APR (requirement 1.4). The verdict uses section 7.
- **Several roots** (status "multiple"): report the roots with `u >= 0` (APR >= 0). Produce no verdict (requirement 1.5). If no root has `u >= 0`, report "several negative rates, no non-negative rate" and no verdict. This wording is an assumption; see section 16.
- **No root in the scan range** (status "none"): report no rate and name the cash flows as the cause (requirement 1.6). A rate above 9999% effective also lands here.

Why one root is the common case: the coefficients `a_k` change sign once in a conventional loan (cash in, then cash out). By the generalized Descartes rule of signs for exponential sums, the number of roots with `1 + i > 0` cannot exceed the number of sign changes in the sequence `a_k`. Several roots need a second sign change, such as a later advance or a repayment followed by a refund. G29 is an example.

## 7. Verdicts and tolerance

Let `A` be a statutory APR in percentage points, and `L = 35`.

- "At the limit": `|A - 35| <= 1e-9`. Report "at the limit, not above it".
- "Above": `A - 35 > 1e-9`.
- "Below": `35 - A > 1e-9`.

Comparisons use the unrounded value. Display follows requirement 1.14: four decimals when `|A - 35| <= 0.01`, otherwise two.

The solver accuracy in section 6.3 is what makes the `1e-9` test meaningful. The golden vector G27 (payments unrounded so the APR is exactly 35) tests this boundary.

Per-scenario labels: "above", "at limit", "below", "multiple" (no verdict), "none" (no verdict).

## 8. Sensitivity grid (`grid.js`)

### 8.1 Scenario set

- Conventions: equal periods (regular schedules only), days divided by 365, actual/actual.
- Funding dates: every calendar day in the 365-day window that starts on the stated funding date. If the offer has no funding date, the window starts on the date the user types. The date changes the payment dates for dated schedules and leaves the equal-period form unchanged.
- Unclassified charges: each charge still in state "unclassified" is tried both in and out. With `k` unclassified charges there are `2^k` charge states. The cap is `k <= 4`. If `k > 4`, the grid returns "insufficient information" and names the charges (assumption, section 16).

Scenario count: up to `3 * 365 * 16 = 17520`. The sweep runs in a Web Worker (`src/ui/worker.js`) and reports progress every 500 scenarios.

Performance budget: the full grid for one offer finishes within 10 seconds on a mid-range phone. This is measured in task 14.2 and recorded in the evidence. If the budget fails, the first fix is a warm start: reuse the previous scenario's bracket to scan a narrow window, then check the endpoints. A full scan stays as the reference.

### 8.2 Grid verdict

Let the scenario labels be as in section 7.

1. If any scenario is "multiple" or "none", the grid verdict is "no single verdict" (for multiple) or "no rate found" (for none), with the scenario named. No APR range is shown as a verdict input.
2. If any scenario is "insufficient information", that is the verdict, with the missing item named.
3. If every scenario is "above": **"above 35% under every assumption"**.
4. If every scenario is "below": **"below 35% under every assumption"**.
5. If every scenario is "at limit": **"at the limit, not above it"**.
6. If no scenario is "above" and the labels are a mix of "below" and "at limit": **"not above 35% under any assumption"**.
7. Otherwise (some "above", some not): **"depends on"** followed by the assumptions whose values differ between the above and the not-above scenarios. An assumption is named when it takes different values among the above scenarios and the not-above scenarios: the convention, the funding date range, or a named unclassified charge.

The result always shows the lowest and highest APR across the grid (requirement 4.5). Example from the concept's Offer A: 47.44% to 52.51%, which is above 35% under every assumption.

## 9. Charge classification and legal path

### 9.1 Charge rows (`charges.js`)

| Row | Statutory APR estimate | Cash received | All-in cost |
|---|---|---|---|
| `interest` (fees, commissions, penalties, broker charges) | Included as interest | Reduced if deducted up front | Included |
| `lender_insurance` (insurance on the lender's risk, face amount within credit advanced) | Excluded | None | Included if taken |
| `other_addon` (any other insurance or add-on, optional or not) | Shown both ways until classified | None | Included if taken |
| `official_or_overdraft` (official fee; qualifying overdraft charge) | Excluded | None | Included |
| `deposit` (required deposit balance) | Netted from credit advanced | Netted | Not a cost; shown as unusable cash |

The rule for `lender_insurance` checks `faceWithinCredit` in code: the insurance face amount must be no more than the credit advanced. A clause that the classifier places in this row but fails the check falls back to `other_addon`.

### 9.2 Decision table (`path.js`)

Draft, dated 2026-12-04, not independently reviewed. The rows apply in order; the first match decides.

| Order | Situation | Test applied |
|---|---|---|
| 1 | Product is commercial, pawn, mortgage, card, line of credit, or tax-refund discounting (s. 347(8)) | Out of scope |
| 2 | Signed before 2025-01-01, not renewed since | Compare the effective rate with the former 60% limit. At or under it, payments under it fall outside the 35% test. Above it, the 35% test applies. 14% payday test does not apply. |
| 3 | Signed before 2025-01-01, renewed on or after 2025-01-01 | Insufficient information (renewals not modelled) |
| 4 | Any payday condition unknown | Insufficient information, naming each unknown condition |
| 5 | Payday loan meeting every condition | Cost of borrowing within 14% of the credit advanced, leaving out provincially authorized default charges and a dishonoured-instrument charge up to $20 |
| 6 | A payday condition failed, or other consumer instalment credit | 35% APR test (section 7) |

Payday conditions (all must hold for row 5): the credit is $1,500 or less; the term is 62 days or less; the lender is licensed or specifically authorized by the province; the province is designated; the lender is not an excluded financial institution.

Default charges come from the dated province table. Ontario: 2.5% per month, simple, not compounded. A province without a verified row returns insufficient information and names the province (requirement 2.14).

Each row of this table and of 9.1 has at least one test (requirement 5.3).

## 10. Reader

### 10.1 Number finder (`find.js`)

Patterns cover: currency amounts (`$1,234.56`, `1234 dollars`), percentages (`35%`, `35 per cent`), counts (`78 payments`), durations (`14 days`, `62-day`), and dates in ISO and written forms (`March 1, 2027`, `2027-03-01`, `01/03/2027`). Each match returns `{ text, value, start, end, kind }`, where `text === pasted.slice(start, end)`. Matches never overlap; the longer match wins.

Numeric-looking dates such as `03/04/2027` are kept with kind `ambiguous_date`. Requirement 3.12 applies.

### 10.2 Context and embedding (`model.js`)

- Context: up to 8 words to the left and 8 to the right of the match. Other matches in the window are replaced by the token `[NUM]`.
- Embedding: `Xenova/all-MiniLM-L6-v2`, quantized ONNX, mean pooling and L2 normalization, 384 dimensions. Loaded with `env.allowLocalModels = true`, `env.allowRemoteModels = false`, `env.localModelPath` under the Pages base path, and `env.backends.onnx.wasm.wasmPaths` pointing at the local WASM files.
- Head: a softmax layer `z = W e + b`, with one row of `W` per role. Trained offline by `tools/train_head.py` on labelled snippets from the training split. Weights are stored in `models/head.json`.

### 10.3 Temperature, threshold and calibration

- Temperature `T > 0` divides the logits: `p = softmax(z / T)`. `T` is fitted once on the validation split by minimizing the negative log-likelihood. Confidence is `max_r p_r`.
- Threshold `tau`: the lowest threshold whose auto-fill precision on the validation split is at least 0.95, chosen to maximize the share of auto-filled fields. Until tuning, the code uses `tau = 0.90` as a provisional value. `tau` is frozen before the test split is scored (requirement 5.6).
- Abstention rate: the share of numbers below `tau`.
- Reliability table: confidence bins against observed accuracy on the test split, with expected calibration error.

The head labels roles such as `advance_amount`, `payment_amount`, `payment_count`, `term_length`, `stated_rate`, `funding_date`, `first_payment_date`, `payment_date_list`, `charge_amount`, `charge_percent`, `deposit_amount`, `balloon_amount`, and `not_relevant`. The rule baseline uses the same role names.

### 10.4 Rule baseline and the rules-win gate (`rules.js`)

Keyword rules score each number by the words in its context (for example, "per payment" or "each payment" for `payment_amount`, "deducted" or "fee" for `charge_amount`). The rule baseline is always available.

Gate (requirement 3.9): on the validation split, compare per-role F1 for the rules and for the model. If the rules score at least as well overall, the rules label numbers and the model keeps only charge sorting. Charge sorting is evaluated against its own keyword baseline in `clauses.js`. The shipped configuration is whichever side passes the gate. Both are evaluated, so one AI capability always ships.

### 10.5 Clause library and charge sorting (`clauses.js`)

Clause patterns are keyword and number patterns for sentences such as "Loan protection plan, $4 per payment", "set-up fee deducted from the advance", "official fee", and "required savings balance". Each pattern names one charge row. Charge sorting uses the model when the gate allows; otherwise it uses the patterns alone. A sentence that matches no pattern becomes an `other_addon` charge with the state "unclassified" and a question for the user.

### 10.6 Questions and answers

Every field below threshold, every ambiguous date, and every unclassified charge is a question. Answers set `source: "typed"` and `state: "confirmed"`. Once the user answers, the field is used in calculations in place of the model label (requirement 3.13).

## 11. Privacy design

- **Network.** The page has a meta-tag content-security policy:

  ```
  default-src 'self';
  script-src 'self' 'wasm-unsafe-eval';
  connect-src 'self';
  worker-src 'self' blob:;
  img-src 'self' data: blob:;
  style-src 'self';
  object-src 'none';
  base-uri 'self';
  ```

  `wasm-unsafe-eval` is needed for the ONNX runtime. `worker-src blob:` may be needed by Transformers.js. The headless-browser check (task 19.2) confirms that each directive is necessary and that nothing else is granted.
- **Model.** Local files only, with remote model loading disabled (requirement 3.14).
- **Fonts and scripts.** No third-party fonts, scripts, analytics or embeds.
- **Storage.** No `localStorage`, `IndexedDB`, cookies or `Cache` entries for user data. The service worker caches only the app's own files, which the e2e check verifies by reading the cache keys.
- **Logging.** The app logs no loan text. Error messages name the field, not the value.
- **Printing.** The report masks detected personal names and account-number-like runs (7 or more digits, or a labelled account field) unless the user turns masking off. Masking is best effort. The report states how many items it masked and says that unmasked names may remain.
- **Offline.** The service worker precaches every app file and the model files. The "Offline ready" badge shows after precache completes.

## 12. User interface

- `index.html` holds the form, the highlighted text panel and the results area. `styles.css` sets the palette (Penn Blue `#011F5B`, Penn Red `#990000`, white) and keeps the contrast at WCAG AA.
- Order of the results: plain-language line (cash received, total repaid), then the statutory APR panel and the all-in cost panel, then the unresolved questions. The unresolved list stays short by design, since only unresolved items appear there.
- Each result carries the label "unconfirmed" until every field it depends on is accepted (requirement 4.10).
- Optional add-ons appear as toggles. Each toggle shows the APR and cost with and without the charge.
- Comparison: a two-column table for two offers, with cash received, all-in cost, and both rates.
- Mobile: one column below the mobile breakpoint, no horizontal scrolling. Every control has a visible label and a keyboard focus state.
- The grid runs in `src/ui/worker.js`. The page posts the offer and receives progress messages and the final grid result.

## 13. Testing strategy

| Layer | Tool | What it checks |
|---|---|---|
| Unit | `node --test tests/*.test.js` | Each engine, legal and reader module on hand-made cases; one test per row of 9.1 and 9.2 (requirement 5.3) |
| Golden vectors | `tests/golden.test.js` reading `tests/golden_vectors.json` | Every golden APR within 1e-4 percentage points; every verdict label |
| Property | `tests/properties.test.js`, seeded generator (mulberry32), 400 cases total | Section 14 |
| Reference | `tools/apr_reference.py` (standard library only) | Reproduces the golden vectors; CI runs it on every push |
| End to end | `tests/e2e/`, headless Chrome | Network log with no request off-origin (4.13, 5.9); offline reload (4.14); keyboard-only path; axe scan with no violations at WCAG AA |
| Classifier | `tools/evaluate.py` | Per-role precision, recall and F1, reliability, abstention, complete-offer accuracy, failure cases, against the rule baseline. Runs on the held-out test split once |
| Field | Manual | Cold start on iOS and Android, recorded with device and date |

The golden vector file contains the 30 vectors from the concept, with the fields `id`, `received`, `payments`, `timing`, `apr`, `verdict`, and for G29 the list of rates. Vectors with a non-verdict status (G29 "multiple") check the status and rate list, not a verdict.

The engine evidence workflow (`.github/workflows/engine-evidence.yml`) runs on every push: `node --test`, the golden check with the JavaScript engine, and `python3 tools/apr_reference.py` against the same file. Both results are public.

## 14. Correctness properties

Each property is checked by a seeded property test unless marked otherwise.

- **P1 Round trip.** For a generated rate `i`, and payments built to be unrounded and equal to the present value of the advance at `i`, the solver returns an APR equal to `1200 * expm1(u/12)` within `1e-9` percentage points. (1.2, 1.3, 1.7)
- **P2 Sign.** For a single-sign-change schedule, the statutory APR is negative exactly when total payments are below cash received. (1.4)
- **P3 Monotonicity.** For a single-sign-change schedule, raising any payment does not lower the APR, and raising cash received does not raise it. (1.2)
- **P4 Single-root bound.** For any schedule with one sign change in `a_k`, the scan returns at most one root. (1.4, 1.5)
- **P5 Multiple roots.** Whenever the scan returns two or more roots, the verdict is "no single verdict" and the reported rates are exactly the non-negative roots. (1.5)
- **P6 Verdict boundary.** For any APR `A` the verdict is "at the limit, not above it" if and only if `|A - 35| <= 1e-9`. The word "illegal" never appears in any output string. (1.12, 1.13, 2.16)
- **P7 Display precision.** A value within 0.01 of 35 is displayed with four decimals; any other value with two. (1.14)
- **P8 Grid consistency.** The grid label "above 35% under every assumption" holds if and only if every scenario label is "above". The lowest APR across scenarios is the minimum of the scenario APRs. (4.4, 4.5)
- **P9 Charge placement.** Every charge is assigned to exactly one row, and a `lender_insurance` row with a face amount above the credit advanced is never placed in the excluded group. (2.1, 2.4)
- **P10 Offsets.** For any text, each match satisfies `text === pasted.slice(start, end)`, and no two matches overlap. (3.1)
- **P11 No invented numbers.** Every number displayed in a result or a report occurs as a found span or as a typed value in the offer. (3.6)
- **P12 Schedule.** Monthly payment dates keep the funding day of month, clamped to the month end; dates are strictly increasing; the count equals `paymentCount`. Clamping is applied to the funding day each month, so a short month does not shift later months. (section 5)
- **P13 Actual/actual.** For an interval inside one calendar year `y`, `t` equals days divided by the length of `y`. For an interval spanning a leap year, the leap-year days are divided by 366. (1.8)
- **P14 Payday unknowns.** If the payday conditions contain `k` unknowns, the output lists exactly those `k` conditions and returns "insufficient information". (2.9)
- **P15 Cost identity.** All-in cost equals total repayments minus cash received, including any taken add-on, for every generated offer. (1.15)
- **P16 Bracket validity.** After bisection, the sign of `g` at the two ends of each final bracket differs, or one end is zero. (1.7)

## 15. Open items for review

- Legal: the decision table (section 9.2) and the charge table (section 9.1) need review by a lawyer and an actuary. Until then both are labelled "not independently reviewed" (requirement 2.15). The pre-2025 rule in row 2 is a draft reading of the transition.
- Province table: the default-charge table needs a dated source per province. Ontario is the only row planned.
- "Several negative rates" wording and the report for multiple roots with no non-negative root (section 6.4) are assumptions.
- The cap of four unclassified charges (section 8.1) is an assumption chosen to keep the grid within the time budget.
- Grid start date: the window starts on the stated funding date. A different reference date would change the scenario set.
- Tangent roots, and roots closer together than the scan spacing, are not detected by the sign scan (section 6.3).
- Performance budget: 10 seconds for the full grid is a target until task 14.2 measures it.
- Deadline: none was given. The task order puts the engine and the reader before the UI and the evidence.
- The `tau = 0.90` threshold is provisional until tuned on the validation split.
