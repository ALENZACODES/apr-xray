// From confirmed fields to the two figures. Pure code, testable in Node.
import { evaluate, formatApr, paymentForApr, LIMIT } from '../engine/apr.js';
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

function togglePay(t) { return t.perPayment || 0; }
function toggleUp(t) { return t.upfront || 0; }

/**
 * input: {advance, payment, count, frequency, termDays, product, assumeNew, conditions, charges, fundingStart, confirmed}
 * Returns null when a core field is missing, with the list of what is missing.
 */
export function compute(input) {
  const missing = [];
  if (!(input.advance > 0)) missing.push('Amount advanced');
  if (!(input.payment > 0)) missing.push('Payment amount');
  if (!(input.count > 0)) missing.push('Number of payments');
  if (!input.frequency) missing.push('How often payments are made');
  if (input.frequency === 'single' && !(input.termDays > 0)) missing.push('Days until the payment is due');
  if (missing.length) return { ready: false, missing, provisional: input.confirmed !== true };

  const ch = applyCharges({ advance: input.advance, payment: input.payment, count: input.count, frequency: input.frequency, charges: input.charges || [] });
  const single = input.frequency === 'single';
  const base = { ...ch.aprOffer, ...(single ? { days: input.termDays } : {}) };
  const fundingStart = input.fundingStart;
  const point = (toggleOn) => {
    const extraPay = toggleOn ? ch.toggles.reduce((a, t) => a + togglePay(t), 0) : 0;
    const extraUp = toggleOn ? ch.toggles.reduce((a, t) => a + toggleUp(t), 0) : 0;
    const o = {
      ...base,
      received: base.received - extraUp,
      payments: [{ count: input.count, amount: base.payments[0].amount + extraPay }],
      convention: 'days365',
      funded: fundingStart,
    };
    return evaluate(o);
  };
  const pointOut = point(false);
  const pointIn = ch.toggles.length ? point(true) : null;
  const grid = runGrid(base, { fundingStart, toggles: ch.toggles, conventions: single ? ['days365', 'actual'] : ['equal', 'days365', 'actual'] });
  const termDays = single ? input.termDays : Math.round(input.count * PERIOD_DAYS[input.frequency]);
  const hasPer = ch.toggles.some((t) => togglePay(t) > 0);
  const togglePer = ch.toggles.reduce((a, t) => a + togglePay(t), 0);
  const repaidWithout = ch.totalRepaid - togglePer * input.count;
  const costNoToggles = repaidWithout - ch.cashInHand - ch.unusableDeposit;
  const costWith = ch.toggles.length ? ch.allInCost : null;
  // Payday $14-per-$100 test uses the amount advanced (gross), not cash in hand after fees.
  const paydayAdvance = input.advance;
  let payday = null;
  if (input.product === 'payday') {
    const without = paydayTest(paydayAdvance, costNoToggles, termDays);
    const withAddons = costWith != null && costWith !== costNoToggles ? paydayTest(paydayAdvance, costWith, termDays) : null;
    payday = {
      ...without,
      without,
      with: withAddons,
      advanceUsed: paydayAdvance,
      cashInHand: ch.cashInHand,
    };
  }
  const totalCost = payday && payday.with
    ? { min: Math.min(costNoToggles, costWith), max: Math.max(costNoToggles, costWith) }
    : (input.product === 'payday' ? costNoToggles : undefined);
  const legal = legalPath({
    product: input.product,
    assumeNew: input.assumeNew !== false,
    signedBefore2025: input.assumeNew === false ? true : null,
    advance: input.advance,
    termDays,
    totalCost,
    conditions: input.conditions || {},
  });
  const lastDate = single ? addDays(fundingStart, input.termDays) : null;
  const lineOffer = (toggleOn) => {
    const extraPay = toggleOn ? ch.toggles.reduce((a, t) => a + togglePay(t), 0) : 0;
    const extraUp = toggleOn ? ch.toggles.reduce((a, t) => a + toggleUp(t), 0) : 0;
    return {
      ...base,
      received: base.received - extraUp,
      payments: [{ count: input.count, amount: base.payments[0].amount + extraPay }],
      convention: 'days365',
      funded: fundingStart,
    };
  };
  const threshold = {
    out: paymentForApr(lineOffer(false), LIMIT),
    in: ch.toggles.length ? paymentForApr(lineOffer(true), LIMIT) : null,
    assumptions: `days divided by 365, funded ${fundingStart}`,
    target: LIMIT,
  };
  return {
    ready: true,
    provisional: input.confirmed !== true,
    charges: ch,
    cashInHand: ch.cashInHand,
    repaid: { without: repaidWithout, with: hasPer ? ch.totalRepaid : null },
    allInCost: { without: costNoToggles, with: hasPer ? ch.allInCost : null },
    toggles: ch.toggles,
    point: { out: pointOut, in: pointIn },
    grid,
    gridText: GRID_TEXT[grid.verdict] + (grid.verdict === 'depends' && grid.dependsOn?.length ? `: ${grid.dependsOn.join(', ')}` : ''),
    legal,
    payday,
    threshold,
    termDays,
    lastDate,
    fmt: formatApr,
  };
}
