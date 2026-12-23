// Initial pilot: standalone mowing only. This returns a receipt COPY hint,
// not approval, customer identity, card consent, scheduling or payment readiness.
const cents = n => typeof n === 'number' && Number.isFinite(n) && n >= 0 && Number.isSafeInteger(Math.round(n * 100)) && Math.abs(n * 100 - Math.round(n * 100)) < 1e-6 ? Math.round(n * 100) : null;
export function nativeReviewEligible(env, rec, q, stored, currentPriceList) {
  if (env?.NATIVE_ESTIMATE_HANDOFF !== 'true' || stored !== true || rec?.kind !== 'quote' || rec.botCheck !== 'passed' || rec.priceCheck !== 'ok' || rec.local !== true || !/^V9P[0-9][A-Z][0-9]$/.test(String(rec.contact?.postal || '').replace(/\s/g, '')) || !rec.contact?.address || !/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(rec.contact?.email || '')) return false;
  if (!['Start of the season (mid-March)', 'As soon as possible', 'Within the next month'].includes(rec.contact.timing)) return false;
  if (!currentPriceList || rec.priceList !== currentPriceList || q?.priceList !== currentPriceList || rec.visit || q.visit || !Array.isArray(rec.siteVisit) || rec.siteVisit.length || !Array.isArray(rec.quickCheck) || rec.quickCheck.length || !Array.isArray(rec.outsideArea) || rec.outsideArea.length) return false;
  if (!Array.isArray(rec.lines) || rec.lines.length !== 1 || !Array.isArray(q.lines) || q.lines.length !== 1) return false;
  const [l] = rec.lines, [raw] = q.lines;
  if (!l || !raw || l.id !== 'mow' || raw?.id !== 'mow' || l.kind !== 'priced' || raw.kind !== 'priced' || l.per !== 'visit' || !['1w', '2w'].includes(l.freq) || raw.freq !== l.freq || l.times !== 1 || raw.times !== 1 || !Number.isSafeInteger(l.q) || l.q < 1 || raw.q !== l.q || l.answersNeed || raw.needsMeasurement === true) return false;
  const price = cents(l.price), shown = cents(raw.price), first = cents(l.firstCutExtra ?? 0), shownFirst = cents(raw.firstCutExtra ?? 0);
  if (price === null || price <= 0 || shown !== price || first === null || shownFirst !== first) return false;
  const b = rec.billing, e = rec.estimateCheck;
  if (!Array.isArray(rec.adjustments) || rec.adjustments.length || e?.adjustmentLines !== 0 || cents(b?.oneTime?.subtotal) !== 0 || cents(b?.oneTime?.total) !== 0 || cents(b?.perVisit?.subtotal) !== price || cents(b?.firstVisitExtra?.subtotal) !== first) return false;
  const vg = cents(b?.perVisit?.gst), fg = cents(b?.firstVisitExtra?.gst), vt = cents(b?.perVisit?.total), ft = cents(b?.firstVisitExtra?.total), es = cents(e?.subtotal), eg = cents(e?.gst), et = cents(e?.total);
  return [vg, fg, vt, ft, es, eg, et].every(x => x !== null) && vt === price + vg && ft === first + fg && es === price + first && et === es + eg;
}

// The published form uses this explicit timing label. Never reserve a slot for it,
// including a stale or contradictory direct POST. Existing holds are not canceled here.
export const pricingOnly = timing => typeof timing === 'string' && timing.trim() === 'Just getting prices for now';
