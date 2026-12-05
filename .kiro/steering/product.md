# Product: APR X-Ray

A private borrowing-cost auditor for Canadian consumer loan offers. A person pastes the text of an
instalment or payday loan offer. The app finds every number, labels it, asks about anything it is
unsure of, then reports two things kept apart:

1. An estimate of the Criminal Code annual percentage rate (section 347, 35% APR ceiling since
   January 1, 2025), computed actuarially from dated cash flows.
2. The all-in cost of borrowing in dollars, including optional add-ons the borrower takes.

Rules that never bend:
- The model never writes a number. Every figure is a highlighted span of the user's text or typed by the user.
- Results are an estimate and information, not advice. No verdict ever says "illegal".
- Loan text never leaves the browser. No network request leaves the site origin.
- Exactly 35% (within 1e-9 percentage points) reads "at the limit, not above it".
- Unknown payday conditions return "insufficient information" and name the missing condition.
- Out of scope: commercial, pawn, mortgage, credit card, line of credit, tax-refund discounting (s.347(8)).
- English only. Consumer instalment and payday offers only.
