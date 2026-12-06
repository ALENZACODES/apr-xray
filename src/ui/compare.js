// Side-by-side comparison. The table leaves unclassified add-ons out; headline figures may include them.
import { money } from './compute.js';
import { confirmationStatus, CONFLICT_STATUS, FEE_CONFLICT_STATUS } from './confirm.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export function reviewStatusText(offer) {
  const st = confirmationStatus(offer);
  if (st === 'conflicts') return `${CONFLICT_STATUS}. ${FEE_CONFLICT_STATUS}.`;
  if (st === 'conflict') return `${CONFLICT_STATUS}.`;
  if (st === 'fee-conflict') return `${FEE_CONFLICT_STATUS}.`;
  if (st === 'confirmed') return 'Confirmed by you.';
  return 'Provisional.';
}

export function comparisonHtml(a, b) {
  const row = (label, fa, fb) => `<tr><th scope="row">${label}</th><td class="num">${fa}</td><td class="num">${fb}</td></tr>`;
  const apr = (r) => {
    const fmt = r.fmt || ((v) => String(v));
    return (r.point?.out?.aprs || []).map(fmt).join(', ') + (r.point?.in ? ` to ${r.point.in.aprs.map(fmt).join(', ')}` : '');
  };
  const cost = (o) => o.result?.scenarios?.without?.cost;
  const d = cost(a) - cost(b);
  const line = d > 0
    ? `Add-ons left out: Offer B costs ${money(d)} less to borrow than Offer A.`
    : d < 0
      ? `Add-ons left out: Offer A costs ${money(-d)} less to borrow than Offer B.`
      : 'Add-ons left out: both cost the same to borrow.';
  const withCost = (o) => (o.result?.scenarios?.with ? o.result.scenarios.with.cost : o.result?.scenarios?.without?.cost);
  const showWith = !!(a.result?.scenarios?.with || b.result?.scenarios?.with);
  const withLine = showWith
    ? `<p class="plain" data-testid="compare-with">With add-ons included: Offer A costs ${money(withCost(a))}; Offer B costs ${money(withCost(b))}.</p>`
    : '';
  return `<h3>Side by side (add-ons left out)</h3><div class="wide"><table><thead><tr><th scope="col"></th><th scope="col" class="num">Offer A</th><th scope="col" class="num">Offer B</th></tr></thead><tbody>${row('Cash in hand (add-ons left out)', money(a.result.scenarios.without.cash), money(b.result.scenarios.without.cash))}${row('Total repaid (add-ons left out)', money(a.result.scenarios.without.repaid), money(b.result.scenarios.without.repaid))}${row('All-in cost (add-ons left out)', money(cost(a)), money(cost(b)))}${row('Statutory APR estimate', apr(a.result), apr(b.result))}${row('35% check', esc(a.result.gridText || ''), esc(b.result.gridText || ''))}${row('Review status', esc(reviewStatusText(a)), esc(reviewStatusText(b)))}</tbody></table></div><p class="plain" data-testid="compare-line">${line}</p>${withLine}<p class="fine" data-testid="compare-basis">The headline borrowing cost on an offer includes unclassified add-ons when that offer has them. This comparison leaves those add-ons out.</p>`;
}
