import type { DemoTab } from "../../lib/demo-contract.ts";

export type ProductSelection = { source: DemoTab; ids: ReadonlySet<string> };

export function selectedVendorProducts(selection: ProductSelection | null, source: DemoTab | null) {
  const ids = new Set<string>();
  if (source?.id !== "products" || selection?.source !== source) return ids;
  for (const row of source.items) {
    if (selection.ids.has(row.id)) ids.add(row.id);
  }
  return ids;
}

export function toggleVendorProducts(selection: ProductSelection | null, source: DemoTab,
  targets: readonly string[], checked: boolean): ProductSelection | null {
  if (source.id !== "products") return null;
  const ids = selectedVendorProducts(selection, source);
  const authorized = new Set(source.items.map(row => row.id));
  for (const id of targets) {
    if (!checked) ids.delete(id);
    else if (authorized.has(id)) ids.add(id);
  }
  return ids.size ? { source, ids } : null;
}
