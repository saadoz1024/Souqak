import { change, restore, type Device } from "./basket.ts";
import type { Product } from "./catalog.ts";

export type Edit =
  { slug: string; delta: number } | { slug: string; saved: boolean };
export function applyEdit(previous: Device, edit: Edit): Device {
  const id = edit.slug;
  if ("saved" in edit)
    return {
      ...previous,
      saved: edit.saved
        ? Array.from(new Set([...previous.saved, id]))
        : previous.saved.filter((item) => item !== id),
    };
  return {
    ...previous,
    items: change(
      previous.items,
      id,
      edit.delta === 0 ? 0 : (previous.items[id] ?? 0) + edit.delta,
    ),
  };
}

// A navigation can discard a queued lock request. The tab keeps only opaque
// IDs across reload. A clear can cancel pending edits from any tab.
const queue = "souqak.demo.v1.pending";
const prefix = queue + ".";
const isId = (value: unknown): value is string =>
  typeof value === "string" &&
  /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(value);
export function pendingEdits(): string[] {
  try {
    const ids = JSON.parse(sessionStorage.getItem(queue) ?? "[]");
    return Array.isArray(ids) ? ids.filter(isId) : [];
  } catch {
    return [];
  }
}
export function stageEdit(edit: Edit): string | undefined {
  const id = crypto.randomUUID();
  try {
    const ids = pendingEdits();
    sessionStorage.setItem(queue, JSON.stringify([...ids, id]));
    localStorage.setItem(prefix + id, JSON.stringify(edit));
    return id;
  } catch {
    // The primary transaction can still succeed when Web Storage is full.
    retire([id]);
    return undefined;
  }
}
export function retire(ids: string[]) {
  if (!ids.length) return;
  try {
    for (const id of ids) localStorage.removeItem(prefix + id);
    const rest = pendingEdits().filter((id) => !ids.includes(id));
    if (rest.length) sessionStorage.setItem(queue, JSON.stringify(rest));
    else sessionStorage.removeItem(queue);
  } catch {
    // A committed receipt prevents replay if cleanup was interrupted.
  }
}
export function pendingForClear(quantityOnly: boolean): string[] {
  const ids: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const name = localStorage.key(i);
    if (!name?.startsWith(prefix)) continue;
    const id = name.slice(prefix.length);
    if (!isId(id)) continue;
    if (quantityOnly) {
      const edit = decode(localStorage.getItem(name) ?? "");
      if (!edit || !("delta" in edit)) continue;
    }
    ids.push(id);
  }
  return ids;
}

export function hasStoredEdits(ids: string[]): boolean {
  return ids.some((id) => localStorage.getItem(prefix + id) !== null);
}

function decode(value: string): Edit | undefined {
  let edit;
  try {
    edit = JSON.parse(value);
  } catch {
    return;
  }
  if (!edit || typeof edit.slug !== "string") return;
  if (typeof edit.saved === "boolean")
    return { slug: edit.slug, saved: edit.saved };
  if (Number.isInteger(edit.delta) && Math.abs(edit.delta) <= 99)
    return { slug: edit.slug, delta: edit.delta };
}

function liveReceipts(raw: string | null): string[] {
  const prior = raw ? JSON.parse(raw).receipts : undefined;
  return Array.isArray(prior)
    ? prior
        .filter(isId)
        .filter((id) => localStorage.getItem(prefix + id) !== null)
    : [];
}

export function withClearReceipts(
  value: string,
  previous: string | null,
  canceled: string[],
) {
  const receipts = [...new Set([...liveReceipts(previous), ...canceled])];
  return receipts.length
    ? JSON.stringify({ ...JSON.parse(value), receipts })
    : value;
}

/** What the public list does not hold just now keeps its place: one short answer must not delete it.
 * Only an explicit clear takes it out. */
function withHidden(value: string, raw: string | null, products: Product[]) {
  const before = raw ? JSON.parse(raw) : null;
  const listed = new Set(products.map(({ slug }) => slug));
  const items = Object.entries(before?.items ?? {}).filter(([slug]) => !listed.has(slug));
  const saved = Array.isArray(before?.saved) ? before.saved.filter((slug: unknown) => typeof slug === "string" && !listed.has(slug)) : [];
  if (!items.length && !saved.length) return value;
  const next = JSON.parse(value);
  return JSON.stringify({ ...next, items: { ...Object.fromEntries(items), ...next.items }, saved: [...new Set([...next.saved, ...saved])] });
}

// Keep receipts in the same transaction as the basket. If a reload occurs
// after commit but before cleanup, the new page must not add the delta twice.
export function reconcile(
  raw: string | null,
  products: Product[],
  ids: string[],
  modify?: (raw: string | null) => string | null,
) {
  if (!modify && !ids.length) return raw;
  const receipts = liveReceipts(raw);
  let value = raw;
  if (modify && !ids.length) value = modify(raw);
  for (const id of ids) {
    const encoded = localStorage.getItem(prefix + id);
    if (!encoded || receipts.includes(id)) continue;
    const edit = decode(encoded);
    if (!edit || !products.some((p) => p.slug === edit.slug)) continue;
    if (modify) value = modify(value);
    else {
      const previous = value
        ? restore(value, products)
        : { items: {}, saved: [] };
      value = JSON.stringify({
        ...applyEdit(previous, edit),
        revision: crypto.randomUUID(),
      });
    }
    receipts.push(id);
  }
  if (!value || value === raw) return value;
  value = withHidden(value, raw, products);
  if (!receipts.length) return value;
  return JSON.stringify({ ...JSON.parse(value), receipts });
}
