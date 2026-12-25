// The product page (W022, W023, W025, W026, W028, W029, W030) as the browser sees it: the choice, the calls and what the person reads.
import type { Locale } from "./catalog.ts";
import { forAccount } from "./for-account.ts";
import { availableValues, chooseCombination, type Picked } from "./option-choice.ts";
import type { PublicProduct } from "./server/catalog-search.ts";
import { deviceLines, readStored, refusedWords, type Refused, type ShopProduct } from "./shop-basket.ts";

type Send = (address: string, init?: RequestInit) => Promise<Response>;
type Words = readonly [ar: string, en: string];

type Value = { id: string; nameAr: string; nameEn: string; colour: string | null };
type Combination = { id: string; valueIds: string[]; priceMinor: number; originalPriceMinor: number; soldOut: boolean };
/** Either a text in both languages, or `yes` for a plain yes or no. */
type Specification = {
  groupAr: string | null; groupEn: string | null; labelAr: string; labelEn: string;
  textAr: string | null; textEn: string | null; yes: boolean | null;
};
/** The part of souqak.public_product() that this page shows. */
export type Details = {
  soldOut: boolean;
  options: { slug: string; nameAr: string; nameEn: string; values: Value[] }[];
  combinations: Combination[];
  specifications: Specification[];
  /** Null: the store said nothing. An empty list: it confirmed that there are none. */
  warnings: { titleAr: string; titleEn: string; textAr: string; textEn: string }[] | null;
};
/** Without a database nobody can enter options, specifications or warnings. */
export const noDetails: Details = { soldOut: false, options: [], combinations: [], specifications: [], warnings: null };

export const productAddress = (slug: string) => "/product/" + slug;
/** A text in the reader's language, or in the only one the store wrote: the server answers "" for a language nobody wrote. */
export const inWords = (text: { ar: string | null; en: string | null }, lang: Locale) => (lang === "ar" ? text.ar || text.en : text.en || text.ar) ?? "";
export const named = (thing: { nameAr: string; nameEn: string }, lang: Locale) => inWords({ ar: thing.nameAr, en: thing.nameEn }, lang);

/** The store by its name. Null where the list has only its short label. The basket is the one place that turns that into a name. */
export const storeOf = (product: ShopProduct, lang: Locale) =>
  product.storeAr === undefined ? null : deviceLines({ [product.slug]: 1 }, [product], {}, lang)[0]!.store;

/** Which values of an option can be chosen now. An option asks only those before it, so that everything for sale can be
 * reached: first the colour, then the sizes that this colour has. */
export function openValues(details: Details, picked: Picked, option: string): Set<string> {
  const before = details.options.slice(0, Math.max(0, details.options.findIndex(({ slug }) => slug === option)));
  return availableValues(details, Object.fromEntries(before.map(({ slug }) => [slug, picked[slug]])), option);
}

/** A press on one value. A later choice stays only where it can still be bought. Otherwise it is asked again: the page
 * never chooses another size for somebody. */
export function pick(details: Details, picked: Picked, option: string, value: string): Picked {
  if (!openValues(details, picked, option).has(value)) return picked;
  const next: Record<string, string> = {};
  for (const { slug } of details.options) {
    const wanted = slug === option ? value : picked[slug];
    if (wanted && openValues(details, next, slug).has(wanted)) next[slug] = wanted;
  }
  return next;
}

/** The page opens with something that can be bought, as drawn. `wanted` is the combination in the address. If that one
 * is sold out now, what is left of it stays and the rest is asked. */
export function firstPick(details: Details, wanted?: string | null): Picked {
  const from = details.combinations.find(({ id }) => id === wanted) ?? details.combinations.find(({ soldOut }) => !soldOut);
  let picked: Picked = {};
  details.options.forEach(({ slug }, at) => { if (from) picked = pick(details, picked, slug, from.valueIds[at]!); });
  return picked;
}

export type Offer = {
  state: "ready" | "choose" | "sold_out";
  /** What the basket needs. Null for a product without options, and while something is still to be chosen. */
  optionId: string | null;
  /** The addresses of the options that are still to be chosen. */
  missing: string[];
  priceMinor: number; originalMinor: number;
  /** The choice is not finished and the rest costs more or less: this is the lowest price of it. */
  from: boolean;
};

/** What the page offers for the choice made so far. */
export function offerOf(product: Pick<ShopProduct, "priceHalalas" | "originalHalalas">, details: Details, picked: Picked): Offer {
  const listed = { optionId: null, missing: [], priceMinor: product.priceHalalas, originalMinor: product.originalHalalas, from: false };
  if (details.soldOut) return { ...listed, state: "sold_out" };
  if (!details.options.length) return { ...listed, state: "ready" };
  const choice = chooseCombination(details, picked);
  if (choice.state === "found" || choice.state === "sold_out") {
    const { id, priceMinor, originalPriceMinor } = choice.combination;
    return { state: choice.state === "found" ? "ready" : "sold_out", optionId: choice.state === "found" ? id : null, missing: [], priceMinor, originalMinor: originalPriceMinor, from: false };
  }
  const left = details.combinations.filter(({ soldOut, valueIds }) => !soldOut
    && details.options.every(({ slug }, at) => !picked[slug] || valueIds[at] === picked[slug]));
  const lowest = left.reduce<Combination | null>((low, one) => low && low.priceMinor <= one.priceMinor ? low : one, null);
  if (!lowest) return { ...listed, state: "sold_out" };
  return { state: "choose", optionId: null, missing: choice.state === "incomplete" ? choice.missing : [], priceMinor: lowest.priceMinor, originalMinor: lowest.originalPriceMinor,
    from: left.some(({ priceMinor }) => priceMinor !== lowest.priceMinor) };
}

/** What each value of an option would cost with the rest of the choice. Empty when they all cost the same. */
export function valuePrices(details: Details, picked: Picked, option: string): Map<string, number> {
  const prices = new Map<string, number>();
  for (const value of openValues(details, picked, option)) {
    const choice = chooseCombination(details, pick(details, picked, option, value));
    if (choice.state === "found") prices.set(value, choice.combination.priceMinor);
  }
  return new Set(prices.values()).size > 1 ? prices : new Map();
}

/** "20" for a price that was a fifth higher. 0 when there is nothing to say. */
export const percentOff = (priceMinor: number, originalMinor: number) =>
  originalMinor > priceMinor ? Math.round((1 - priceMinor / originalMinor) * 100) : 0;

/** Five stars, each full, half or empty. The exact number stands beside them. */
export const starFills = (rating: number) => [1, 2, 3, 4, 5].map(at => rating >= at ? 1 : rating >= at - 0.5 ? 0.5 : 0);

/** The most of one line that a basket takes. */
export const most = 99;

const joined = (words: string[], lang: Locale) => words.join(lang === "ar" ? "، " : ", ");

/** "Blue, M" */
export const choiceWords = ({ options }: Details, picked: Picked, lang: Locale) =>
  joined(options.flatMap(({ slug, values }) => values.filter(({ id }) => id === picked[slug]).map(value => named(value, lang))), lang);

/** Why it cannot go into the basket now, beside the buttons. Null: it can. `inBasket` is what lies there of this choice. */
export function whyNot({ offer, details, visitor, inBasket }: {
  offer: Offer; details: Details; visitor: "closed" | "out" | "in"; inBasket: number;
}, lang: Locale): string | null {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  if (offer.state === "sold_out") return t("نفد من المخزون الآن.", "Out of stock now.");
  if (offer.state === "choose") {
    const names = joined(details.options.filter(({ slug }) => offer.missing.includes(slug)).map(option => named(option, lang)), lang);
    return t(`اختر أولًا: ${names}.`, `Choose first: ${names}.`);
  }
  if (details.options.length && visitor === "closed") return t("لا يمكن طلب منتج له خيارات هنا بعد.", "A product with options cannot be ordered here yet.");
  if (details.options.length && visitor === "out") return t("سجّل الدخول لتضيف ما اخترته. السلة على هذا الجهاز لا تحفظ الخيارات بعد.",
    "Sign in to add your choice. The basket on this device cannot keep options yet.");
  if (inBasket >= most) return t(`في سلتك ${most} قطعة منه، وهذا هو الحد الأقصى.`, `Your basket holds ${most} of it, which is the most.`);
  return null;
}

/** Why the basket refused. A product that got options while the page was open is chosen on this same page. */
export function basketWords(refused: Refused, lang: Locale): string {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  if (refused === "choose_option") return t("تغيّرت خيارات هذا المنتج. حمّل الصفحة من جديد ثم اختر مرة أخرى.", "The options of this product changed. Load the page again, then choose once more.");
  return refusedWords(refused, lang);
}

async function read(send: Send, address: string, init?: RequestInit): Promise<{ status: number; result: unknown; error: unknown } | null> {
  try {
    const response = await send(address, { credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(20_000), ...init });
    const { result, error } = await response.json();
    return { status: response.status, result, error };
  } catch {
    // No answer, or one that is not ours.
    return null;
  }
}

const hearts = ["signed_out", "other_account", "denied", "missing", "full"] as const;
export type HeartProblem = typeof hearts[number] | "failed" | "unconfirmed";

/** Saves the product for the account that the page was drawn for, or takes it back. It answers how it is now, and only
 * after the server said so: a lost answer is read again. */
export async function setHeart(account: string, slug: string, saved: boolean, send: Send = fetch): Promise<{ saved: boolean } | { problem: HeartProblem }> {
  const answer = await read(send, "/api/account/saved", {
    method: "POST", headers: { "Content-Type": "application/json", ...forAccount(account) }, body: JSON.stringify({ slug, saved }),
  });
  if (answer?.status === 200 && answer.result && typeof answer.result === "object") return { saved };
  const known = hearts.find(code => code === answer?.error);
  if (known) return { problem: known };
  // The basket names every saved product at once. The list of saved products comes in parts.
  const now = await readStored(send, account);
  if (!("value" in now)) return { problem: hearts.find(code => code === now.refused) ?? "unconfirmed" };
  return now.value.items.some(item => item.slug === slug && item.saved) === saved ? { saved } : { problem: "failed" };
}

export function heartWords(problem: HeartProblem, lang: Locale): string {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  switch (problem) {
    case "signed_out": return t("انتهت جلستك. سجّل الدخول ثم حاول مرة أخرى.", "Your session has ended. Sign in, then try again.");
    case "other_account": return t("سُجّل الدخول الآن بحساب آخر في هذا المتصفح. لم يتغير شيء.", "Another account is signed in on this browser now. Nothing was changed.");
    case "denied": return t("لا يمكن لهذا الحساب حفظ المنتجات.", "This account cannot save products.");
    case "missing": return t("لم يعد هذا المنتج معروضًا للبيع.", "This product is no longer for sale.");
    case "full": return t("لديك 500 منتج في المفضلة، وهذا هو الحد الأقصى.", "You have 500 favourites, which is the most.");
    case "failed": return t("لم يتغير شيء في المفضلة. حاول مرة أخرى.", "Your favourites did not change. Try again.");
    case "unconfirmed": return t("انقطع الاتصال، ولا نعرف إن حُفظ التغيير. حاول مرة أخرى، ولن يُضاف مرتين.",
      "The connection broke, so we do not know whether the change was saved. Try again: it is not added twice.");
  }
}

/** A text that a store wrote: one line is one paragraph, and lines that start with "- " are a list. */
export function textBlocks(text: string): ({ text: string } | { list: string[] })[] {
  const blocks: ({ text: string } | { list: string[] })[] = [];
  for (const line of text.split(/\r?\n/).map(line => line.trim()).filter(Boolean)) {
    const entry = /^- +(.+)$/.exec(line)?.[1], last = blocks.at(-1);
    if (!entry) blocks.push({ text: line });
    else if (last && "list" in last) last.list.push(entry);
    else blocks.push({ list: [entry] });
  }
  return blocks;
}

function said({ yes, textAr, textEn }: Specification, lang: Locale): string {
  if (yes !== null) return lang === "ar" ? yes ? "نعم" : "لا" : yes ? "Yes" : "No";
  return inWords({ ar: textAr, en: textEn }, lang);
}

type Line = { label: string; text: string; yes: boolean | null };
/** The specifications under the names of their groups, in the order of the store. Null: lines without a group. */
export function specificationGroups(lines: Specification[], lang: Locale): { name: string | null; lines: Line[] }[] {
  const groups = new Map<string | null, Line[]>();
  for (const line of lines) {
    const name = inWords({ ar: line.groupAr, en: line.groupEn }, lang) || null;
    groups.set(name, [...groups.get(name) ?? [], { label: inWords({ ar: line.labelAr, en: line.labelEn }, lang), text: said(line, lang), yes: line.yes }]);
  }
  return [...groups].map(([name, lines]) => ({ name, lines }));
}

export type Compared = { product: ShopProduct; details: Details };

type Name = { ar: string | null; en: string | null };
const nameKey = ({ ar, en }: Name) => `${ar ?? ""}|${en ?? ""}`.toLowerCase();

/** One store writes "Material" in one language and another in both. That is the same name, unless the word fits two of them:
 * "الحجم" may be "Size" or "Volume", and nobody guesses which. */
function fullNames(names: Name[]): (name: Name) => Name {
  const full = names.filter(({ ar, en }) => ar && en);
  return name => {
    if (name.ar && name.en) return name;
    const word = (name.ar || name.en || "").toLowerCase(), same = full.filter(({ ar, en }) => (name.ar ? ar : en)!.toLowerCase() === word);
    return same.length && same.every(one => nameKey(one) === nameKey(same[0]!)) ? same[0]! : name;
  };
}

/** One row for each specification that any of the products names, with what each of them says. Null: its store did not
 * say, which is not "no". Two stores that use the same words mean the same thing. */
export function compareRows(products: Pick<Compared, "details">[], lang: Locale): { label: string; cells: (string | null)[] }[] {
  const labelOf = (line: Specification): Name => ({ ar: line.labelAr, en: line.labelEn }), groupOf = (line: Specification): Name => ({ ar: line.groupAr, en: line.groupEn });
  const all = products.flatMap(({ details }) => details.specifications), fullLabel = fullNames(all.map(labelOf)), fullGroup = fullNames(all.map(groupOf));
  const columns = products.map(({ details }) => details.specifications.map(line => {
    const label = fullLabel(labelOf(line)), group = fullGroup(groupOf(line));
    return { name: nameKey(label), label: inWords(label, lang), under: group.en || group.ar, group: inWords(group, lang), text: said(line, lang) };
  }));
  // "Size" under Screen and "Size" under Battery are two rows, when one product names both.
  const twice = new Set(columns.flatMap(lines => lines.filter(({ name, under }) => lines.some(other => other.name === name && other.under !== under)).map(({ name }) => name)));
  const rows = new Map<string, { label: string; cells: (string | null)[] }>();
  columns.forEach((lines, column) => {
    for (const { name, label, under, group, text } of lines) {
      const apart = twice.has(name), key = apart ? `${under}|${name}` : name;
      const row = rows.get(key) ?? { label: apart && group ? `${group}: ${label}` : label, cells: products.map(() => null) };
      rows.set(key, row);
      const cell = row.cells[column];
      row.cells[column] = cell ? joined([cell, text], lang) : text;
    }
  });
  return [...rows.values()];
}

const lists = ["options", "combinations", "specifications"] as const;

/** Another product for the comparison, as it is for sale now. */
export async function readCompared(slug: string, send: Send = fetch): Promise<Compared | { problem: "gone" | "failed" }> {
  const [listed, told] = await Promise.all([
    read(send, "/api/catalog/products?" + new URLSearchParams({ slug })), read(send, "/api/catalog/options/" + encodeURIComponent(slug)),
  ]);
  if (told?.status === 404 && told.error === "missing") return { problem: "gone" };
  const details = told?.result as Details | null | undefined;
  if (listed?.status !== 200 || !Array.isArray(listed.result) || told?.status !== 200 || !lists.every(list => Array.isArray(details?.[list]))) return { problem: "failed" };
  const product = (listed.result as PublicProduct[]).find(product => product.slug === slug);
  return product ? { product, details: details! } : { problem: "gone" };
}

export type SharePlace = { name: Words; address: ((url: string, words: string) => string) | null };
const part = encodeURIComponent;
/** In the order of the drawing. Without an address the place takes no link from a page: the link is copied instead. */
export const sharePlaces: Record<"instagram" | "whatsapp" | "x" | "facebook" | "linkedin" | "messenger", SharePlace> = {
  instagram: { name: ["إنستغرام", "Instagram"], address: null },
  whatsapp: { name: ["واتساب", "WhatsApp"], address: (url, words) => `https://wa.me/?text=${part(`${words} ${url}`)}` },
  x: { name: ["X (تويتر)", "X (Twitter)"], address: (url, words) => `https://twitter.com/intent/tweet?text=${part(words)}&url=${part(url)}` },
  facebook: { name: ["فيسبوك", "Facebook"], address: url => `https://www.facebook.com/sharer/sharer.php?u=${part(url)}` },
  linkedin: { name: ["لينكد إن", "LinkedIn"], address: url => `https://www.linkedin.com/sharing/share-offsite/?url=${part(url)}` },
  messenger: { name: ["ماسنجر", "Messenger"], address: null },
};
