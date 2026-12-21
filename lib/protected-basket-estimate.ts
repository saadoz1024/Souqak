export type EstimateLine = { slug: string; quantity: number; merchantId: string };

async function merchantEstimate(
  merchantId: string, revision: string, scope: string, selected: EstimateLine[], signal: AbortSignal,
): Promise<number | null> {
  const response = await fetch("/api/local-cart/estimate", {
    method: "POST",
    credentials: "same-origin",
    cache: "no-store",
    headers: { "Content-Type": "application/json", "X-Souqak-Cart-Scope": scope },
    body: JSON.stringify({ merchantId, basketRevision: revision }),
    signal,
  });
  if (!response.ok) return null;
  const estimate = await response.json();
  if (estimate?.revision !== revision || !Array.isArray(estimate.items) ||
    estimate.shippingHalalas !== null || estimate.taxHalalas !== null || estimate.finalTotalHalalas !== null) {
    return null;
  }

  let subtotal = 0;
  for (const { slug, quantity } of selected) {
    const matches = estimate.items.filter((item: { slug?: string } | null) => item?.slug === slug);
    const [item] = matches;
    if (matches.length !== 1 || item.quantity !== quantity ||
      (item.status !== "current" && item.status !== "repriced") ||
      !Number.isSafeInteger(item.lineHalalas) || item.lineHalalas < 0) return null;
    subtotal += item.lineHalalas;
  }
  return Number.isSafeInteger(subtotal) ? subtotal : null;
}

export async function readProtectedEstimate(revision: string, scope: string, lines: EstimateLine[], signal: AbortSignal) {
  if (!lines.length) return null;
  const byMerchant = new Map<string, EstimateLine[]>();
  for (const line of lines) {
    const group = byMerchant.get(line.merchantId);
    if (group) group.push(line);
    else byMerchant.set(line.merchantId, [line]);
  }
  const amounts = await Promise.all(Array.from(byMerchant, ([merchantId, selected]) =>
    merchantEstimate(merchantId, revision, scope, selected, signal)));
  let subtotal = 0;
  for (const amount of amounts) {
    if (amount === null) return null;
    subtotal += amount;
  }
  return Number.isSafeInteger(subtotal) ? subtotal : null;
}
