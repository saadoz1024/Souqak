// The panel under the header's search box: earlier words of the account, suggestions while typing, and the brands of a category.
// "Trending" and store suggestions are drawn but left out: the server counts no popular words and finds no store by its name.
import type { Locale } from "./catalog.ts";
import { own, type Answer, type Send } from "./notices.ts";

/** The server refuses a longer word. */
export const longest = 100;
export const shown = 6;

/** What the server accepts as a search: a letter or a digit is in it, not only signs or the Arabic stretching line. */
export function searchable(value: string): string | null {
  const term = value.trim().replace(/\s+/g, " ").slice(0, longest).trim();
  return /[\p{L}\p{N}]/u.test(term.replace(/ـ/g, "")) ? term : null;
}

export function searchPage({ term = "", category = "", brand = "" }: { term?: string; category?: string; brand?: string }): string {
  const params = new URLSearchParams();
  if (category) params.set("category", category);
  if (term) params.set("q", term);
  if (brand) params.set("brand", brand);
  return "/search" + (params.size ? "?" + params : "");
}

type Item = { slug: string; name: { ar: string | null; en: string | null }; brand?: string | null };
export type Suggestion = { slug: string; name: string };

/** The public list is no secret and says so by its own shape: no envelope and no account. Null when it could not be read. */
async function publicItems(params: URLSearchParams, send: Send, signal?: AbortSignal): Promise<Item[] | null> {
  try {
    const limit = AbortSignal.timeout(15_000);
    const response = await send("/api/catalog?" + params, { signal: signal ? AbortSignal.any([signal, limit]) : limit });
    const { items } = await response.json();
    return response.ok && Array.isArray(items) ? items : null;
  } catch {
    return null;
  }
}

/** Real products whose own words fit. A name in one language is shown as it is, and the same name only once. */
export async function suggest(term: string, category: string, lang: Locale, send: Send = fetch, signal?: AbortSignal): Promise<Suggestion[] | null> {
  const items = await publicItems(new URLSearchParams({ q: term, ...(category && { category }) }), send, signal);
  if (!items) return null;
  const found = new Map<string, Suggestion>();
  for (const { slug, name } of items) {
    const words = (lang === "ar" ? name?.ar || name?.en : name?.en || name?.ar)?.trim();
    if (slug && words && !found.has(words)) found.set(words, { slug, name: words });
    if (found.size === shown) break;
  }
  return [...found.values()];
}

/** The brands that a category really has now, by name. */
export async function brandsOf(category: string, send: Send = fetch, signal?: AbortSignal): Promise<string[] | null> {
  const items = await publicItems(new URLSearchParams(category && { category }), send, signal);
  return items && [...new Set(items.map(({ brand }) => brand?.trim()).filter((brand): brand is string => !!brand))]
    .sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" }));
}

type Terms = { terms: string[] };
const terms = ({ terms }: Partial<Terms>) => Array.isArray(terms) && terms.every(term => typeof term === "string");
type Options = { account: string | null; send?: Send };
const change = (body: object, options: Options): Promise<Answer<Terms>> => own<Terms>("/api/account/searches", terms, { ...options, body });

/** The last words of the account, the newest first. The server keeps five. */
export const readTerms = (options: Options) => own<Terms>("/api/account/searches", terms, options);
export const keepTerm = (term: string, options: Options) => change({ term }, options);
export const dropTerm = (term: string, options: Options) => change({ remove: term }, options);
export const clearTerms = (options: Options) => change({ clear: true }, options);
