/**
 * Cash-flow builder, equation of value, root scan, APR conversion, verdict and
 * all-in cost. Pure functions, no DOM access.
 *
 * Conventions used throughout:
 * - Cash flows are {amount, t}. The advance is positive at t = 0 and each
 *   payment is negative. t is in years from the funding date.
 * - Rates are fractions in the engine (0.4758 means 47.58%). Display code
 *   multiplies by 100.
 * - The solver works in u = ln(1 + i), so g(u) = sum of a_k * exp(-t_k * u).
 */

import { schedule, yearFraction, addDays } from './dates.js';

/** Payments per year for each regular frequency, used by the equal-period convention. */
export const PERIODS_PER_YEAR = { weekly: 52, biweekly: 26, semimonthly: 24, monthly: 12 };

/** Criminal Code APR ceiling, as a fraction. */
export const LIMIT = 0.35;

/** Tolerance for "at the limit", as a fraction (1e-9 percentage points). */
export const LIMIT_TOL = 1e-11;

const SCAN_STEPS = 2000;
const U_MIN = Math.log(0.001);
const U_MAX = Math.log(100000);
const BISECT_WIDTH = 1e-14;
const MAX_HALVINGS = 200;
const DEDUP_TOL = 1e-12;
// Windows around a previous root, tried before a full scan. Widths are in u.
const WARM_WINDOWS = [0.02, 0.2];

/**
 * Build the dated cash-flow list for an offer.
 *
 * An offer has either a regular schedule or an explicit one:
 * - received: credit advanced, in dollars
 * - deductions: optional up-front deductions, subtracted from received
 * - payments: [{count, amount}] blocks, concatenated in order
 * - frequency: weekly, biweekly, semimonthly, monthly, or single
 * - convention: equal, days365 or actual
 * - funded: ISO funding date (required for dated conventions and single)
 * - days: payment falls this many days after funding (frequency single)
 * - dated_payments: [[isoDate, amount], ...] explicit dates (days365 or actual)
 * - flows: [[amount, t], ...] explicit cash flows, used as given
 *
 * @param {object} offer
 * @returns {{amount: number, t: number}[]}
 */
export function buildFlows(offer) {
  if (offer.flows) return offer.flows.map(([amount, t]) => ({ amount, t }));

  const advance = offer.received - (offer.deductions ?? 0);
  const flows = [{ amount: advance, t: 0 }];
  const conv = offer.convention;

  if (offer.dated_payments) {
    requireDated(conv);
    for (const [iso, amount] of offer.dated_payments) {
      flows.push({ amount: -amount, t: yearFraction(offer.funded, iso, conv) });
    }
    return flows;
  }

  const amounts = [];
  for (const block of offer.payments) {
    for (let k = 0; k < block.count; k++) amounts.push(block.amount);
  }

  if (offer.frequency === 'single') {
    requireDated(conv);
    if (amounts.length !== 1) throw new Error('buildFlows: a single payment needs exactly one payment');
    if (!Number.isInteger(offer.days) || offer.days < 0) throw new Error('buildFlows: single payment needs whole days');
    const when = addDays(offer.funded, offer.days);
    flows.push({ amount: -amounts[0], t: yearFraction(offer.funded, when, conv) });
    return flows;
  }

  if (conv === 'equal') {
    const m = PERIODS_PER_YEAR[offer.frequency];
    if (!m) throw new Error(`buildFlows: equal periods need a regular frequency, got ${offer.frequency}`);
    amounts.forEach((amount, k) => flows.push({ amount: -amount, t: (k + 1) / m }));
    return flows;
  }

  requireDated(conv);
  const dates = schedule(offer.funded, amounts.length, offer.frequency);
  amounts.forEach((amount, k) => {
    flows.push({ amount: -amount, t: yearFraction(offer.funded, dates[k], conv) });
  });
  return flows;
}

function requireDated(conv) {
  if (conv !== 'days365' && conv !== 'actual') {
    throw new Error(`buildFlows: convention ${conv} needs a regular schedule with dates`);
  }
}

/**
 * Value of the equation of value at u = ln(1 + i).
 * @param {{amount: number, t: number}[]} flows
 * @param {number} u
 * @returns {number}
 */
export function equationAt(flows, u) {
  let s = 0;
  for (let k = 0; k < flows.length; k++) s += flows[k].amount * Math.exp(-flows[k].t * u);
  return s;
}

/**
 * Halve a bracket [lo, hi] of u until its width is at most 1e-14. The sign at
 * the low end is kept, so the final bracket has g(lo) and g(hi) of opposite
 * sign, or one end is an exact zero.
 * @returns {{lo: number, hi: number}}
 */
function bisect(flows, lo, hi, gLo) {
  let halvings = 0;
  while (hi - lo > BISECT_WIDTH && halvings < MAX_HALVINGS) {
    const mid = 0.5 * (lo + hi);
    const gMid = equationAt(flows, mid);
    if (gMid === 0) return { lo: mid, hi: mid };
    if ((gMid < 0) === (gLo < 0)) {
      lo = mid;
      gLo = gMid;
    } else {
      hi = mid;
    }
    halvings++;
  }
  return { lo, hi };
}

/**
 * Scan 2000 steps across u in [ln 0.001, ln 100000] and bisect each sign change.
 * An exact zero at a scan point, or at u = 0, is returned as a zero-width bracket.
 * @returns {{lo: number, hi: number}[]} brackets sorted by u, duplicates removed
 */
export function scanBrackets(flows) {
  const found = [];
  const step = (U_MAX - U_MIN) / SCAN_STEPS;
  let prevU = U_MIN;
  let prevG = equationAt(flows, prevU);
  if (prevG === 0) found.push({ lo: prevU, hi: prevU });
  for (let j = 1; j <= SCAN_STEPS; j++) {
    const u = j === SCAN_STEPS ? U_MAX : U_MIN + j * step;
    const gu = equationAt(flows, u);
    if (gu === 0) {
      found.push({ lo: u, hi: u });
    } else if (prevG !== 0 && (prevG < 0) !== (gu < 0)) {
      found.push(bisect(flows, prevU, u, prevG));
    }
    prevU = u;
    prevG = gu;
  }
  if (equationAt(flows, 0) === 0) found.push({ lo: 0, hi: 0 });

  found.sort((a, b) => a.lo - b.lo);
  const unique = [];
  for (const br of found) {
    const last = unique[unique.length - 1];
    if (!last || Math.abs(0.5 * (br.lo + br.hi) - 0.5 * (last.lo + last.hi)) > DEDUP_TOL) unique.push(br);
  }
  return unique;
}

/**
 * Number of sign changes in the amounts, read in order of t. Zero amounts are ignored.
 * By the generalized Descartes rule of signs, this bounds the number of roots.
 * @param {{amount: number, t: number}[]} flows
 * @returns {number}
 */
export function countSignChanges(flows) {
  const nonzero = flows.filter((f) => f.amount !== 0).sort((a, b) => a.t - b.t);
  let changes = 0;
  for (let k = 1; k < nonzero.length; k++) {
    if (nonzero[k].amount * nonzero[k - 1].amount < 0) changes++;
  }
  return changes;
}

/**
 * Warm start: look for one sign change in a narrow window around a previous
 * root. When the flows have at most one sign change, that root is the only
 * one, so finding it ends the search.
 * @returns {{lo: number, hi: number} | null}
 */
function warmBracket(flows, hint) {
  for (const w of WARM_WINDOWS) {
    const lo = Math.max(U_MIN, hint - w);
    const hi = Math.min(U_MAX, hint + w);
    const gLo = equationAt(flows, lo);
    const gHi = equationAt(flows, hi);
    if (gLo !== 0 && gHi !== 0 && (gLo < 0) !== (gHi < 0)) return bisect(flows, lo, hi, gLo);
  }
  return null;
}

/**
 * Roots of the equation of value, as u = ln(1 + i) values in ascending order.
 *
 * With a hint (a root from a similar set of flows), the function first tries a
 * narrow window around the hint. That shortcut is used only when the flows have
 * at most one sign change, so the root found there is the only one. Otherwise
 * the full scan runs.
 *
 * @param {{amount: number, t: number}[]} flows
 * @param {number} [hint] previous root in u
 * @returns {number[]}
 */
export function solveRates(flows, hint) {
  if (hint !== undefined && countSignChanges(flows) <= 1) {
    const warm = warmBracket(flows, hint);
    if (warm) return [0.5 * (warm.lo + warm.hi)];
  }
  return scanBrackets(flows).map((br) => 0.5 * (br.lo + br.hi));
}

/**
 * Effective annual rate i to APR, as a fraction: 12 * ((1 + i)^(1/12) - 1).
 * Computed with expm1 and log1p for accuracy at small rates.
 * @param {number} i effective annual rate as a fraction
 * @returns {number} APR as a fraction
 */
export function aprFromEffective(i) {
  return 12 * Math.expm1(Math.log1p(i) / 12);
}

/**
 * Turn the roots in u into a rate result.
 * - none: no root, no rate
 * - single: one root, negative rates included
 * - multiple: several roots, only the non-negative ones kept, no verdict
 *
 * @param {number[]} us roots in u
 * @returns {{status: 'single'|'multiple'|'none', effective: number[], aprs: number[]}}
 */
export function ratesFromRoots(us) {
  if (us.length === 0) return { status: 'none', effective: [], aprs: [] };
  const effectiveAll = us.map((u) => Math.expm1(u));
  if (us.length === 1) {
    return { status: 'single', effective: effectiveAll, aprs: effectiveAll.map(aprFromEffective) };
  }
  const keep = us.map((u, k) => k).filter((k) => us[k] >= 0);
  const effective = keep.map((k) => effectiveAll[k]);
  return { status: 'multiple', effective, aprs: effective.map(aprFromEffective) };
}

/**
 * Solve the flows and return the rate result.
 * @param {{amount: number, t: number}[]} flows
 * @returns {{status: 'single'|'multiple'|'none', effective: number[], aprs: number[]}}
 */
export function rates(flows) {
  return ratesFromRoots(solveRates(flows));
}

/**
 * Verdict for a rate result.
 * @param {{status: string, aprs: number[]}} result
 * @returns {'above'|'below'|'at_limit'|'multiple'|'no_rate'}
 */
export function verdictFor(result) {
  if (result.status === 'none') return 'no_rate';
  if (result.status === 'multiple') return 'multiple';
  const a = result.aprs[0];
  if (Math.abs(a - LIMIT) <= LIMIT_TOL) return 'at_limit';
  return a > LIMIT ? 'above' : 'below';
}

/**
 * Build the flows, solve them and give the verdict. The all-in cost is a
 * separate field from the APR, as required.
 * @param {object} offer see buildFlows
 * @returns {{flows: {amount: number, t: number}[], status: string, aprs: number[], verdict: string, cost: number}}
 */
export function evaluate(offer) {
  const flows = buildFlows(offer);
  const r = rates(flows);
  return { flows, status: r.status, aprs: r.aprs, verdict: verdictFor(r), cost: borrowingCost(flows) };
}

/**
 * Payment amount that prices the offer at a target APR, holding the advance,
 * count, frequency, convention and funding date fixed. Returns null when a
 * single rate at the target cannot be bracketed. Assumptions are those on
 * the offer; the caller should state them.
 */
export function paymentForApr(offer, targetApr = LIMIT) {
  if (!offer?.payments?.[0] || !(offer.payments[0].count > 0)) return null;
  const ev = (amount) => {
    try {
      return evaluate({ ...offer, payments: offer.payments.map((p, i) => (i === 0 ? { ...p, amount } : p)) });
    } catch {
      return { status: 'none', aprs: [] };
    }
  };
  // Start from the offer's own payment when that already prices at or above the
  // target. Starting at the amount advanced can be so large that the solver
  // finds no rate (Offer A: 78 biweekly payments of $72 on $3,000).
  let lo = 0;
  let hi = Number(offer.payments[0].amount);
  if (!Number.isFinite(hi) || hi <= 0) hi = 1;
  let rHi = ev(hi);
  if (rHi.status !== 'single' || rHi.aprs[0] < targetApr) {
    for (let k = 0; k < 24 && (rHi.status !== 'single' || rHi.aprs[0] < targetApr); k++) {
      const next = hi * 2;
      if (next > 1e9) return null;
      const trial = ev(next);
      if (trial.status !== 'single' && rHi.status === 'single') break;
      hi = next;
      rHi = trial;
    }
  }
  if (rHi.status !== 'single' || rHi.aprs[0] < targetApr) return null;
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    const r = ev(mid);
    if (r.status !== 'single') {
      // A very small payment can have no rate. Keep the known-good high end.
      lo = mid;
      continue;
    }
    if (r.aprs[0] > targetApr + LIMIT_TOL) hi = mid;
    else lo = mid;
  }
  const amount = (lo + hi) / 2;
  const r = ev(amount);
  if (r.status !== 'single' || Math.abs(r.aprs[0] - targetApr) > 1e-5) return null;
  return amount;
}

/**
 * Format an APR fraction as a percentage string. Values within 0.0001 of
 * 0.35 (0.01 percentage points of 35) get four decimals. All others get two.
 * @param {number} apr fraction, for example 0.4758
 * @returns {string} for example "47.58%"
 */
export function formatApr(apr) {
  const pct = apr * 100;
  const digits = Math.abs(apr - LIMIT) <= 0.0001 ? 4 : 2;
  const s = pct.toFixed(digits);
  // Avoid printing "-0.00" for a value that rounds to zero.
  const text = s.startsWith('-') && Number(s) === 0 ? s.slice(1) : s;
  return `${text}%`;
}

/**
 * All-in cost in dollars: total repayments minus cash received.
 * Includes every payment in the flows, and the advance at t = 0.
 * @param {{amount: number, t: number}[]} flows
 * @returns {number}
 */
export function borrowingCost(flows) {
  let net = 0;
  for (const f of flows) net += f.amount;
  return 0 - net;
}
