type Listing = { slug: string; priceHalalas: number };
export type Bag = Record<string, number>;
export type Device = { items: Bag; saved: string[] };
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
