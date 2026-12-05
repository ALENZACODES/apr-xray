# Next frozen test (round 4 set): protocol

Status: not run. No excerpts or labels have been collected yet, and no scores exist for this set.

## What it tests

The reader the app ships after round 8, through the same extraction and calculation path the app uses:

1. The conservative default with the model available (what the app runs).
2. The conservative default with the model unavailable (the app's real fallback).
3. Structured rules alone, with their semantic metadata kept when verdicts are rebuilt.

The old hybrid rows are reported for continuity only.

## Steps

1. Collect about 40 fresh public loan-offer excerpts from publishers not used in any earlier set. Aim for at least 20 Canadian instalment examples. Report other jurisdictions and unsupported or incomplete offers separately.
2. Save them as `eval/external-v4/offers.jsonl` (`{"id", "publisher", "url", "retrieved", "text"}` per line).
3. Label every number in `eval/external-v4/ground-truth.jsonl` (`{"id", "spans": [{"start", "end", "text", "role"}]}`). Also record, per charge, whether the offer says it is included, excluded or both, how it is paid, its timing, any percentage basis, net proceeds, and the final calculation inputs.
4. Commit both files before anything else. The harness refuses `freeze4` and `test4` unless both files are committed and unchanged.
5. Freeze the reader: `node eval/run_hybrid.mjs freeze4`, then commit `eval/external-v4/frozen.json`.
6. Run once: `node eval/run_hybrid.mjs test4`. It refuses to start if any frozen file changed. Results go to `eval/external-v4/results/`.
7. Publish every failure, abstention and exclusion, whatever the numbers are.

## Targets (reported against actual counts, not claimed in advance)

- At least 95% of accepted labels right.
- Fewer than 20% of offers with a wrong automatic money-changing input.
- At least 70% of numbers settled without a question.

A small set meeting a target is evidence, not proof for all loan offers. The labels are the builder's.

## Also measure the model's current job

For numbers left as suggestions: how often the model's suggestion is right, and how often it suggests a wrong money-changing role.
