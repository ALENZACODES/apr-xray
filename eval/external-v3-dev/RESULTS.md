# Round 3 set rerun as development data for the round 7 default

Generated 2026-12-05 by `node eval/run_hybrid.mjs dev3`. This is **not a test**. The round 7 conservative default was chosen after seeing the round 3 results, and its reader fixes were written from the round 3 failure categories (percentage fees, net proceeds, ranges, totals). The frozen round 3 results in `eval/external-v3/RESULTS.md` are unchanged and remain the only test of the reader that was frozen for that set. Labels are mine (the builder's).

34 offers, 19 publishers, 183 numbers found, 140 tagged loan terms. Verdicts use a fixed funding date of December 5, 2026, the date this harness has always used.

| Reader | Label accuracy (all numbers, including ones left for the user) | Labels accepted automatically | Accepted labels that are right | Incorrect accepted labels | Offers with at least one wrong automatic money-changing label (6 roles) | Offers with any incorrect accepted label (all roles) | Offers with every number accepted and right | Questions across the set | Wrong 35% verdicts |
|---|---|---|---|---|---|---|---|---|---|
| Keyword rules | 119/183, 65.0% | 183/183, 100.0% | 65.0% | 64 | 25 of 34 | 27 of 34 | 7 of 34 | 0 | 1 of 6 (reference has 15); 0 without a reference verdict |
| Original AI model | 101/183, 55.2% | 126/183, 68.9% | 65.1% | 44 | 22 of 34 | 25 of 34 | 2 of 34 | 57 | 0 of 2 (reference has 15); 1 without a reference verdict |
| Structured rules alone | 149/183, 81.4% | 143/183, 78.1% | 93.0% | 10 | 3 of 34 | 5 of 34 | 11 of 34 | 40 | 0 of 10 (reference has 15); 0 without a reference verdict |
| Old hybrid with the AI model off (not the app's fallback) | 155/183, 84.7% | 157/183, 85.8% | 82.8% | 27 | 14 of 34 | 16 of 34 | 9 of 34 | 26 | 0 of 5 (reference has 15); 1 without a reference verdict |
| Round 3 hybrid (frozen policy, current reader code) | 151/183, 82.5% | 141/183, 77.0% | 88.7% | 16 | 8 of 34 | 10 of 34 | 6 of 34 | 42 | 0 of 7 (reference has 15); 3 without a reference verdict |
| Conservative default with the model (what the app runs) | 150/183, 82.0% | 148/183, 80.9% | 92.6% | 11 | 4 of 34 | 6 of 34 | 12 of 34 | 35 | 0 of 10 (reference has 15); 0 without a reference verdict |
| Conservative default with the model unavailable (the app's fallback) | 155/183, 84.7% | 148/183, 80.9% | 92.6% | 11 | 4 of 34 | 6 of 34 | 12 of 34 | 35 | 0 of 10 (reference has 15); 0 without a reference verdict |

"Structured rules alone" accepts every number its wording rules settle and nothing else. The round 7 default runs the same structured rules through the app's real path (document checks, charge settlement and categories); numbers no reader calls a money-changing term are kept out of the calculation, and the rest are left as suggestions for the user. A suggestion the user accepts is not counted here.

Round 8 changes to this harness: the fallback row is the app's real path with the model unavailable (the conservative default with no model), and the old "hybrid with the AI model off" row is kept only for comparison with earlier rounds. The structured comparator now keeps its semantic metadata when verdicts are rebuilt. In round 8 the fallback was changed to ask about any dollar figure no explicit wording settles instead of keeping it out silently; that change was made while looking at this set, so the fallback row is development data too.

Suggestions left for the user by the default with the model available: 35; the suggested role matches my label for 13; 22 suggest a wrong money-changing role.
