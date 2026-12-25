// The vendor's product form (V057 to V062): what the person writes, which requests save it, and what the person reads.
// A product is kept at several addresses, so one save is several requests. `nextStep` asks each time what the server does
// not have yet: a save that broke off goes on from there, and nothing is sent twice. The server checks everything again.
import type { Locale } from "./catalog.ts";
import { forAccount } from "./for-account.ts";
import type { Product } from "./server/products.ts";
import type { Term } from "./server/taxonomy.ts";
import { amountText, minorOf } from "./supplier-quotes.ts";
import { call, type Answer, type Send } from "./vendor-documents.ts";

export type Specification = {
  groupAr: string | null; groupEn: string | null; attributeId: string | null; valueId: string | null;
  labelAr: string | null; labelEn: string | null; textAr: string | null; textEn: string | null; yes: boolean | null;
};
export type Combination = {
  id: string; valueIds: string[]; sku: string | null; priceMinor: number; originalPriceMinor: number; pictureId: string | null;
  onHand: number; held: number; stockRevision: string;
};
/** What /api/vendor/product-options answers. Its version is not the product's version. */
export type Details = {
  stockPerOption: boolean;
  options: { id: string }[];
  combinations: Combination[];
  /** Null while every combination is counted. `onHand` null: nobody entered a number yet. */
  stock: { onHand: number | null; held: number; stockRevision: string } | null;
  categoryId: string | null; brandId: string | null; sku: string | null;
  weightGrams: number | null; lengthMm: number | null; widthMm: number | null; heightMm: number | null;
  specifications: Specification[];
  revision: string;
};
export type Picture = { id: string; name: string; bytes: number; scan: "waiting" | "clean" | "refused"; revision: string };
export type PictureLimits = { mediaTypes: string[]; maxBytes: number; maxFiles: number; minSide: number };
/** `open` is false while nobody can upload. */
export type PictureBox = { open: boolean; limits: PictureLimits; files: Picture[] };
/** The fewest pieces that a trader can order from a supplier. One piece is no minimum, version "0" was never saved. */
export type Minimum = { quantity: number; revision: string };
const noMinimum: Minimum = { quantity: 1, revision: "0" };
/** `pictures` is null when they could not be read: then nothing about them is saved. Only a supplier's product has a `minimum`. */
export type Stored = { product: Product; details: Details; pictures: Picture[] | null; minimum?: Minimum };

/** Halalas, millimetres and grams in one of what the person writes. */
export const units = { cm: 10, m: 1000, mm: 1, kg: 1000, g: 1 } as const;
export type Unit = keyof typeof units;
export const sizes = ["length", "width", "height", "weight"] as const;
export type Size = typeof sizes[number];
const largest = { length: 100_000, width: 100_000, height: 100_000, weight: 1_000_000 };

/** `stored` keeps what this form has no box for: its group, its other language, and "yes" or "no". */
export type SpecLine = { stored: Specification | null; attributeId: string | null; valueId: string; label: string; text: string };
export type Option = { id: string; valueIds: string[] };
export type Money = "price" | "original";
/** `own`: written for this combination alone. Otherwise it follows the product's box, see `withPrice`. */
export type Row = { valueIds: string[]; sku: string; price: string; original: string; count: string; pictureId: string | null; own: Record<Money, boolean> };
export type Form = {
  name: string; description: string; brandId: string; categoryId: string; specs: SpecLine[];
  /** In their order, the first is the main one. */
  pictures: Picture[] | null;
  price: string; original: string; count: string; sku: string;
  /** Only a supplier's form has a box for it. Empty: no minimum. */
  minimum: string;
  hasOptions: boolean; options: Option[]; rows: Row[];
  /** Combinations that the store does not sell, by `keyOf`. */
  gone: string[];
  sizes: Record<Size, { text: string; unit: Unit }>;
  /** Whether shoppers should see it once the form is finished. */
  published: boolean;
};
export type Rights = { publish: boolean; stock: boolean; terms: boolean };
export type Errors = Record<string, string>;

export const optionLimit = 3, rowLimit = 100, skuLimit = 64, minimumLimit = 1_000_000;

const latin = (text: string) => text.trim().replace(/[٠-٩]/g, one => String(one.charCodeAt(0) - 0x660)).replace(/٫/g, ".").replace(/[,٬\s]/g, "");
/** "0.25" of something with 1000 parts is 250. Null when it is not a whole number of parts. */
export function wholeOf(text: string, parts: number): number | null {
  const clean = latin(text);
  if (!/^[0-9]{1,9}(?:\.[0-9]{1,6})?$/.test(clean)) return null;
  const whole = Math.round(Number(clean) * parts * 1e6) / 1e6; // 1.001 * 1000 is not exactly 1001
  return Number.isSafeInteger(whole) ? whole : null;
}

// ---------------------------------------------------------------- One box, one language

type Pair = { ar: string | null; en: string | null };
const other = (lang: Locale): Locale => lang === "ar" ? "en" : "ar";

/** A name is written once, in the language of its letters. This is the only place that decides it. */
export const languageOf = (text: string, page: Locale): Locale =>
  /\p{Script=Arabic}/u.test(text) ? "ar" : /\p{Script=Latin}/u.test(text) ? "en" : page;

/** What the one box shows: the page's language, or the only one there is. */
export const shownIn = ({ ar, en }: { ar?: string | null; en?: string | null }, page: Locale): string =>
  (page === "ar" ? ar || en : en || ar) || "";

/** Both languages after the person wrote in the box. New words replace the ones that it showed and never count as a
 * translation. Words in the other language, which the box did not show, stay as they are. */
export function pairOf(text: string, stored: Pair, page: Locale): Pair {
  const words = text.trim();
  if (words === shownIn(stored, page)) return { ar: stored.ar || null, en: stored.en || null };
  const shown = stored[page] ? page : other(page);
  const rest = { ar: stored.ar || null, en: stored.en || null, [shown]: null };
  return words ? { ...rest, [languageOf(words, page)]: words } : rest;
}

/** The words that stay although the box does not show them. Null when there are none. */
export function hiddenWords(text: string, stored: Pair, page: Locale): { lang: Locale; words: string } | null {
  const { ar, en } = pairOf(text, stored, page), shown = languageOf(text, page), rest = shown === "ar" ? en : ar;
  return rest && rest !== text.trim() ? { lang: other(shown), words: rest } : null;
}

export const termName = (term: { nameAr?: string | null; nameEn?: string | null }, page: Locale) => shownIn({ ar: term.nameAr, en: term.nameEn }, page);
/** A category with the ones above it, because two of them can have the same name. */
export const pathName = (term: Pick<Term, "nameAr" | "nameEn" | "path">, page: Locale) => [...term.path, term].map(one => termName(one, page)).join(" / ");

// ---------------------------------------------------------------- Options and their combinations

/** The server finds a combination by its values, whatever their order. */
export const keyOf = (valueIds: string[]) => [...valueIds].sort().join("/");
const find = <T extends { valueIds: string[] }>(rows: T[], { valueIds }: { valueIds: string[] }) => rows.find(row => keyOf(row.valueIds) === keyOf(valueIds));
/** The combination that this one grew from, or that grew out of it, after a whole option came or went. */
const grown = (rows: Row[], { valueIds }: { valueIds: string[] }) => rows.find(row => row.valueIds.every(id => valueIds.includes(id)) || valueIds.every(id => row.valueIds.includes(id)));
/** Two boxes for money that say the same, such as 25 and 25.00. */
const same = (a: string, b: string) => a.trim() === b.trim() || minorOf(a) !== null && minorOf(a) === minorOf(b);
const marked = (row: Omit<Row, "own">, product: Pick<Form, Money>): Row => ({ ...row, own: { price: !same(row.price, product.price), original: !same(row.original, product.original) } });
const every = (options: Option[]) => options.some(option => option.valueIds.length)
  ? options.filter(option => option.valueIds.length).reduce<string[][]>((lists, { valueIds }) => lists.flatMap(list => valueIds.map(id => [...list, id])), [[]]) : [];

/** The form with these options. A combination that stays keeps what was written; a new one starts with the price of the
 * combination that it grew from. Null when there would be too many. */
export function withOptions(form: Form, options: Option[]): Form | null {
  const same = keyOf(options.map(option => option.id)) === keyOf(form.options.map(option => option.id));
  const chosen = new Set(options.flatMap(option => option.valueIds)), before = new Set(form.options.flatMap(option => option.valueIds));
  // With another option every combination is a new one. A value that comes back starts again with all of its combinations.
  const gone = same ? form.gone.filter(key => key.split("/").every(id => chosen.has(id) && before.has(id))) : [];
  const lists = every(options).filter(ids => !gone.includes(keyOf(ids)));
  if (lists.length > rowLimit) return null;
  const rows = lists.map(valueIds => {
    const old = find(form.rows, { valueIds });
    if (old) return { ...old, valueIds };
    const like = grown(form.rows, { valueIds });
    return { valueIds, sku: "", price: like?.price ?? form.price, original: like?.original ?? form.original, count: "", pictureId: null, own: like?.own ?? { price: false, original: false } };
  });
  return { ...form, options, rows, gone };
}
export const withoutRow = (form: Form, row: Row): Form =>
  ({ ...form, rows: form.rows.filter(one => one !== row), gone: [...form.gone, keyOf(row.valueIds)] });

/** The product's price is also the price of every combination without one of its own. The mark decides and never the text: on
 * the way to 250 the box says 25 for a moment, and a combination that costs 25 must not go along. */
export const withPrice = (form: Form, field: Money, text: string): Form =>
  ({ ...form, [field]: text, rows: form.rows.map(row => row.own[field] ? row : { ...row, [field]: text }) });
/** What was written in the line of one combination. With the product's price in it the combination follows again. */
export function withRow(form: Form, n: number, change: Partial<Omit<Row, "own">>): Form {
  const own = (row: Row, field: Money) => change[field] === undefined ? row.own[field] : !same(change[field], form[field]);
  return { ...form, rows: form.rows.map((row, i) => i === n ? { ...row, ...change, own: { price: own(row, "price"), original: own(row, "original") } } : row) };
}

const rowsOf = (form: Form) => form.hasOptions ? form.rows : [];
/** The number that the store can sell: of all combinations together, or of the product. Null: not written. */
export function countInAll(form: Form): number | null {
  const rows = rowsOf(form);
  return rows.length ? rows.reduce((sum, row) => sum + (wholeOf(row.count, 1) ?? 0), 0) : wholeOf(form.count, 1);
}
const minimumOf = ({ minimum }: Form) => minimum.trim() ? wholeOf(minimum, 1) : noMinimum.quantity;
/** What the shop shows: the lowest price, with the price before the discount only when it is higher. */
export function shownPrice(form: Form): { price: number; original: number } | null {
  const lines = rowsOf(form).length ? rowsOf(form) : [form];
  const prices = lines.flatMap(line => { const price = minorOf(line.price); return price === null ? [] : [{ price, original: Math.max(price, minorOf(line.original) ?? price) }]; });
  return prices.length ? prices.reduce((least, one) => one.price < least.price ? one : least) : null;
}

// ---------------------------------------------------------------- From the server to the form

const noDetails: Details = {
  stockPerOption: true, options: [], combinations: [], stock: { onHand: null, held: 0, stockRevision: "0" }, categoryId: null, brandId: null,
  sku: null, weightGrams: null, lengthMm: null, widthMm: null, heightMm: null, specifications: [], revision: "0",
};

const discounted = (price: number, original: number) => original > price ? amountText(original) : "";
/** The options of these combinations, and which of their combinations the store does not sell. */
function shapeOf(ids: string[], rows: Row[]): Pick<Form, "options" | "rows" | "gone"> {
  const options = ids.map((id, n) => ({ id, valueIds: [...new Set(rows.map(row => row.valueIds[n]!))] }));
  return { options, rows, gone: every(options).map(keyOf).filter(key => !rows.some(row => keyOf(row.valueIds) === key)) };
}
export function formOf(stored: Stored | null, page: Locale): Form {
  const product = stored?.product, details = stored?.details ?? noDetails;
  const price = product ? amountText(product.priceMinor) : "", original = product ? discounted(product.priceMinor, product.originalPriceMinor) : "";
  const rows = details.combinations.map(({ valueIds, sku, priceMinor, originalPriceMinor, onHand, pictureId }) =>
    marked({ valueIds, sku: sku ?? "", price: amountText(priceMinor), original: discounted(priceMinor, originalPriceMinor), count: String(onHand), pictureId }, { price, original }));
  const size = (value: number | null, unit: Unit) => ({ text: value === null ? "" : String(value / units[unit]), unit });
  return {
    name: shownIn({ ar: product?.nameAr, en: product?.nameEn }, page),
    description: shownIn({ ar: product?.descriptionAr, en: product?.descriptionEn }, page),
    brandId: details.brandId ?? "", categoryId: details.categoryId ?? "",
    specs: details.specifications.map(line => ({ stored: line, attributeId: line.attributeId, valueId: line.valueId ?? "",
      label: shownIn({ ar: line.labelAr, en: line.labelEn }, page), text: shownIn({ ar: line.textAr, en: line.textEn }, page) })),
    pictures: stored?.pictures ?? null,
    price, original, count: details.stock?.onHand == null ? "" : String(details.stock.onHand), sku: details.sku ?? "",
    minimum: stored?.minimum && stored.minimum.quantity > 1 ? String(stored.minimum.quantity) : "",
    hasOptions: rows.length > 0, ...shapeOf(details.options.map(({ id }) => id), rows),
    sizes: { length: size(details.lengthMm, "cm"), width: size(details.widthMm, "cm"), height: size(details.heightMm, "cm"), weight: size(details.weightGrams, "kg") },
    published: true,
  };
}

// ---------------------------------------------------------------- From the form to the server

const named = (name: string, { ar, en }: Pair) => ({ ...(ar && { [name + "Ar"]: ar }), ...(en && { [name + "En"]: en }) });

/** The words and the price. With options the server takes the lowest price of the combinations. */
export function productBody(form: Form, product: Product | null, page: Locale) {
  const { price, original } = shownPrice(form) ?? { price: null, original: null };
  return {
    ...named("name", pairOf(form.name, { ar: product?.nameAr ?? null, en: product?.nameEn ?? null }, page)),
    ...named("description", pairOf(form.description, { ar: product?.descriptionAr ?? null, en: product?.descriptionEn ?? null }, page)),
    priceMinor: price, originalPriceMinor: original, currency: "SAR",
  };
}

function specBody({ stored, attributeId, valueId, label, text }: SpecLine, page: Locale) {
  const group = { groupAr: stored?.groupAr ?? null, groupEn: stored?.groupEn ?? null };
  if (attributeId) return { ...group, attributeId, valueId };
  const name = pairOf(label, { ar: stored?.labelAr ?? null, en: stored?.labelEn ?? null }, page);
  const words = pairOf(text, { ar: stored?.textAr ?? null, en: stored?.textEn ?? null }, page);
  return { ...group, labelAr: name.ar, labelEn: name.en, textAr: words.ar, textEn: words.en, yes: stored?.yes ?? null };
}

const sizeOf = ({ text, unit }: Form["sizes"][Size]) => wholeOf(text, units[unit]);
const detailsBody = (form: Form, page: Locale): Record<string, unknown> => ({
  categoryId: form.categoryId || null, brandId: form.brandId || null, sku: form.sku.trim() || null,
  lengthMm: sizeOf(form.sizes.length), widthMm: sizeOf(form.sizes.width), heightMm: sizeOf(form.sizes.height), weightGrams: sizeOf(form.sizes.weight),
  specifications: form.specs.map(line => specBody(line, page)),
});

/** Always the complete list. A number is only in it when the person changed it, with the version they were looking at. */
function optionsBody(form: Form, details: Details, counts: boolean) {
  return {
    options: form.hasOptions ? form.options.filter(option => option.valueIds.length).map(option => option.id) : [],
    combinations: rowsOf(form).map(row => {
      const price = minorOf(row.price), old = find(details.combinations, row), count = wholeOf(row.count, 1);
      return {
        valueIds: row.valueIds, sku: row.sku.trim() || null, priceMinor: price, originalPriceMinor: Math.max(price ?? 0, minorOf(row.original) ?? 0), currency: "SAR",
        // A picture that was taken away cannot stay the picture of a combination.
        pictureId: form.pictures && !form.pictures.some(picture => picture.id === row.pictureId) ? null : row.pictureId,
        ...(counts && details.stockPerOption && count !== null && count !== (old?.onHand ?? 0) && { onHand: count, ...(old && { stockRevision: old.stockRevision }) }),
      };
    }),
  };
}

const differ = (a: unknown, b: unknown) => JSON.stringify(a) !== JSON.stringify(b);
const isLive = ({ status }: Pick<Product, "status">) => status === "published" || status === "waiting";

export type At = {
  /** The account that the page was drawn for. */
  account: string; store: string;
  /** Made once for the form, so that a second click never makes a second product. */
  key: string; page: Locale; may: Rights;
  /** Whether shoppers should see it after this save. */
  publish: boolean;
  /** Whether the store is a supplier's. Only then the server answers for a minimum order. */
  supplier?: boolean;
};
export type Step = { name: "create" | "unpublish" | "options" | "edit" | "details" | "stock" | "minimum" | "remove" | "pictures" | "publish";
  address: string; method: "POST" | "PUT" | "DELETE"; body?: Record<string, unknown> };

/** The next request that brings the server to what the form says. Null when it has everything. */
export function nextStep(form: Form, stored: Stored | null, { store, key, page, may, publish }: Omit<At, "account">): Step | null {
  const products = `/api/vendor/products/${store}`, method = "POST";
  if (!stored) return { name: "create", address: products, method, body: { key, product: productBody(form, null, page) } };
  const { product, details, pictures } = stored, was = formOf(stored, page);
  const address = `${products}/${product.id}`, { revision } = product, more = `/api/vendor/product-options/${store}/${product.id}`;
  // First out of the shop, last into it: shoppers never see half of a change.
  if (!publish && may.publish && isLive(product)) return { name: "unpublish", address, method, body: { action: "unpublish", revision } };
  // Before the price: as long as there are combinations, the server takes their price.
  const options = optionsBody(form, details, may.stock);
  if (differ(options, optionsBody(was, details, may.stock))) return { name: "options", address: more, method, body: { action: "options", revision: details.revision, fields: options } };
  const words = productBody(form, product, page);
  if (differ(words, productBody(was, product, page))) return { name: "edit", address, method, body: { action: "edit", revision, product: words } };
  const now = detailsBody(was, page), fields = Object.fromEntries(Object.entries(detailsBody(form, page)).filter(([name, value]) => differ(value, now[name])));
  if (Object.keys(fields).length) return { name: "details", address: more, method, body: { action: "details", revision: details.revision, fields } };
  const count = wholeOf(form.count, 1);
  if (may.stock && details.stock && count !== null && count !== details.stock.onHand)
    return { name: "stock", address: more, method, body: { action: "stock", fields: [{ onHand: count, stockRevision: details.stock.stockRevision }] } as Record<string, unknown> };
  // Before "publish": traders never see the product without it.
  const least = minimumOf(form), had = stored.minimum ?? noMinimum;
  if (least !== null && least !== had.quantity)
    return { name: "minimum", address: `/api/supplier/quotes/${store}/minimums/${product.id}`, method, body: { quantity: least, revision: had.revision } };
  if (pictures && form.pictures) {
    const extra = pictures.find(({ id }) => !form.pictures!.some(picture => picture.id === id));
    if (extra) return { name: "remove", address: `/api/files/${extra.id}?revision=${extra.revision}`, method: "DELETE" };
    if (differ(form.pictures.map(picture => picture.id), pictures.map(picture => picture.id)))
      return { name: "pictures", address: `/api/files/of/${store}/product-picture/${product.id}`, method: "PUT",
        body: { files: form.pictures.map(({ id, revision }) => ({ id, revision: pictures.find(picture => picture.id === id)?.revision ?? revision })) } };
  }
  return publish && may.publish && !isLive(product) ? { name: "publish", address, method, body: { action: "publish", revision } } : null;
}

// ---------------------------------------------------------------- Two people, or a sale, at the same time

/** Each part of a form in fixed words, to see whether two forms say the same. Numbers in stock are looked at one by one. */
function facts(form: Form, page: Locale): Record<string, string> {
  const whole = rowsOf(form).length === 0, { specifications: specs, ...rest } = detailsBody(form, page);
  const { options, combinations } = optionsBody(form, noDetails, false);
  return Object.fromEntries(Object.entries({ ...rest, specs, minimum: minimumOf(form), name: form.name.trim(), description: form.description.trim(),
    price: whole ? minorOf(form.price) : null, original: whole ? shownPrice(form)?.original : null,
    options: [options, combinations], pictures: form.pictures?.map(picture => picture.id) }).map(([name, value]) => [name, JSON.stringify(value ?? null)]));
}

/** A list that two people changed, one thing after the other: what I added or changed stays, what I took out stays out, and the rest
 * follows the server. My order counts, unless only theirs is a new one. */
function joined<T>(own: T[], old: T[], now: T[], key: (one: T) => string, changed: (mine: T, was: T) => boolean, join: (mine: T, was: T | undefined, theirs: T) => T): T[] {
  const [mine, was, theirs] = [own, old, now].map(list => {
    const seen = new Map<string, number>(), found = new Map<string, T>();
    for (const one of list) { const id = key(one), n = (seen.get(id) ?? 0) + 1; seen.set(id, n); found.set(id + "#" + n, one); }
    return found;
  }) as [Map<string, T>, Map<string, T>, Map<string, T>];
  const turned = (list: Map<string, T>) => differ([...list.keys()].filter(id => was.has(id)), [...was.keys()].filter(id => list.has(id)));
  const order = turned(theirs) && !turned(mine) ? [...theirs.keys(), ...mine.keys()] : [...mine.keys(), ...theirs.keys()];
  return [...new Set(order)].flatMap(id => {
    const my = mine.get(id), before = was.get(id), their = theirs.get(id);
    if (my && their) return [join(my, before, their)];
    if (my) return !before || changed(my, before) ? [my] : [];
    return before ? [] : [their!];
  });
}

const optionsOf = (form: Form) => form.hasOptions ? form.options.map(option => option.id).join("/") : "";
/** Whether both people added or removed a whole option, and not the same one. Then `joinedRows` keeps mine, and theirs are not on the page. */
const optionsApart = (form: Form, before: Form, after: Form) => new Set([form, before, after].map(optionsOf)).size === 3;

/** The combinations after two people changed them, box by box. When one of the two added or removed a whole option, the new
 * combinations are that person's, with the prices that the other one wrote. When both did, mine stay. */
function joinedRows(form: Form, before: Form, after: Form, product: Pick<Form, Money>): Pick<Form, Money | "hasOptions" | "options" | "rows" | "gone"> {
  const [mine, was, theirs] = [form, before, after].map(optionsOf);
  const now = after.rows.map(row => marked(row, product));
  const priced = (row: Row, my?: Row, old?: Row, their?: Row): Row => {
    const from = (field: Money) => my && their ? old && same(my[field], old[field]) ? their : my : row;
    const own = (field: Money) => from(field) === my && my.own[field] || !same(from(field)[field], product[field]);
    return { ...row, price: from("price").price, original: from("original").original, own: { price: own("price"), original: own("original") } };
  };
  if (mine === theirs) {
    const text = (field: "sku" | "count", my: Row, old: Row) => field === "sku" ? my.sku.trim() === old.sku.trim() : wholeOf(my.count, 1) === wholeOf(old.count, 1);
    const rows = joined(form.rows, before.rows, now, row => keyOf(row.valueIds),
      (my, old) => !same(my.price, old.price) || !same(my.original, old.original) || !text("sku", my, old) || !text("count", my, old) || my.pictureId !== old.pictureId,
      (my, old, their) => ({ ...priced(my, my, old, their), sku: old && text("sku", my, old) ? their.sku : my.sku, pictureId: old && my.pictureId === old.pictureId ? their.pictureId : my.pictureId }));
    return { ...product, hasOptions: true, ...shapeOf(form.options.map(({ id }) => id), rows) };
  }
  if (mine === was) return { ...after, ...product, rows: now.map(row => priced(row, grown(form.rows, row), grown(before.rows, row), row)) };
  if (theirs === was) return { ...form, ...product, rows: form.rows.map(row => priced(row, row, grown(before.rows, row), grown(now, row))) };
  return form;
}

/** The person's changes on top of what is stored now. What they did not touch follows the server: a number that a sale made
 * smaller must never be sent back as if somebody had counted it. */
export function rebase(form: Form, before: Form, after: Form, page: Locale): Form {
  const mine = facts(form, page), was = facts(before, page), theirs = facts(after, page);
  const pick = <T>(part: string, own: T, now: T) => mine[part] === was[part] ? now : own;
  /** A list that both changed is joined. One that is the same by now is the server's, with its newest versions. */
  const list = <T>(part: string, own: T, now: T, both: () => T) => mine[part] === theirs[part] ? now : theirs[part] === was[part] ? own : pick(part, both(), now);
  const line = ({ stored, attributeId, label }: SpecLine) => attributeId ?? JSON.stringify(stored ? { ar: stored.labelAr || null, en: stored.labelEn || null } : pairOf(label, { ar: null, en: null }, page));
  const rewritten = (one: SpecLine, old: SpecLine) => differ(specBody(one, page), specBody(old, page));
  const counted = (own: string, old: string, now: string) => wholeOf(own, 1) === wholeOf(old, 1) ? now : own;
  const count = (row: Row) => {
    const own = find(form.rows, row), old = find(before.rows, row), now = find(after.rows, row);
    return own && old && now ? counted(own.count, old.count, now.count) : (own ?? now ?? row).count;
  };
  const money = (field: Money) => same(form[field], before[field]) ? after[field] : form[field], product = { price: money("price"), original: money("original") };
  // The product's price and the combinations that follow it come from the same side. What I wrote stays, also after it is saved.
  const shape = mine.options === was.options ? { ...after, ...product, rows: after.rows.map(row => marked(row, product)) }
    : theirs.options === was.options || theirs.options === mine.options ? rowsOf(form).length ? form : { ...form, ...product } : joinedRows(form, before, after, product);
  return {
    name: pick("name", form.name, after.name), description: pick("description", form.description, after.description),
    brandId: pick("brandId", form.brandId, after.brandId), categoryId: pick("categoryId", form.categoryId, after.categoryId),
    specs: list("specs", form.specs, after.specs, () => joined(form.specs, before.specs, after.specs, line, rewritten, (my, old, their) => old && !rewritten(my, old) ? their : { ...my, stored: their.stored })),
    pictures: list("pictures", form.pictures, after.pictures, () => joined(form.pictures ?? [], before.pictures ?? [], after.pictures ?? [], picture => picture.id, () => false, (_, __, their) => their)),
    price: shape.price, original: shape.original,
    sku: pick("sku", form.sku, after.sku), count: counted(form.count, before.count, after.count),
    minimum: pick("minimum", form.minimum, after.minimum),
    hasOptions: shape.hasOptions, options: shape.options, gone: shape.gone, rows: shape.rows.map(row => ({ ...row, count: count(row) })),
    sizes: { length: pick("lengthMm", form.sizes.length, after.sizes.length), width: pick("widthMm", form.sizes.width, after.sizes.width),
      height: pick("heightMm", form.sizes.height, after.sizes.height), weight: pick("weightGrams", form.sizes.weight, after.sizes.weight) },
    published: form.published,
  };
}

/** Whether something is new on the server that this form neither had nor wanted. */
function isForeign(form: Form, before: Form, after: Form, page: Locale): boolean {
  const mine = facts(form, page), was = facts(before, page);
  return Object.entries(facts(after, page)).some(([part, now]) => now !== was[part] && now !== mine[part]);
}

/** The numbers that the person corrected and a sale changed too, as errors. */
function movedCounts(form: Form, before: Form, after: Form): Errors {
  const moved = (own?: string, old?: string, now?: string) => {
    const [mine, was, is] = [own, old, now].map(text => wholeOf(text ?? "", 1));
    return mine !== null && is !== null && mine !== was && is !== was && is !== mine;
  };
  return Object.fromEntries([
    ...(moved(form.count, before.count, after.count) ? ["count"] : []),
    ...rowsOf(form).flatMap((row, n) => moved(row.count, find(before.rows, row)?.count, find(after.rows, row)?.count) ? [`rows.${n}.count`] : []),
  ].map(field => [field, "changed"]));
}

// ---------------------------------------------------------------- Saving

export type Refusal = "invalid" | "denied" | "missing" | "stale" | "options_apart" | "archived" | "used" | "stock_changed" | "pictures" | "unconfirmed" | "signed_out"
  | "other_account" | "failed";
const refusals: ReadonlySet<string> = new Set<Refusal>(["denied", "missing", "archived", "used", "unconfirmed", "signed_out", "other_account"]);
const known = (code: string, step?: Step): Refusal => refusals.has(code) ? code as Refusal : step?.name === "pictures" || step?.name === "remove" ? "pictures" : "failed";
/** The state is no longer the one the request was made for. It may be our own request that came through after all. */
const moved: ReadonlySet<string> = new Set(["stale", "stock_changed", "published", "draft", "waiting"]);

export async function readStored(account: string, store: string, id: string, withPictures: boolean, supplier: boolean, send: Send = fetch): Promise<Answer<Stored>> {
  const read = <T>(address: string) => call<T>(send, account, address, "GET");
  const [found, more, files, least] = await Promise.all([
    read<{ product: Product | null }>(`/api/vendor/products/${store}/${id}`), read<{ product: Details }>(`/api/vendor/product-options/${store}/${id}`),
    withPictures ? read<PictureBox>(`/api/files/of/${store}/product-picture/${id}`) : null,
    supplier ? read<Minimum>(`/api/supplier/quotes/${store}/minimums/${id}`) : null]);
  if (!found.ok) return found;
  if (!more.ok) return more;
  if (files && !files.ok) return files;
  if (least && !least.ok) return least;
  if (!found.value.product) return { ok: false, code: "missing", fields: {} };
  return { ok: true, value: { product: found.value.product, details: more.value.product, pictures: files?.value.files ?? null, ...(least && { minimum: least.value }) } };
}

/** What is stored after a request that the server confirmed. */
function applied({ name, address }: Step, form: Form, stored: Stored | null, value: unknown): Stored {
  if (!stored) return { product: value as Product, details: noDetails, pictures: form.pictures && [] };
  if (name === "options" || name === "details" || name === "stock") return { ...stored, details: value as Details };
  if (name === "minimum") return { ...stored, minimum: value as Minimum };
  if (name === "pictures") return { ...stored, pictures: (value as { files: Picture[] }).files };
  if (name === "remove") return { ...stored, pictures: stored.pictures!.filter(({ id }) => !address.startsWith(`/api/files/${id}?`)) };
  return { ...stored, product: value as Product };
}

/** `form` and `stored` are what the screen goes on with, also after a refusal. `lost`: the request whose answer never came. Until
 * it is known what became of it, the form must not change, and the next save gets it back. */
export type Saved = { form: Form; stored: Stored | null } & ({ ok: true } | { ok: false; refusal: Refusal; fields: Errors; lost: Step | null });

export async function save(at: At, first: Form, had: Stored | null, lost: Step | null = null, send: Send = fetch): Promise<Saved> {
  const { account, store, page } = at, tries = new Map<string, number>();
  let form = first, now = had;
  // Options, details and pictures move the product's own version and can send it back to be approved.
  let behind = false;
  const stop = (refusal: Refusal, fields: Errors = {}, open: Step | null = null): Saved => ({ ok: false, form, stored: now, refusal, fields, lost: open });
  const adopt = (next: Stored) => { form = rebase(form, formOf(now, page), formOf(next, page), page); now = next; };
  /** Reads everything again. Null: whatever is new there is our own, so the save can go on. */
  async function look(open: Step | null): Promise<Saved | null> {
    const read = await readStored(account, store, now!.product.id, now!.pictures !== null, !!at.supplier, send);
    if (!read.ok) return stop(known(read.code), {}, open);
    const before = formOf(now, page), after = formOf(read.value, page), live = isLive(read.value.product);
    const foreign = isForeign(form, before, after, page) || live !== isLive(now!.product) && live !== at.publish;
    const counts = movedCounts(form, before, after), { status } = read.value.product, apart = optionsApart(form, before, after);
    adopt(read.value);
    if (status === "archived") return stop("archived");
    return apart ? stop("options_apart") : foreign ? stop("stale") : Object.keys(counts).length ? stop("stock_changed", counts) : null;
  }

  /** Why pictures were refused: the virus scan stopped one, or one is gone. A new one is not among the product's own yet, so both
   * lists are read. False when they could not be read, or the product is gone. */
  async function lookAtPictures(): Promise<boolean> {
    const [own, drafts] = await Promise.all([readPictures(account, store, now!.product.id, send), readPictures(account, store, null, send)]);
    if (!own.ok || !drafts.ok) return false;
    adopt({ ...now!, pictures: own.value.files });
    const files = new Map([...drafts.value.files, ...own.value.files].map(file => [file.id, file]));
    form = { ...form, pictures: (form.pictures ?? []).flatMap(({ id }) => files.get(id) ?? []) };
    return true;
  }

  // The same key again answers the product that is there. Nothing else has a key, so for that we look.
  let again = lost?.name === "create" ? lost : null;
  if (lost && !again) { const refused = await look(lost); if (refused) return refused; }
  for (;;) {
    const step: Step | null = again ?? nextStep(form, now, at);
    again = null;
    if (behind && (!step || step.name === "edit" || step.name === "publish" || step.name === "unpublish")) {
      behind = false;
      const refused = await look(null);
      if (refused) return refused;
      continue;
    }
    if (!step) return { ok: true, form, stored: now };
    // One save needs a request once, and once more when somebody was faster. More would be a circle.
    const tried = (tries.get(step.name + step.address) ?? 0) + 1;
    if (tried > 2) return stop("failed");
    tries.set(step.name + step.address, tried);
    const answer = await call<unknown>(send, account, step.address, step.method, step.body);
    if (answer.ok) {
      behind ||= ["options", "details", "remove", "pictures"].includes(step.name);
      adopt(applied(step, form, now, answer.value));
    } else if (answer.code === "unconfirmed") return stop("unconfirmed", {}, step);
    else if (step.name === "pictures" && (answer.code === "invalid" || answer.code === "missing") && await lookAtPictures())
      return answer.code === "missing" ? stop("pictures") : stop("invalid", fieldsOf(step, answer.fields));
    else if (answer.code === "invalid") return stop("invalid", fieldsOf(step, answer.fields));
    else if (now && moved.has(answer.code)) { const refused = await look(null); if (refused) return refused; }
    else return stop(known(answer.code, step));
  }
}

// ---------------------------------------------------------------- What is wrong, and where

const boxes: Record<string, string> = { priceMinor: "price", originalPriceMinor: "original", onHand: "count", lengthMm: "length", widthMm: "width",
  heightMm: "height", weightGrams: "weight", quantity: "minimum", files: "pictures" };

/** The server's names for what is wrong become the boxes of this form. */
export function fieldsOf({ name, body }: Step, errors: Errors): Errors {
  const sent = (body?.product ?? {}) as Record<string, unknown>, found: Errors = {};
  for (const [field, code] of Object.entries(errors)) {
    const [list, n, part = ""] = field.split("."), last = part || (n === undefined ? list! : "");
    const word = /^(name|description|label|text)(Ar|En)$/.exec(last);
    // One language was written, and the server still asks for the other one.
    const twin = word && word[1] + (word[2] === "Ar" ? "En" : "Ar");
    const wanted = code === "required" && twin && (list === "specifications" || sent[twin]) ? "other_language" : code;
    const place = list === "specifications" ? "specs." + n : list === "combinations" ? n === undefined ? "options" : `rows.${n}` + (boxes[part] || part === "sku" ? "." + (boxes[part] ?? part) : "")
      : list === "stock" ? "count" : list === "options" ? field : name === "pictures" ? "pictures" : word ? word[1]! : boxes[list!] ?? list!;
    found[place] ??= wanted;
  }
  return found;
}

/** The step that holds a box. */
export const stepOf = (field: string): 1 | 2 | 3 | 4 => /^(name|description|brandId|categoryId|specs)(\.|$)/.test(field) ? 1 : field === "pictures" ? 2
  : /^(length|width|height|weight)$/.test(field) ? 4 : 3;

const unprintable = /[\p{Cc}\p{Cs}\uFFFD]/u;
/** The shop shows a text in one line, so a line break becomes a space while the person writes. */
export const oneLine = (text: string) => text.replace(/[\r\n]+/g, " ");

/** The server's own rules, so that the person reads them before a request. */
export function checkForm(form: Form, stored: Stored | null): Errors {
  const errors: Errors = {}, rows = rowsOf(form), details = stored?.details ?? noDetails;
  const note = (field: string, code: string | false | null) => { if (code) errors[field] ??= code; };
  const words = (field: string, text: string, limit: number, needed: boolean) => {
    const clean = text.trim();
    note(field, !clean ? needed && "required" : unprintable.test(clean) ? "invalid" : clean.length > limit && "too_long");
  };
  /** A number that is stored already cannot be emptied, only counted again. */
  const count = (field: string, text: string, old: number | null | undefined) => note(field, text.trim() ? wholeOf(text, 1) === null && "invalid" : old != null && "required");
  words("name", form.name, 200, true);
  words("description", form.description, 5000, true);
  form.specs.forEach(({ stored: line, attributeId, valueId, label, text }, n) => {
    if (attributeId) return note(`specs.${n}`, !valueId && "required");
    words(`specs.${n}`, label, 200, true);
    words(`specs.${n}`, text, 500, line?.yes == null);
  });
  if (form.hasOptions) {
    note("options", !form.options.length && "required");
    form.options.forEach((option, n) => note(`options.${n}`, !option.valueIds.length && "required"));
    note("options", !rows.length && !Object.keys(errors).some(field => field.startsWith("options")) && "required");
  }
  if (!rows.length) {
    const price = minorOf(form.price), original = minorOf(form.original);
    note("price", form.price.trim() ? price === null && "invalid" : "required");
    note("original", form.original.trim() !== "" && (original === null ? "invalid" : price !== null && original < price && "below_price"));
    if (details.stock) count("count", form.count, details.stock.onHand);
  }
  words("sku", form.sku, skuLimit, false);
  const least = minimumOf(form);
  note("minimum", (least === null || least < 1 || least > minimumLimit) && "invalid");
  const seen = new Set<string>();
  rows.forEach((row, n) => {
    const sku = row.sku.trim().toLowerCase();
    const price = minorOf(row.price), original = minorOf(row.original);
    note(`rows.${n}.price`, row.price.trim() ? price === null && "invalid" : "required");
    note(`rows.${n}.original`, row.own.original && row.original.trim() !== "" && (original === null ? "invalid" : price !== null && original < price && "below_price"));
    note(`rows.${n}.sku`, sku !== "" && seen.has(sku) && "taken");
    words(`rows.${n}.sku`, row.sku, skuLimit, false);
    if (details.stockPerOption) count(`rows.${n}.count`, row.count, find(details.combinations, row)?.onHand);
    seen.add(sku);
  });
  for (const size of sizes) {
    const value = sizeOf(form.sizes[size]);
    note(size, form.sizes[size].text.trim() !== "" && (value === null || value < 1 || value > largest[size]) && "invalid");
  }
  return errors;
}

// ---------------------------------------------------------------- A new option (V062)

/** `published` is not asked: a product may use an option that is still a draft. */
export function termBody(name: string, values: string[], page: Locale): Record<string, unknown> {
  const words = (text: string) => named("name", pairOf(text, { ar: null, en: null }, page));
  return { kind: "attribute", forOptions: true, ...words(name), values: values.map(words) };
}
/** `key` is made once for the window. The same key again never makes a second option. */
export const createOption = (account: string, store: string, key: string, term: Record<string, unknown>, send: Send = fetch): Promise<Answer<Term>> =>
  call<Term>(send, account, `/api/vendor/taxonomy/${store}`, "POST", { key, term });

/** "name" or "values.2", from what the server says about a term. */
export function termErrors(errors: Errors): Errors {
  return Object.fromEntries(Object.entries(errors).map(([field, code]) => {
    const [list, n] = field.split(".");
    return [list === "values" && n !== undefined ? `values.${n}` : list === "values" ? "values" : "name", code === "required" && /(Ar|En)$/.test(field) ? "other_language" : code];
  }));
}

// ---------------------------------------------------------------- Pictures (V058)

const drafts = (store: string) => `/api/files/of/${store}/product-picture`;
/** The product's pictures, or the person's own ones that no product has yet. */
export const readPictures = (account: string, store: string, product: string | null, send: Send = fetch): Promise<Answer<PictureBox>> =>
  call<PictureBox>(send, account, drafts(store) + (product ? "/" + product : ""), "GET");
export const deleteDraft = (account: string, { id, revision }: Picture, send: Send = fetch) => call<null>(send, account, `/api/files/${id}?revision=${revision}`, "DELETE");

/** What is wrong with a file before it is sent. */
export function pictureError(file: Pick<File, "type" | "size">, { mediaTypes, maxBytes }: PictureLimits): "wrong_type" | "too_large" | null {
  return !mediaTypes.includes(file.type) ? "wrong_type" : file.size > maxBytes ? "too_large" : null;
}

/** One picture, kept beside the form until the product is saved. Only this way of sending tells how far it is. The same key
 * again never saves a second one. */
export function uploadPicture(account: string, store: string, file: File, key: string, progress: (percent: number) => void): Promise<Answer<Picture>> {
  return new Promise(done => {
    const request = new XMLHttpRequest(), fail = (code: string, fields: Errors = {}) => done({ ok: false, code, fields });
    request.open("POST", drafts(store));
    request.timeout = 5 * 60_000;
    for (const [name, value] of Object.entries({ "Content-Type": file.type || "application/octet-stream", "X-File-Name": encodeURIComponent(file.name), "X-Upload-Key": key, ...forAccount(account) }))
      request.setRequestHeader(name, value);
    request.upload.onprogress = ({ loaded, total }) => progress(total ? Math.floor(loaded / total * 100) : 0);
    request.onload = () => {
      let body: { result?: Picture; error?: string; fields?: Errors } | null = null;
      try { body = JSON.parse(request.responseText); } catch { /* Not an answer of ours. */ }
      if (request.status < 300 && body?.result?.id) done({ ok: true, value: body.result });
      else fail(typeof body?.error === "string" ? body.error : request.status >= 500 || request.status < 400 ? "unconfirmed" : "failed", body?.fields);
    };
    request.onerror = request.ontimeout = request.onabort = () => fail("unconfirmed");
    request.send(file);
  });
}

// ---------------------------------------------------------------- What the person reads

export function refusalWords(refusal: Refusal, page: Locale): string {
  const t = (ar: string, en: string) => page === "ar" ? ar : en;
  switch (refusal) {
    case "invalid": return t("راجع الحقول المحددة ثم حاول مرة أخرى.", "Check the marked fields, then try again.");
    case "denied": return t("ليست لديك صلاحية لهذا التغيير.", "You do not have the right to do this.");
    case "missing": return t("لم يعد هذا المنتج موجودًا.", "This product no longer exists.");
    case "stale": return t("غيّر شخص آخر هذا المنتج في الوقت نفسه. تظهر تغييراته هنا الآن، وبقي ما كتبته أنت. راجعه ثم احفظ مرة أخرى.",
      "Somebody else changed this product at the same time. Their changes are here now, and yours are kept. Look through it, then save again.");
    case "options_apart": return t("أضاف شخص آخر خيارًا إلى هذا المنتج أو حذف خيارًا منه في الوقت نفسه. لا يظهر هذا التغيير هنا، وسيُفقد إذا حفظت مرة أخرى. للإبقاء عليه، غادر دون حفظ ثم افتح المنتج من جديد.",
      "Somebody else added or removed an option of this product at the same time. That change is not shown here, and it will be lost if you save again. To keep it, leave without saving and open the product again.");
    case "archived": return t("هذا المنتج مؤرشف، فلا يمكن تعديله.", "This product is archived, so it cannot be changed.");
    case "used": return t("حُفظ منتج من هذا النموذج من قبل. راجع قائمة منتجاتك.", "A product was already saved from this form. Look at your list of products.");
    case "stock_changed": return t("غيّرت عملية بيع الكمية قبل أن تحفظ. راجع الكمية المحددة ثم احفظ مرة أخرى.",
      "A sale changed the quantity before you saved. Check the marked quantity, then save again.");
    case "pictures": return t("تعذّر حفظ الصور الآن. حُفظ كل ما قبلها. حاول مرة أخرى.", "The images could not be saved just now. Everything before them is saved. Try again.");
    case "unconfirmed": return t("انقطع الاتصال، وقد يكون ما كتبته حُفظ. اضغط «تحقق وأكمل» قبل أن تغيّر شيئًا.",
      "The connection broke, so your words may have been saved. Press “Check and go on” before you change anything.");
    case "signed_out": return t("انتهت جلستك. سجّل الدخول في نافذة أخرى ثم حاول مرة أخرى. ما كتبته باقٍ هنا.",
      "Your session has ended. Sign in in another tab, then try again. Your words are still here.");
    case "other_account": return t("سُجّل الدخول الآن بحساب آخر في هذا المتصفح.", "Another account is signed in on this browser now.");
    case "failed": return t("تعذّر الحفظ الآن. ما كتبته باقٍ هنا. حاول مرة أخرى.", "This could not be saved just now. Your words are still here. Try again.");
  }
}

/** After a save that did not bring the product into the shop. `was`: it was there before. Traders buy from a supplier, customers from a vendor. */
export function savedWords(status: Product["status"], was: boolean, supplier: boolean, page: Locale): string {
  const t = (ar: string, en: string) => page === "ar" ? ar : en;
  if (status === "published") return supplier ? t("حُفظت التغييرات، ويراها التجار الآن.", "The changes are saved, and traders see them now.")
    : t("حُفظت التغييرات، ويراها العملاء الآن.", "The changes are saved, and customers see them now.");
  if (status === "waiting") return supplier ? t("حُفظت التغييرات. يراجع سوقك المنتج قبل أن يراه التجار.", "The changes are saved. Souqak checks the product before traders see it.")
    : t("حُفظت التغييرات. يراجع سوقك المنتج قبل أن يراه العملاء.", "The changes are saved. Souqak checks the product before customers see it.");
  if (was) return supplier ? t("حُفظ المنتج كمسودة، ولم يعد ظاهرًا للتجار.", "The product is saved as a draft, and traders no longer see it.")
    : t("حُفظ المنتج كمسودة، ولم يعد ظاهرًا للعملاء.", "The product is saved as a draft, and customers no longer see it.");
  return supplier ? t("حُفظت المسودة. لا يراها التجار قبل أن تنشرها.", "The draft is saved. Traders do not see it before you publish it.")
    : t("حُفظت المسودة. لا يراها العملاء قبل أن تنشرها.", "The draft is saved. Customers do not see it before you publish it.");
}

/** What stands under a box. `now` is the number in stock after a sale. Traders buy from a `supplier`. */
export function errorWords(field: string, code: string, page: Locale, now?: number | null, supplier = false): string {
  const t = (ar: string, en: string) => page === "ar" ? ar : en, name = field.split(".").at(-1)!;
  if (code === "other_language") return t("لا يقبل النظام اسمًا أو نصًا بلغة واحدة بعد. كتابتك صحيحة، ولم تُحفظ.", "Souqak does not accept words in one language yet. Yours are right, but they are not saved.");
  if (code === "too_long") return name === "sku" ? t("أقصى طول للرمز 64 حرفًا.", "A code has at most 64 characters.")
    : name === "description" ? t("أقصى طول للوصف 5000 حرف.", "A description has at most 5,000 characters.") : t("هذا النص أطول من المسموح.", "This text is too long.");
  if (name === "count") return code === "changed" ? t(`أصبحت الكمية ${now ?? 0} بعد عملية بيع. اكتب الكمية الصحيحة.`, `The quantity is ${now ?? 0} now, after a sale. Write the right one.`)
    : code === "below_held" ? supplier ? t("حجز التجار أكثر من هذه الكمية.", "Traders have reserved more than this.") : t("حجز العملاء أكثر من هذه الكمية.", "Customers have reserved more than this.")
    : code === "required" ? t("اكتب الكمية. اكتب 0 إذا نفدت.", "Write the quantity. Write 0 if there is none left.") : t("اكتب عددًا صحيحًا، مثل 25.", "Write a whole number, such as 25.");
  if (name === "minimum") return t("اكتب عددًا صحيحًا من 1 إلى 1,000,000، مثل 20.", "Write a whole number from 1 to 1,000,000, such as 20.");
  if (name === "sku") return code === "taken" ? t("هذا الرمز مستخدم. اكتب رمزًا آخر.", "This code is already in use. Write another one.") : t("في الرمز علامات لا يمكن حفظها.", "This code has characters that cannot be saved.");
  if (field.startsWith("specs")) return code === "required" ? t("أكمل هذه المواصفة أو احذفها.", "Complete this specification or remove it.") : t("لم تعد هذه المواصفة متاحة. احذفها.", "This specification is no longer available. Remove it.");
  if (field.startsWith("options")) return code === "too_many" ? t("أقصى عدد 3 خيارات و100 تركيبة.", "At most 3 options and 100 combinations.")
    : code === "missing" ? t("لم يعد هذا الخيار متاحًا. احذفه.", "This option is no longer available. Remove it.") : t("اختر قيمة واحدة على الأقل، أو أوقف الخيارات.", "Choose at least one value, or turn the options off.");
  if (name === "price") return code === "required" ? t("اكتب السعر.", "Write the price.") : t("اكتب السعر هكذا: 24.50", "Write the price like this: 24.50");
  if (name === "original") return code === "below_price" ? t("هذا السعر أقل من سعر البيع.", "This price is lower than the selling price.") : t("اكتب السعر هكذا: 24.50", "Write the price like this: 24.50");
  if (field.startsWith("rows")) return t("لم تعد هذه التركيبة متاحة. احذفها.", "This combination is no longer available. Remove it.");
  if ((sizes as readonly string[]).includes(name)) return t("اكتب رقمًا أكبر من صفر، مثل 0.25", "Write a number above zero, such as 0.25");
  if (name === "categoryId" || name === "brandId") return t("لم يعد هذا الاختيار متاحًا. اختر غيره.", "This choice is no longer available. Choose another one.");
  if (name === "name") return code === "required" ? t("اكتب اسم المنتج.", "Write the name of the product.") : t("في الاسم رموز لا يمكن حفظها.", "This name has characters that cannot be saved.");
  if (name === "description") return code === "required" ? t("اكتب وصف المنتج.", "Write a description of the product.") : t("في الوصف رموز لا يمكن حفظها.", "This description has characters that cannot be saved.");
  return t("هذا الحقل غير صحيح.", "This field is not right.");
}
