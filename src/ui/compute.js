// From confirmed fields to the two figures. Pure code, testable in Node.
import { evaluate, formatApr } from '../engine/apr.js';
import { runGrid } from '../engine/grid.js';
import { applyCharges } from '../legal/charges.js';
import { legalPath, paydayTest } from '../legal/path.js';
import { addDays } from '../engine/dates.js';

const PERIOD_DAYS = { weekly: 7, biweekly: 14, semimonthly: 365 / 24, monthly: 365 / 12 };

export const money = (v) => (v == null ? '?' : v.toLocaleString('en-CA', { style: 'currency', currency: 'CAD', minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 }));

export const GRID_TEXT = {
  above_all: 'Above 35% under every assumption tested',
  below_all: 'Not above 35% under any assumption tested',
  at_limit: 'Within numerical tolerance of 35%; indeterminate',
  depends: 'Depends on the assumptions',
  multiple: 'No single verdict: more than one rate fits these cash flows',
  insufficient: 'Insufficient information',
};

/**
 * input: {advance, payment, count, frequency, termDays, product, assumeNew, conditions, charges, fundingStart}
 * Returns null when a core field is missing, with the list of what is missing.
 */
export function compute(input) {
  const missing = [];
  if (!(input.advance > 0)) missing.push('Amount advanced');
  if (!(input.payment > 0)) missing.push('Payment amount');
  if (!(input.count > 0)) missing.push('Number of payments');
  if (!input.frequency) missing.push('How often payments are made');
  if (input.frequency === 'single' && !(input.termDays > 0)) missing.push('Days until the payment is due');
  if (missing.length) return { ready: false, missing };

  const ch = applyCharges({ advance: input.advance, payment: input.payment, count: input.count, frequency: input.frequency, charges: input.charges || [] });
  const single = input.frequency === 'single';
  const base = { ...ch.aprOffer, ...(single ? { days: input.termDays } : {}) };
  const fundingStart = input.fundingStart;
  const point = (toggleOn) => {
    const extra = toggleOn ? ch.toggles.reduce((a, t) => a + t.perPayment, 0) : 0;
    const o = { ...base, payments: [{ count: input.count, amount: base.payments[0].amount + extra }], convention: 'days365', funded: fundingStart };
    return evaluate(o);
  };
  const pointOut = point(false);
  const pointIn = ch.toggles.length ? point(true) : null;
  const grid = runGrid(base, { fundingStart, toggles: ch.toggles, conventions: single ? ['days365', 'actual'] : ['equal', 'days365', 'actual'] });
  const termDays = single ? input.termDays : Math.round(input.count * PERIOD_DAYS[input.frequency]);
  const togglePer = ch.toggles.reduce((a, t) => a + t.perPayment, 0);
  const repaidWithout = ch.totalRepaid - togglePer * input.count;
  const legal = legalPath({ product: input.product, assumeNew: input.assumeNew !== false, signedBefore2025: input.assumeNew === false ? true : null, advance: input.advance, termDays, conditions: input.conditions || {} });
  const costNoToggles = repaidWithout - ch.cashInHand - ch.unusableDeposit;
  const payday = input.product === 'payday' ? paydayTest(ch.aprOffer.received, ch.totalRepaid - ch.aprOffer.received - togglePer * input.count, termDays) : null;
  const lastDate = single ? addDays(fundingStart, input.termDays) : null;
  return {
    ready: true,
    charges: ch,
    cashInHand: ch.cashInHand,
    repaid: { without: repaidWithout, with: ch.toggles.length ? ch.totalRepaid : null },
    allInCost: { without: costNoToggles, with: ch.toggles.length ? ch.allInCost : null },
    toggles: ch.toggles,
    point: { out: pointOut, in: pointIn },
    grid,
    gridText: GRID_TEXT[grid.verdict] + (grid.verdict === 'depends' && grid.dependsOn?.length ? `: ${grid.dependsOn.join(', ')}` : ''),
    legal,
    payday,
    termDays,
    lastDate,
    fmt: formatApr,
  };
}
