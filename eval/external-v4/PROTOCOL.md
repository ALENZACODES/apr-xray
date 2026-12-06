# Next frozen test (round 4 set): protocol

Status: not run. No excerpts have been collected for this set. The scorer keeps expected financial inputs independent of the parser under test, and it rejects an empty result, a mismatched payment schedule, a reused charge, and a percentage fee that has lost its basis. A fresh set of about 40 public excerpts is the next collection step. This file does not report a result from that set.

## What it tests

The reader the app ships, through the same extraction and calculation path the app uses:

1. The conservative default with the model available (what the app runs).
2. The conservative default with the model unavailable (the app's real fallback).
3. Settlement and financial outcomes against canonical inputs, not against a second pass of the parser.

Role accuracy and coverage are diagnostics. They do not decide whether a fee was counted twice or left out.

## Labels

Save excerpts as `eval/external-v4/offers.jsonl` (`{"id", "publisher", "url", "retrieved", "text", "jurisdiction"}` per line). Aim for at least 20 Canadian instalment examples. Record other jurisdictions, and unsupported or incomplete offers, separately.

Save labels as `eval/external-v4/ground-truth.jsonl`, one object per line:

- `disposition` on every record: `calculate` (a correct automatic result), `clarify` (the offer must be left as a question), or `abstain` (the offer must not be calculated). `expected.abstain: true` or a non-empty `expected.unsupported` also counts as `abstain`. A record with no disposition stays in the financial denominator and cannot pass.
- `spans`: `{"start", "end", "text", "role"}` for every number. This is the role diagnostic only.
- `expected`, for each supported offer the fixed-payment model can calculate:
  - `advance`, `payment`, `count`, `frequency`
  - `charges`: `{"name", "amount", "settlement", "timing", "kind"}`. A percentage charge also keeps `amountType: "percentage"`, `percent`, `basis`, and `dollarAmount` when the basis is a dollar figure the label already states. Dropping those fields makes the reference invalid.
  - `conflicts`: `{"kind": "fee", "name"}` when the source disagrees with itself about a fee. Charges are matched one-to-one by name or source span.
  - `abstain: true` or `unsupported` when the offer should not be calculated
- Do not leave settlement, timing or the final inputs for `extractFields` to rediscover. The reference borrowing cost is `compute()` on these inputs.

`eval/financial.js` builds that reference and is part of the freeze list. It does not import the parser. The harness scores the model-available path and the fallback, and it includes the structured baseline for comparison. A safe clarification is reported separately from a correct automatic calculation. Equal dollar totals do not make a weekly schedule pass as a monthly one. An empty candidate does not pass.

## Steps

1. Collect the excerpts and write both jsonl files. Do not inspect model output while labelling.
2. Commit both files before anything else. The harness refuses `freeze4` and `test4` unless both files are committed and unchanged.
3. Freeze the reader, the financial scorer, and the label hashes: `node eval/run_hybrid.mjs freeze4`, then commit `eval/external-v4/frozen.json`. The manifest hashes the reader files, `eval/financial.js`, the excerpt file, the label file, and each excerpt together with its ground-truth record.
4. Run once: `node eval/run_hybrid.mjs test4`. It refuses to start if any frozen file changed. Results go to `eval/external-v4/results/`.
5. Publish every failure, abstention and exclusion, with the severity of each financial miss (wrong settlement, wrong borrowing cost, omitted or duplicated charge, dropped conflict).

## Targets (reported against actual counts, not claimed in advance)

- Financial outcomes: settlement, net cash and borrowing cost match the canonical inputs on the supported offers.
- At least 95% of accepted role labels right (diagnostic).
- Fewer than 20% of offers with a wrong automatic money-changing role (diagnostic).
- At least 70% of numbers settled without a question (diagnostic).

A small set meeting a target is evidence, not proof for all loan offers. The labels are the builder's.

## Also measure the model's current job

For numbers left as suggestions, report the model suggestion and the keyword suggestion separately: how often each is right, and how often it suggests a wrong money-changing role. The model does not do the arithmetic and does not override explicit source wording.

## Hook already covered by unit tests

`tests/r9.test.js` checks the reference on "A $200 administration fee, including tax, is paid at signing" (borrowing cost $400, settlement paid separately) and checks that a candidate which drops a fee conflict or marks the fee included fails `scoreOutcome` against those inputs. `tests/financial-scorer.test.js` checks that an empty candidate, a weekly schedule with the same dollar totals, a reused fee, and a percentage fee with no basis do not pass. That is not a substitute for the fresh set.
