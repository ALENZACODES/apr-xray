// From confirmed fields to the two figures. Pure code, testable in Node.
import { evaluate, formatApr, paymentForApr, LIMIT } from '../engine/apr.js';
import { runGrid } from '../engine/grid.js';
import { applyCharges } from '../legal/charges.js';
import { legalPath, paydayTest } from '../legal/path.js';
import { addDays, isIsoDate } from '../engine/dates.js';
import { resolveCharge } from './extract.js';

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

export function validateInput(input = {}) {
  const errors = [];
  const num = (v) => typeof v === 'number' && Number.isFinite(v);
  if (input.advance != null && input.advance !== '') {
    if (!num(input.advance) || input.advance <= 0) errors.push('Amount advanced must be a positive number');
  }
  if (input.payment != null && input.payment !== '') {
    if (!num(input.payment) || input.payment <= 0) errors.push('Payment amount must be a positive number');
  }
  if (input.count != null && input.count !== '') {
    if (!Number.isInteger(input.count) || input.count <= 0) errors.push('Number of payments must be a whole number greater than zero');
  }
  if (input.fundingStart != null && input.fundingStart !== '') {
    if (!isIsoDate(input.fundingStart)) errors.push('Funding date is not a valid calendar date');
  }
  if (input.frequency === 'single') {
    if (input.count != null && input.count !== '' && input.count !== 1) {
      errors.push('A single-payment schedule must have exactly one payment');
    }
    if (input.termDays != null && input.termDays !== '') {
      if (!Number.isInteger(input.termDays) || input.termDays <= 0) {
        errors.push('Days until the payment is due must be a whole number greater than zero');
      }
    }
  }
  if (input.count > 1000) errors.push('More than 1,000 payments is outside what the app models');
  if (input.unsupported?.length && input.shapeOk !== true) {
    errors.push(`Not calculated: the offer mentions ${input.unsupported.join(' and ')}, which this calculator does not model. If every payment is the same and the rate is fixed, say so in the loan-shape question`);
  }
  let upfront = 0;
  for (const raw of input.charges || []) {
    const name = raw.name ? ` (${raw.name})` : '';
    if (raw.settlement === 'financed_into_principal') {
      errors.push(`Insufficient information: the ${raw.name || 'charge'} is added to the loan balance, and the figures entered cannot show whether the payments already cover it. Enter the payments the lender quotes with the fee included and mark the fee as already included in the payments`);
      continue;
    }
    if (raw.settlement === 'contingent') continue;
    if (raw.timing === 'unresolved') {
      errors.push(`Say when the ${raw.name || 'charge'} is paid. Its timing does not match the payment schedule, so it is not counted as one charge or with each payment until you choose`);
    }
    if (raw.amountType === 'percentage') {
      if (!(raw.percent >= 0 && raw.percent <= 100)) { errors.push(`A percentage charge must be between 0% and 100%${name}`); continue; }
      if (!raw.basis || raw.basis === 'unknown') { errors.push(`Say what the ${raw.percent}% charge is a percentage of${name}`); continue; }
      if (raw.basis === 'dollar' && !(raw.dollarAmount >= 0)) { errors.push(`Enter the dollar amount of the ${raw.percent}% charge${name}`); continue; }
    }
    const c = resolveCharge(raw, input);
    if (c.timing !== 'per_payment' && c.timing !== 'unresolved' && c.amount > 0 && c.settlement !== 'included_in_payments') upfront += c.amount;
    if (c.amount == null || c.amount === '' || (typeof c.amount === 'number' && Number.isNaN(c.amount))) {
      errors.push(`Enter an amount for each charge${name}`);
    } else if (!num(c.amount) || c.amount < 0) {
      errors.push(`Charge amounts cannot be negative${name}`);
    }
  }
  if (input.advance > 0 && upfront >= input.advance) errors.push('Up-front charges are as large as the amount advanced, so no cash would be left; check the figures');
  return errors;
}

export function compute(input) {
  const missing = [];
  if (!(input.advance > 0)) missing.push('Amount advanced');
  if (!(input.payment > 0)) missing.push('Payment amount');
  if (!(input.count > 0)) missing.push('Number of payments');
  if (!input.frequency) missing.push('How often payments are made');
  if (input.frequency === 'single' && !(input.termDays > 0)) missing.push('Days until the payment is due');
  const errors = validateInput(input);
  if (errors.length) return { ready: false, missing, errors, invalid: true, provisional: true };
  if (missing.length) return { ready: false, missing, provisional: input.confirmed !== true };
  if (!isIsoDate(input.fundingStart)) {
    return { ready: false, missing: ['Funding date'], errors: input.fundingStart ? ['Funding date is not a valid calendar date'] : [], invalid: !!input.fundingStart, provisional: true };
  }

  const ch = applyCharges({ advance: input.advance, payment: input.payment, count: input.count, frequency: input.frequency, charges: (input.charges || []).map((c) => resolveCharge(c, input)) });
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
  const toggleUpfront = ch.toggles.reduce((a, t) => a + toggleUp(t), 0);
  const repaidWithout = ch.totalRepaid - togglePer * input.count;
  // cashInHand already nets uncertain up-front add-ons; add them back for the "without" cost.
  const cashWithoutUpfrontToggles = ch.cashInHand + toggleUpfront;
  const costNoToggles = repaidWithout - cashWithoutUpfrontToggles - ch.unusableDeposit;
  const hasToggleCost = togglePer > 0 || toggleUpfront > 0;
  const costWith = hasToggleCost ? ch.allInCost : null;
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
  // The 35% line is solved on the payment counted for the APR: the base instalment plus any
  // per-payment charges counted as interest (and, for "in", the unclassified per-payment add-ons).
  // Per-payment charges left out of the APR (lender's-risk insurance, optional add-ons) are not in it.
  const aprPerPaymentExtra = base.payments[0].amount - input.payment;
  const outLine = paymentForApr(lineOffer(false), LIMIT);
  const inLine = ch.toggles.length ? paymentForApr(lineOffer(true), LIMIT) : null;
  const threshold = {
    out: outLine,
    in: inLine,
    baseInstalment: {
      out: outLine == null ? null : outLine - aprPerPaymentExtra,
      in: inLine == null ? null : inLine - aprPerPaymentExtra - togglePer,
    },
    aprPerPaymentExtra,
    basis: aprPerPaymentExtra > 0
      ? 'total payment counted for the APR (the base instalment plus per-payment charges counted as interest)'
      : 'base instalment (no per-payment charges are counted for the APR)',
    assumptions: `days divided by 365, funded ${fundingStart}`,
    target: LIMIT,
  };
  // Two internally consistent scenarios, so cash, repayment and cost are never mixed across them.
  const scenarios = {
    without: { cash: cashWithoutUpfrontToggles, repaid: repaidWithout, cost: costNoToggles, apr: pointOut },
    with: hasToggleCost ? { cash: ch.cashInHand, repaid: ch.totalRepaid, cost: ch.allInCost, apr: pointIn } : null,
    toggleNames: ch.toggles.map((t) => t.name),
  };
  return {
    ready: true,
    provisional: input.confirmed !== true,
    charges: ch,
    cashInHand: ch.cashInHand,
    cash: { without: cashWithoutUpfrontToggles, with: toggleUpfront > 0 ? ch.cashInHand : null },
    scenarios,
    repaid: { without: repaidWithout, with: hasPer ? ch.totalRepaid : null },
    allInCost: { without: costNoToggles, with: hasToggleCost ? ch.allInCost : null },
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
