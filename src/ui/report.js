// Builds the one-page printable audit report. Every value is tied to its source text.
import { maskPersonal } from './mask.js';
import { money } from './compute.js';
import { ROLE_LABEL } from '../reader/roles.js';
import { CHARGE_RULES } from '../legal/charges.js';
import { REVIEW_STATUS } from '../legal/sources.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export function buildReport(offers, { mask = true, includeText = false, date = new Date() } = {}) {
  const m = (s) => (mask ? maskPersonal(s) : s);
  let h = `<h1>APR X-Ray audit report</h1><p>Prepared ${date.toLocaleDateString('en-CA')} in the browser. Estimate and general information, not legal or financial advice. ${esc(REVIEW_STATUS)}</p>`;
  for (const o of offers) {
    if (!o.result?.ready) continue;
    const r = o.result;
    if (r.provisional) h += `<p><strong>Provisional.</strong> The figures for Offer ${o.id} had not been confirmed when this report was prepared.</p>`;
    h += `<h2>Offer ${o.id}</h2>`;
    if (includeText) h += `<p><strong>Offer text${mask ? ' (personal details the masker recognized are hidden)' : ' (included as entered)'}:</strong> ${esc(m(o.text))}</p>`;
    else h += `<p>Offer text was left out of this report.</p>`;
    h += `<table><thead><tr><th>Field</th><th>Value</th><th>Where it came from</th></tr></thead><tbody>`;
    for (const [k, label] of [['advance', ROLE_LABEL.advance], ['payment', ROLE_LABEL.payment], ['count', ROLE_LABEL.count], ['frequency', 'Frequency']]) {
      const f = o.fields[k];
      const src = f?.span ? `"${esc(m(f.span.text))}" at character ${f.span.start}${f.derivedFrom ? `, calculated from ${esc(f.derivedFrom)}` : ''}${f.span.confirmed ? ', confirmed by the user' : f.span.source === 'model' ? `, model confidence ${(f.span.confidence * 100).toFixed(0)}%` : ', keyword rules'}` : f?.typed ? 'Typed by the user' : 'Read from wording';
      h += `<tr><td>${esc(label)}</td><td>${esc(k === 'frequency' ? o.input.frequency : k === 'count' ? o.input[k] : money(o.input[k]))}</td><td>${src}</td></tr>`;
    }
    h += `</tbody></table>`;
    if (r.charges.lines.length) {
      h += `<table><thead><tr><th>Charge</th><th>Amount</th><th>Category</th><th>Placement</th><th>Basis</th></tr></thead><tbody>`;
      for (const l of r.charges.lines) {
        const rule = CHARGE_RULES[l.c.kind];
        h += `<tr><td>${esc(l.c.name || '')}</td><td>${money(l.c.amount)}${l.c.timing === 'per_payment' ? ' per payment' : ' up front'}</td><td>${esc(rule.label)}</td><td>${esc(l.placement)}</td><td>${esc(rule.why)} <a href="${rule.source.url}">${esc(rule.source.title)}</a></td></tr>`;
      }
      h += `</tbody></table>`;
    }
    h += `<p><strong>Cash in hand:</strong> ${money(r.cashInHand)}. <strong>Total repaid:</strong> ${money(r.repaid.without)}${r.repaid.with != null ? ` (${money(r.repaid.with)} with the unclassified add-ons)` : ''}. <strong>All-in cost of borrowing:</strong> ${money(r.allInCost.without)}${r.allInCost.with != null ? ` (${money(r.allInCost.with)} with them)` : ''}.</p>`;
    h += `<p><strong>Statutory APR estimate:</strong> ${r.point.out.aprs.map(r.fmt).join(', ')}${r.point.in ? ` with the unclassified add-ons left out, ${r.point.in.aprs.map(r.fmt).join(', ')} with them in` : ''} (days divided by 365, funded ${o.input.fundingStart}). Range over ${r.grid.count} tested scenarios: ${r.grid.min != null ? `${r.fmt(r.grid.min)} to ${r.fmt(r.grid.max)}` : 'n/a'}. Grid result: ${esc(r.gridText)}.</p>`;
    h += `<p><strong>Method:</strong> cash flows with the credit advanced (${money(r.charges.aprOffer.received)}) at time 0 and each payment at its time in years; the effective annual rate i solves the equation of value; APR = 12 × ((1 + i)^(1/12) − 1). Grid: equal periods; days ÷ 365 and actual/actual for every funding date from ${o.input.fundingStart} for 365 days; each unclassified add-on in and out.</p>`;
    h += `<p><strong>Which test applies:</strong> ${esc(r.legal.reason)}${r.legal.missing.length ? ` Missing: ${esc(r.legal.missing.join('; '))}.` : ''} Sources: ${r.legal.sources.map((s) => `<a href="${s.url}">${esc(s.title)}</a>`).join('; ')}.</p>`;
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
      const tIn = r.threshold.in != null ? `, or ${money(r.threshold.in)} with the unclassified add-ons counted` : '';
      h += `<p><strong>35% payment line</strong> (under ${esc(r.threshold.assumptions)}): a payment of ${money(r.threshold.out)}${tIn} would price at 35% APR on these terms.</p>`;
    }
  }
  h += `<p>Made with APR X-Ray, https://alenza.dev/apr-xray/</p>`;
  return h;
}
