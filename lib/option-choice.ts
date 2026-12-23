// Choosing size or colour, and the filters that count them. Pure functions for any page.

type Offer = { valueIds: readonly string[]; soldOut: boolean };
type Choosable<C extends Offer> = {
  options: readonly { slug: string; values: readonly { id: string }[] }[];
  combinations: readonly C[];
};
/** The chosen value id for each option, by the option's address. */
export type Picked = Readonly<Record<string, string | undefined>>;

export type Choice<C> =
  | { state: "incomplete"; missing: string[] }
  | { state: "not_offered" }
  | { state: "found" | "sold_out"; combination: C };

/** Which one combination the picked values name. A product without options has nothing to choose. */
export function chooseCombination<C extends Offer>(product: Choosable<C>, picked: Picked): Choice<C> {
  const missing = product.options.filter(({ slug }) => !picked[slug]).map(({ slug }) => slug);
  if (missing.length) return { state: "incomplete", missing };
  const combination = product.combinations.find(({ valueIds }) =>
    product.options.every(({ slug }, at) => valueIds[at] === picked[slug]));
  if (!combination) return { state: "not_offered" };
  return { state: combination.soldOut ? "sold_out" : "found", combination };
}

/** The values of one option that lead to something to buy, given what is picked in the others. */
export function availableValues<C extends Offer>(product: Choosable<C>, picked: Picked, option: string): Set<string> {
  const at = product.options.findIndex(({ slug }) => slug === option);
  const fits = product.combinations.filter(offer => !offer.soldOut && product.options.every(({ slug }, n) =>
    n === at || !picked[slug] || offer.valueIds[n] === picked[slug]));
  return new Set(at < 0 ? [] : fits.map(offer => offer.valueIds[at]!));
}

/** What souqak.public_filter_facts() answers. */
export type FilterFacts = {
  attributes: readonly {
    slug: string; valueSlug: string; nameAr: string; nameEn: string; valueAr: string; valueEn: string;
    colour: string | null; position: number;
  }[];
  products: readonly { slug: string; choices: readonly { soldOut: boolean; pairs: readonly string[] }[] }[];
};

/** `spec=<attribute>:<value>`, any number of times. "Or" inside one attribute, "and" between them. */
function selected(params: URLSearchParams) {
  const wanted = new Map<string, Set<string>>();
  for (const given of params.getAll("spec")) {
    const attribute = given.split(":")[0]!;
    wanted.set(attribute, (wanted.get(attribute) ?? new Set()).add(given));
  }
  return wanted;
}

// One combination has to meet all of it: a blue S and a red M do not make a blue M.
function meets(pairs: readonly string[], wanted: Map<string, Set<string>>, except?: string) {
  return [...wanted].every(([attribute, values]) => attribute === except || pairs.some(pair => values.has(pair)));
}

/** The products that the chosen specifications leave. Those without one chosen are all of them. */
export function matchingSpecs(facts: FilterFacts, params: URLSearchParams): Set<string> {
  const wanted = selected(params);
  return new Set(facts.products.filter(product => !wanted.size
    || product.choices.some(choice => meets(choice.pairs, wanted))).map(({ slug }) => slug));
}

/** For each attribute its values with the number of products that choosing it would show. A group
 * ignores its own choice. `within` are the products that the other filters of the page leave. */
export function specCounts(facts: FilterFacts, params: URLSearchParams, within?: ReadonlySet<string>) {
  const wanted = selected(params);
  const groups = new Map<string, { slug: string; nameAr: string; nameEn: string; values: {
    value: string; nameAr: string; nameEn: string; colour: string | null; count: number; chosen: boolean;
  }[] }>();
  const seen = new Set<string>();
  for (const known of [...facts.attributes].sort((a, b) => a.position - b.position)) {
    const pair = `${known.slug}:${known.valueSlug}`;
    if (seen.has(pair)) continue;
    seen.add(pair);
    const count = facts.products.filter(product => (!within || within.has(product.slug))
      && product.choices.some(choice => choice.pairs.includes(pair) && meets(choice.pairs, wanted, known.slug))).length;
    const chosen = wanted.get(known.slug)?.has(pair) ?? false;
    if (!count && !chosen) continue;
    const group = groups.get(known.slug)
      ?? { slug: known.slug, nameAr: known.nameAr, nameEn: known.nameEn, values: [] };
    groups.set(known.slug, group);
    group.values.push({ value: known.valueSlug, nameAr: known.valueAr, nameEn: known.valueEn,
      colour: known.colour, count, chosen });
  }
  return [...groups.values()];
}
