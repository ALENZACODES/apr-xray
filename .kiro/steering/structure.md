# Structure

- `index.html`, `styles.css`, `sw.js` at the root.
- `src/engine/dates.js`   date helpers, payment schedules, time conventions.
- `src/engine/apr.js`     cash-flow builder, root finder, APR conversion, verdict.
- `src/engine/grid.js`    sensitivity grid over conventions, funding dates, unclassified charges.
- `src/legal/charges.js`  charge classification table.
- `src/legal/path.js`     legal decision table (transition, payday, 35% test, out of scope).
- `src/reader/find.js`    number finder with character offsets.
- `src/reader/rules.js`   keyword rule baseline labeller.
- `src/reader/model.js`   embedding classifier (browser and Node).
- `src/ui/*.js`           app wiring, report, comparison.
- `tests/*.test.js`       node:test suites. `tests/e2e/` headless Chrome checks.
