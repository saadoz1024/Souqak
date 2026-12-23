type Listing = { slug: string; priceHalalas: number };
export type Bag = Record<string, number>;
export type Device = { items: Bag; saved: string[] };
// A browser can lose access to an item without a device storage event.
// Return the original snapshot when every item is still eligible.
export function visibleDevice(data: Device, products: Listing[]): Device {
  const eligible = new Set(products.map((product) => product.slug));
  const visible = (slug: string) => eligible.has(slug);
  if (Object.keys(data.items).every(visible) && data.saved.every(visible))
    return data;
  return {
    items: Object.fromEntries(
      Object.entries(data.items).filter(([slug]) => visible(slug)),
    ),
    saved: data.saved.filter(visible),
  };
}
export function restore(raw: string, products: Listing[]): Device {
  const data = JSON.parse(raw);
  if (
    !data ||
    !Array.isArray(data.saved) ||
    !data.items ||
    typeof data.items !== "object" ||
    Array.isArray(data.items)
  )
    throw new Error("Invalid basket");
  const items: Bag = {};
  const saved: string[] = [];
  for (const { slug } of products) {
    const n = data.items[slug];
    if (Number.isInteger(n) && n > 0 && n <= 99) items[slug] = n;
    if (data.saved.includes(slug)) saved.push(slug);
  }
  return { items, saved };
}
/** What lies in the device's basket although the list does not have it, by slug. */
export function hiddenItems(raw: string | null, products: Listing[]): Bag {
  const listed = new Set(products.map(({ slug }) => slug));
  return Object.fromEntries(Object.entries(raw ? JSON.parse(raw).items as Bag : {})
    .filter(([slug, n]) => !listed.has(slug) && Number.isInteger(n) && n > 0 && n <= 99));
}
export function change(items: Bag, slug: string, qty: number): Bag {
  const next = { ...items };
  if (qty > 0 && Number.isInteger(qty)) next[slug] = Math.min(qty, 99);
  else delete next[slug];
  return next;
}
export function total(items: Bag, products: Listing[]) {
  return products.reduce(
    (sum, p) => sum + (items[p.slug] ?? 0) * p.priceHalalas,
    0,
  );
}
