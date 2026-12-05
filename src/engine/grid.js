/**
 * Sensitivity grid over time conventions, funding dates and optional charges.
 * Pure functions, no DOM access.
 *
 * A scenario is one combination of:
 * - a time convention (equal periods once, then days365 and actual for each
 *   funding date in the window),
 * - a funding date (dated conventions only),
 * - an on or off state for each toggle. A per-payment toggle adds its amount to
 *   every payment when it is on. An up-front toggle reduces the credit advanced
 *   when it is on (counted as interest).
 *
 * min and max are APR fractions (0.4744 means 47.44%).
 */

import { buildFlows, solveRates, ratesFromRoots, verdictFor, PERIODS_PER_YEAR } from './apr.js';
import { addDays } from './dates.js';

const MAX_TOGGLES = 4;
const DATED = ['days365', 'actual'];

/**
 * Run every scenario for an offer and give the grid verdict.
 *
 * Verdicts:
 * - above_all: every scenario is above 35%
 * - below_all: no scenario is above 35%, and at least one is below
 * - at_limit: every scenario is exactly at 35%
 * - depends: some scenarios are above 35% and some are not. dependsOn names
 *   the assumptions that change the side of 35% (time convention, funding
 *   date, or a toggle name).
 * - multiple: some scenario has several roots, so there is no single verdict
 * - insufficient: more than four toggles, a scenario with no rate, or a
 *   scenario that cannot be built
 *
 * @param {object} offer see buildFlows; frequency and payments are used, funded is replaced per scenario
 * @param {object} opts
 * @param {string} opts.fundingStart ISO date, start of the funding window
 * @param {number} [opts.days=365] number of funding dates in the window
 * @param {string[]} [opts.conventions=['equal','days365','actual']]
 * @param {{name: string, perPayment: number}[]} [opts.toggles=[]]
 * @returns {object} {verdict, count, min, max, minScenario, maxScenario, dependsOn?, reason?, charges?}
 */
export function runGrid(offer, opts = {}) {
  const {
    fundingStart,
    days = 365,
    conventions = ['equal', 'days365', 'actual'],
    toggles = [],
  } = opts;

  if (toggles.length > MAX_TOGGLES) {
    return {
      verdict: 'insufficient',
      reason: `more than ${MAX_TOGGLES} unclassified charges`,
      charges: toggles.map((t) => t.name),
      count: 0,
      min: null,
      max: null,
      minScenario: null,
      maxScenario: null,
    };
  }
  if (offer.flows || offer.dated_payments) {
    throw new Error('runGrid: explicit dates or cash flows cannot be shifted by funding date');
  }
  for (const t of toggles) {
    if (!Number.isFinite(t.perPayment) && !Number.isFinite(t.upfront)) {
      throw new Error(`runGrid: toggle ${t.name} needs a numeric perPayment or upfront amount`);
    }
  }
  const dated = conventions.filter((c) => c !== 'equal');
  for (const c of dated) {
    if (!DATED.includes(c)) throw new Error(`runGrid: unknown convention ${c}`);
  }
  if (dated.length > 0 && !fundingStart) throw new Error('runGrid: fundingStart is required for dated conventions');

  // Equal periods apply only to regular schedules, and only once.
  const jobs = [];
  if (conventions.includes('equal') && PERIODS_PER_YEAR[offer.frequency]) {
    jobs.push({ convention: 'equal', funded: null });
  }
  for (const conv of dated) {
    for (let i = 0; i < days; i++) jobs.push({ convention: conv, funded: addDays(fundingStart, i) });
  }

  const toggleCount = toggles.length;
  const stateCount = 1 << toggleCount;
  const hints = new Map(); // toggle state -> last single root in u, used as a warm start
  const scenarios = [];

  for (const job of jobs) {
    const base = buildFlows({ ...offer, convention: job.convention, funded: job.funded ?? offer.funded });
    for (let bits = 0; bits < stateCount; bits++) {
      let extraPay = 0, extraUp = 0;
      const on = [];
      for (let j = 0; j < toggleCount; j++) {
        if (bits & (1 << j)) {
          extraPay += toggles[j].perPayment || 0;
          extraUp += toggles[j].upfront || 0;
          on.push(toggles[j].name);
        }
      }
      // Index 0 is the advance. Counting an up-front add-on as interest reduces it.
      // Each later flow is a payment, so raising the payment lowers its (already negative) amount.
      const flows = (extraPay === 0 && extraUp === 0) ? base : base.map((f, k) => {
        if (k === 0) return extraUp ? { amount: f.amount - extraUp, t: f.t } : f;
        return extraPay ? { amount: f.amount - extraPay, t: f.t } : f;
      });
      const us = solveRates(flows, hints.get(bits));
      const r = ratesFromRoots(us);
      if (r.status === 'single') hints.set(bits, us[0]);
      scenarios.push({
        convention: job.convention,
        funded: job.funded,
        bits,
        toggles: on,
        status: r.status,
        aprs: r.aprs,
        verdict: verdictFor(r),
      });
    }
  }

  return summarise(scenarios, toggles.map((t) => t.name), dated);
}

/** Combine the scenario results into the grid verdict and range. */
function summarise(scenarios, toggleNames, dated) {
  let min = null;
  let max = null;
  for (const s of scenarios) {
    for (const apr of s.aprs) {
      if (min === null || apr < min.apr) min = { apr, s };
      if (max === null || apr > max.apr) max = { apr, s };
    }
  }
  const describe = (x) => (x ? { convention: x.s.convention, funded: x.s.funded, toggles: x.s.toggles, apr: x.apr } : null);
  const base = {
    count: scenarios.length,
    min: min ? min.apr : null,
    max: max ? max.apr : null,
    minScenario: describe(min),
    maxScenario: describe(max),
  };

  const labels = scenarios.map((s) => s.verdict);
  if (labels.includes('multiple')) return { ...base, verdict: 'multiple' };
  if (labels.includes('no_rate')) {
    return { ...base, verdict: 'insufficient', reason: 'some scenario has no rate' };
  }

  const aboveCount = labels.filter((l) => l === 'above').length;
  if (aboveCount === labels.length) return { ...base, verdict: 'above_all' };
  if (aboveCount === 0) {
    const allAtLimit = labels.every((l) => l === 'at_limit');
    return { ...base, verdict: allAtLimit ? 'at_limit' : 'below_all' };
  }
  return { ...base, verdict: 'depends', dependsOn: dependsOn(scenarios, toggleNames, dated) };
}

/**
 * Names of the assumptions that change the side of 35% (above, or not above).
 *
 * An assumption is named when two scenarios differ only in that assumption and
 * fall on different sides:
 * - a toggle name: the same convention and funding date, with the toggle on
 *   in one scenario and off in the other.
 * - "funding date": two funding dates in the same convention and toggle state.
 * - "time convention": the same toggle state where the equal-periods side
 *   differs from a dated side that is the same for every funding date, or
 *   where days365 and actual differ on the same funding date.
 *
 * @returns {string[]}
 */
function dependsOn(scenarios, toggleNames, dated) {
  const side = (s) => (s.verdict === 'above' ? 'above' : 'not_above');
  const index = new Map();
  for (const s of scenarios) index.set(`${s.convention}|${s.funded}|${s.bits}`, s);
  const names = [];

  toggleNames.forEach((name, j) => {
    const bit = 1 << j;
    const flips = scenarios.some((s) => {
      if (s.bits & bit) return false;
      const partner = index.get(`${s.convention}|${s.funded}|${s.bits | bit}`);
      return partner !== undefined && side(partner) !== side(s);
    });
    if (flips) names.push(name);
  });

  let dateFlips = false;
  let conventionFlips = false;
  const states = new Set(scenarios.map((s) => s.bits));
  for (const bits of states) {
    for (const conv of dated) {
      const sides = new Set(scenarios.filter((s) => s.convention === conv && s.bits === bits).map(side));
      if (sides.size > 1) dateFlips = true;
    }
    const eq = scenarios.find((s) => s.convention === 'equal' && s.bits === bits);
    const datedSides = new Set(scenarios.filter((s) => s.convention !== 'equal' && s.bits === bits).map(side));
    if (eq && datedSides.size === 1 && !datedSides.has(side(eq))) conventionFlips = true;
  }
  for (const s of scenarios) {
    if (s.convention !== 'days365') continue;
    const other = index.get(`actual|${s.funded}|${s.bits}`);
    if (other && side(other) !== side(s)) conventionFlips = true;
  }

  return [
    ...(conventionFlips ? ['time convention'] : []),
    ...(dateFlips ? ['funding date'] : []),
    ...names,
  ];
}
