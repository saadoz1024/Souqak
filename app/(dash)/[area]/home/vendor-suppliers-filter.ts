import type { SupplierProfile } from "../../../../lib/demo-contract.ts";
import { priceRange } from "../../../../lib/filters.ts";

type Query = Readonly<Record<string, string | string[] | undefined>>;
export type SupplierSort = "rating" | "minimum";
export type SupplierFilter = Readonly<{ q: string; category: string; min: string; max: string; sort: SupplierSort }>;

/** What the address asks for. A repeated or unknown value counts as not chosen. */
export function supplierFilter(query: Query): SupplierFilter {
  const text = (name: string) => {
    const value = query[name];
    return typeof value === "string" ? value.trim() : "";
  };
  // A category is one of the stored names, spaces included.
  const category = typeof query.category === "string" ? query.category : "";
  return { q: text("q"), category, min: text("min"), max: text("max"),
    sort: query.sort === "minimum" ? "minimum" : "rating" };
}

/** The part of the address that keeps the filter. */
export function supplierParams({ sort, ...fields }: SupplierFilter) {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(fields)) if (value) params.set(name, value);
  if (sort !== "rating") params.set("sort", sort);
  return params;
}

/** The address of the list with its filter. `more` opens something from it, such as a supplier. */
export function supplierAddress(store: string, filter?: SupplierFilter, more: readonly (readonly [string, string])[] = []) {
  const params = new URLSearchParams({ tab: "suppliers" });
  if (store) params.set("store", store);
  for (const [name, value] of [...(filter ? supplierParams(filter) : []), ...more]) params.append(name, value);
  return "/vendor/home?" + params;
}

// Arabic is written with and without marks, and often with ه for ة or ي for ى. As in the sample home.
function normal(value: string) {
  return value.normalize("NFKD").toLowerCase().replace(/[\p{M}ـ]/gu, "").replace(/ى/g, "ي").replace(/ة/g, "ه").trim();
}

/** `suppliers` is what the directory lets this person see. Nothing else is ever searched or counted. */
export function findSuppliers(suppliers: readonly SupplierProfile[], filter: SupplierFilter) {
  const categories = [...new Map(suppliers.map(({ category }) => [category.en, category])).values()];
  const category = categories.some(({ en }) => en === filter.category) ? filter.category : "";
  const { min, max, format, reversed } = priceRange(new URLSearchParams({ min: filter.min, max: filter.max }));
  const problem = format ? "format" as const : reversed ? "reversed" as const : null;
  const words = normal(filter.q).split(/\s+/);
  const items = problem ? [] : suppliers.filter(supplier => {
    const text = normal([supplier.name, supplier.city, supplier.category, ...supplier.products]
      .map(({ ar, en }) => ar + " " + en).join(" "));
    return (!category || supplier.category.en === category)
      && (min === undefined || supplier.minimumHalalas >= min)
      && (max === undefined || supplier.minimumHalalas <= max)
      && words.every(word => text.includes(word));
  }).sort((a, b) => filter.sort === "minimum" ? a.minimumHalalas - b.minimumHalalas : b.rating - a.rating);
  return { items, categories, category, problem };
}

/** The supplier the address opens: undefined when it asks for none, null when it is not one of `suppliers`. An unknown, an
 * unlisted, a malformed and a repeated value all get the same null, so that the answer says nothing about any of them. */
export function openedSupplier(suppliers: readonly SupplierProfile[], asked: string | string[] | undefined) {
  return asked === undefined ? undefined : suppliers.find(({ id }) => id === asked) ?? null;
}

/** The name in the address for the suppliers that are chosen in the list. `compare` opens the comparison itself. */
export const choiceName = "choose";
export const choiceLimit = 2;
const values = (asked: string | readonly string[] | undefined) => [asked ?? []].flat() as readonly string[];

/** The suppliers that are chosen, in the order of the choice. One that is not in `suppliers`, such as one that is no
 * longer listed, takes no place, because nobody could untick it. */
export function chosenSuppliers<Supplier extends { id: string }>(suppliers: readonly Supplier[], asked: string | readonly string[] | undefined) {
  return [...new Set(values(asked))].flatMap(id => suppliers.find(supplier => supplier.id === id) ?? []).slice(0, choiceLimit);
}

/** The same address with this choice in the place of its own. */
export function withChoice(address: string, ids: readonly string[]) {
  const [path, search = ""] = address.split("?", 2);
  const params = new URLSearchParams(search);
  params.delete(choiceName);
  for (const id of ids) params.append(choiceName, id);
  return path + "?" + params;
}

/** The two suppliers of a comparison, in the order asked, or null for everything else. An unlisted supplier gets the
 * same null as an unknown one, so that the answer says nothing about it. */
export function comparedSuppliers(suppliers: readonly SupplierProfile[], asked: readonly string[]) {
  const pair = chosenSuppliers(suppliers, asked);
  return asked.length === 2 && pair.length === 2 ? pair : null;
}
