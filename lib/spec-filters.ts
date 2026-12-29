// The specification filters of the results page. Pure functions for the server and the browser.
import type { Product } from "./catalog.ts";
import { matchingSpecs, specCounts, type FilterFacts } from "./option-choice.ts";

export type SpecFilters = {
  groups: ReturnType<typeof specCounts>;
  /** The public products that the chosen specifications leave. Null when none is chosen. */
  matching: string[] | null;
};

export type Selection = { items: Product[]; count: number; specs?: SpecFilters };

/** The chosen `<attribute>:<value>` pairs, each once. It reads an address as lib/server/catalog-search.ts does. */
export function selectedSpecs(params: URLSearchParams): string[] {
  return [...new Set(params.getAll("spec").slice(0, 50).filter(value => /^[a-z0-9-]{1,80}:[a-z0-9-]{1,80}$/.test(value)))];
}

/** The address of a sent form. Only specifications may repeat, and a form never sends the page number. */
export function filterLink(fields: Iterable<[string, unknown]>): string {
  const query = new URLSearchParams();
  for (const [name, value] of fields) {
    if (typeof value !== "string" || !value) continue;
    if (name === "spec") query.append(name, value);
    else query.set(name, value);
  }
  return "?" + (query.toString() || "shop=1");
}

/**
 * `visible` are all public products and `items` those that the other filters leave. The facts can hide
 * a product but never add one. Without facts nothing can be shown to match, so a chosen one finds nothing.
 */
export function filterBySpecs(visible: readonly Product[], items: Product[], facts: FilterFacts | null,
  params: URLSearchParams): Selection {
  const chosen = selectedSpecs(params);
  if (!facts) return chosen.length ? { items: [], count: 0, specs: { groups: [], matching: [] } }
    : { items, count: items.length };
  const slugs = new Set(visible.map(({ slug }) => slug));
  const products = facts.products.filter(({ slug }) => slugs.has(slug));
  const offered = new Set(products.flatMap(({ choices }) => choices.flatMap(({ pairs }) => pairs)));
  // A value that only a hidden product has is not named, not even when the address asks for it.
  const shown = { products, attributes: facts.attributes.filter(({ slug, valueSlug }) => offered.has(`${slug}:${valueSlug}`)) };
  const wanted = new URLSearchParams(chosen.map(value => ["spec", value]));
  const matching = chosen.length ? matchingSpecs(shown, wanted) : null;
  const left = matching ? items.filter(({ slug }) => matching.has(slug)) : items;
  return { items: left, count: left.length, specs: {
    // Ordered as souqak.search_catalog does, so a group keeps its place while the numbers change.
    groups: specCounts(shown, wanted, new Set(items.map(({ slug }) => slug)))
      .sort((one, other) => one.slug < other.slug ? -1 : 1),
    matching: matching && [...matching],
  } };
}
