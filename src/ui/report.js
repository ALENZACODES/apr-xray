// Builds the printable audit report (its length depends on the offer and print settings). Every value is tied to its source text.
import { maskPersonal } from './mask.js';
import { money } from './compute.js';
import { ROLE_LABEL } from '../reader/roles.js';
import { CHARGE_RULES } from '../legal/charges.js';
import { REVIEW_STATUS } from '../legal/sources.js';
import { SETTLEMENTS } from './extract.js';
import { reviewItems, isReviewed, chargeKey, confirmationStatus, CONFLICT_STATUS, FEE_CONFLICT_STATUS, scopedVerdict } from './confirm.js';
import { checkStatedTotals } from './extract.js';

const SETTLE = Object.fromEntries(SETTLEMENTS);

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export function buildReport(offers, { mask = true, includeText = false, date = new Date() } = {}) {
  const m = (s) => (mask ? maskPersonal(s) : s);
  let h = `<h1>APR X-Ray audit report</h1><p>Prepared ${date.toLocaleDateString('en-CA')} in the browser. Estimate and general information, not legal or financial advice. ${esc(REVIEW_STATUS)}</p>`;
  for (const o of offers) {
    if (!o.result?.ready) continue;
    const r = o.result;
    h += `<h2>Offer ${o.id}</h2>`;
    const status = confirmationStatus(o);
    const conflictRows = status === 'conflict' || status === 'conflicts' ? checkStatedTotals(o.input, o.fields?.stated || {}).filter((t) => !t.ok) : [];
    if (conflictRows.length) {
      h += `<p><strong>Confirmation status: ${CONFLICT_STATUS}.</strong> The user kept figures that do not match the offer: ${conflictRows.map((t) => `stated ${t.kind === 'repay' ? 'total repayment' : t.kind === 'cost' ? 'cost of borrowing' : 'cash received'} ${esc(money(t.stated))}, figures give ${esc(money(t.calculated))}`).join('; ')}.</p>`;
    }
    if (status === 'fee-conflict' || status === 'conflicts') {
      const bits = (o.input.charges || []).filter((c) => c.textSays === 'conflict').map((c) => {
        const quotes = (c.assertions || []).filter((a) => a.relation === 'included' || a.relation === 'excluded' || a.relation === 'paid_separately' || a.relation === 'deducted_from_advance' || a.relation === 'financed_into_principal').map((a) => `“${esc(m(a.quote))}”`).join(' and ');
        return `${esc(m(c.name || 'charge'))}: ${quotes || 'the offer both includes and excludes this fee'}; interpretation used: ${esc(SETTLE[c.settlement] || c.settlement || 'not chosen')}`;
      });
      h += `<p><strong>Confirmation status: ${FEE_CONFLICT_STATUS}.</strong> ${bits.join(' ')}</p>`;
    }
    if (!conflictRows.length && status !== 'fee-conflict' && status !== 'conflicts') {
      h += r.provisional
        ? `<p><strong>Confirmation status: Provisional.</strong> The figures for Offer ${o.id} had not been confirmed when this report was prepared.</p>`
        : `<p><strong>Confirmation status: Confirmed by you.</strong> The user ticked the loan amount, the payment schedule and each charge as checked against the offer. That records a review; it does not independently verify the reading, and it is not a legal certification.</p>`;
    }
    h += `<p><strong>Funding assumptions:</strong> headline figures use days divided by 365 with funding on ${esc(o.input.fundingStart)}${o.input.frequency === 'single' ? ` and one payment ${esc(String(o.input.termDays))} days later` : ''}. The range also tests ${o.input.frequency === 'single' ? 'actual/actual' : 'equal periods and actual/actual'} and every funding date for the next 365 days.</p>`;
    if (includeText) h += `<p><strong>Offer text${mask ? ' (personal details the masker recognized are hidden)' : ' (included as entered)'}:</strong> ${esc(m(o.text))}</p>`;
    else h += `<p>Offer text was left out of this report.</p>`;
    const items = reviewItems(o);
    const checked = (key) => { const it = items.find((x) => x.key === key); return it ? (isReviewed(o, it) ? 'Yes' : 'No') : 'n/a'; };
    h += `<table><thead><tr><th>Field</th><th>Value</th><th>Where it came from</th><th>Checked against the offer</th></tr></thead><tbody>`;
    for (const [k, label] of [['advance', ROLE_LABEL.advance], ['payment', ROLE_LABEL.payment], ['count', ROLE_LABEL.count], ['frequency', 'Frequency']]) {
      const f = o.fields[k];
      const src = f?.span ? `"${esc(m(f.span.text))}" at character ${f.span.start}${f.derivedFrom ? `, calculated from ${esc(f.derivedFrom)}` : ''}${f.span.confirmed ? ', confirmed by the user' : f.span.source === 'structured' ? ", matched the offer's wording" : f.span.source === 'agree' ? ', the model and the keyword rules agree' : f.span.source === 'model' ? ', model suggestion' : ', keyword rules'}` : f?.typed ? 'Typed by the user' : 'Read from wording';
      h += `<tr><td>${esc(label)}</td><td>${esc(k === 'frequency' ? o.input.frequency : k === 'count' ? o.input[k] : money(o.input[k]))}</td><td>${src}</td><td>${checked(k === 'advance' ? 'advance' : 'schedule')}</td></tr>`;
    }
    h += `</tbody></table>`;
    const inside = o.fields?.included || [];
    if (inside.length) h += `<p><strong>Already inside the repayment (not added again):</strong> ${inside.map((c) => `${esc(m(c.name || 'cost'))} ${money(c.amount)}, which the offer says is included in ${esc(c.inside)}`).join('; ')}. This is a charge the offer places inside its payments, not a stated total cost of borrowing.</p>`;
    if (r.charges.lines.length) {
      h += `<table><thead><tr><th>Charge</th><th>Amount</th><th>Category</th><th>How it is paid</th><th>Placement</th><th>Checked against the offer</th><th>Basis</th></tr></thead><tbody>`;
      for (const l of r.charges.lines) {
        const rule = CHARGE_RULES[l.c.kind];
        const treat = l.c.kind === 'addon' ? (l.c.required === true ? ' Marked required by the user.' : l.c.required === false ? ' Marked optional by the user.' : ' Not known whether required.') : '';
        h += `<tr><td>${esc(m(l.c.name || ''))}${l.c.manual ? ' (added by the user)' : ''}</td><td>${money(l.c.amount)}${l.c.timing === 'per_payment' ? ' per payment' : ' up front'}${l.c.amountType === 'percentage' ? ` (stated as ${l.c.percent}%; the user said it is charged on ${l.c.basis === 'advance' ? 'the amount borrowed' : l.c.basis === 'payment' ? 'each payment' : 'a dollar amount they entered'})` : ''}</td><td>${esc(rule.label)}</td><td>${esc(SETTLE[l.c.settlement || 'unknown'] || 'Not sure yet')}${!l.c.settlement || l.c.settlement === 'unknown' ? ' (the estimate assumes up-front charges are taken off the advance and per-payment charges are added to each payment)' : ''}</td><td>${esc(l.placement)}.${treat}</td><td>${checked(chargeKey(l.c, (o.input.charges || []).indexOf(l.c)))}</td><td>${esc(rule.why)} <a href="${rule.source.url}">${esc(rule.source.title)}</a></td></tr>`;
      }
      h += `</tbody></table>`;
    }
    const sc = r.scenarios;
    if (sc.with) {
      h += `<table><thead><tr><th></th><th>Unclassified add-ons left out</th><th>With ${esc(m(sc.toggleNames.join(', ')))}</th></tr></thead><tbody>`;
      h += `<tr><td>Cash in hand</td><td>${money(sc.without.cash)}</td><td>${money(sc.with.cash)}</td></tr><tr><td>Total repaid</td><td>${money(sc.without.repaid)}</td><td>${money(sc.with.repaid)}</td></tr><tr><td>All-in cost of borrowing</td><td>${money(sc.without.cost)}</td><td>${money(sc.with.cost)}</td></tr></tbody></table>`;
    } else {
      h += `<p><strong>Cash in hand:</strong> ${money(sc.without.cash)}. <strong>Total repaid:</strong> ${money(sc.without.repaid)}. <strong>All-in cost of borrowing:</strong> ${money(sc.without.cost)}.</p>`;
    }
    h += `<p><strong>Statutory APR estimate:</strong> ${r.point.out.aprs.map(r.fmt).join(', ')}${r.point.in ? ` with the unclassified add-ons left out, ${r.point.in.aprs.map(r.fmt).join(', ')} with them in` : ''} (days divided by 365, funded ${o.input.fundingStart}). Range over ${r.grid.count} tested scenarios: ${r.grid.min != null ? `${r.fmt(r.grid.min)} to ${r.fmt(r.grid.max)}` : 'n/a'}. Grid result: ${esc(scopedVerdict(o, r.gridText))}${/\.$/.test(scopedVerdict(o, r.gridText)) ? '' : '.'}</p>`;
    h += `<p><strong>Method:</strong> cash flows with the credit advanced (${money(r.charges.aprOffer.received)}) at time 0 and each payment at its time in years; the effective annual rate i solves the equation of value; APR = 12 × ((1 + i)^(1/12) − 1). Grid: equal periods; days ÷ 365 and actual/actual for every funding date from ${o.input.fundingStart} for 365 days; each unclassified add-on in and out.</p>`;
    h += `<p><strong>Which borrowing-cost rule may apply:</strong> ${esc(r.legal.reason)}${r.legal.missing.length ? ` Missing: ${esc(r.legal.missing.join('; '))}.` : ''} Sources: ${r.legal.sources.map((s) => `<a href="${s.url}">${esc(s.title)}</a>`).join('; ')}.</p>`;
    if (r.payday) {
      const pd = r.payday.with
        ? `$${r.payday.without.per100.toFixed(2)} to $${r.payday.with.per100.toFixed(2)} per $100 advanced (unclassified add-ons out and in) against a limit of $14`
        : `$${r.payday.per100.toFixed(2)} per $100 advanced against a limit of $14`;
      const base = r.payday.cashInHand != null && r.payday.advanceUsed != null && r.payday.cashInHand !== r.payday.advanceUsed
        ? ` The test uses the amount advanced (${money(r.payday.advanceUsed)}), not cash received (${money(r.payday.cashInHand)}).`
        : '';
      h += `<p><strong>Payday cost test:</strong> ${pd}.${base} Simple annualization: ${(r.payday.simpleAnnualized * 100).toFixed(2)}% (not an actuarial APR).</p>`;
    }
    if (r.threshold?.out != null) {
      const tIn = r.threshold.in != null ? ` With the unclassified add-ons counted as charges for the credit, the base instalment at 35% would be ${money(r.threshold.baseInstalment.in)}.` : '';
      const baseNote = r.threshold.aprPerPaymentExtra > 0 ? ` That is a base instalment of ${money(r.threshold.baseInstalment.out)} before ${money(r.threshold.aprPerPaymentExtra)} of per-payment charges counted as interest.` : '';
      h += `<p><strong>35% payment line</strong> (under ${esc(r.threshold.assumptions)}): a ${esc(r.threshold.basis)} of ${money(r.threshold.out)} would price at 35% APR on these terms.${baseNote}${tIn}</p>`;
    }
  }
  h += `<p>Made with APR X-Ray, https://alenza.dev/apr-xray/</p>`;
  return h;
}
