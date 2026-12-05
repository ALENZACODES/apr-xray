# Next frozen test (round 4 set): protocol

Status: not run. No excerpts have been collected for this set. The scorer now keeps expected financial inputs independent of the parser under test. A fresh set of about 40 public excerpts is the next collection step, not part of the repair that added this hook.

## What it tests

The reader the app ships, through the same extraction and calculation path the app uses:

1. The conservative default with the model available (what the app runs).
2. The conservative default with the model unavailable (the app's real fallback).
3. Settlement and financial outcomes against canonical inputs, not against a second pass of the parser.

Role accuracy and coverage are diagnostics. They do not decide whether a fee was counted twice or left out.

## Labels

Save excerpts as `eval/external-v4/offers.jsonl` (`{"id", "publisher", "url", "retrieved", "text", "jurisdiction"}` per line). Aim for at least 20 Canadian instalment examples. Record other jurisdictions, and unsupported or incomplete offers, separately.

Save labels as `eval/external-v4/ground-truth.jsonl`, one object per line:

- `spans`: `{"start", "end", "text", "role"}` for every number. This is the role diagnostic only.
- `expected`, for each supported offer the fixed-payment model can calculate:
  - `advance`, `payment`, `count`, `frequency`
  - `charges`: `{"name", "amount", "settlement", "timing", "kind", "basis"}` when a charge is a percentage
  - `conflicts`: `{"kind": "fee", "name"}` when the source both includes and excludes a fee, or otherwise disagrees with itself
  - `abstain: true` or `unsupported` when the offer should not be calculated
- Do not leave settlement, timing or the final inputs for `extractFields` to rediscover. The reference borrowing cost is `compute()` on these inputs.

`eval/financial.js` builds that reference. It does not import the parser.

## Steps

1. Collect the excerpts and write both jsonl files. Do not inspect model output while labelling.
2. Commit both files before anything else. The harness refuses `freeze4` and `test4` unless both files are committed and unchanged.
3. Freeze the reader and the label hashes: `node eval/run_hybrid.mjs freeze4`, then commit `eval/external-v4/frozen.json`. The manifest hashes the reader files, the excerpt file, the label file, and each excerpt together with its ground-truth record.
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

`tests/r9.test.js` checks the reference on "A $200 administration fee, including tax, is paid at signing" (borrowing cost $400, settlement paid separately) and checks that a candidate which drops a fee conflict or marks the fee included fails `scoreOutcome` against those inputs. That is not a substitute for the fresh set.
