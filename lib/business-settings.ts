// What a supplier or a factory tells others about itself (its public profile): what stands in the boxes, what is sent, and the owner's
// yes to be listed. The rules are the server's, in lib/server/business-profile.ts. No words of a screen here, and no server parts.
import type { Locale } from "./catalog.ts";
import { categories as shopCategories } from "./labels.ts";
import type { BusinessProfile, Label, Side } from "./server/business-profile.ts";
import { digits, minorOf, riyals, settle, shownIn, type NoticeKind } from "./settings.ts";
import { call, type Answer, type Send } from "./vendor-documents.ts";

export type { BusinessProfile, Label, Side };
/** Who has these settings. An investor is never listed and has no public profile. */
export type Party = Side | "investor";

/** The most the server takes: characters of one text, and texts of one list. */
export const mostLetters = 100, mostItems = 20;

/** What stands in the boxes. Numbers stay text, so that a half-written one stays as it was typed. `product` and `capability` are the
 * boxes that add to a list: what still stands there is saved too, so that nobody loses a word they did not add. */
export type Form = {
  nameAr: string; nameEn: string; city: string; category: string; leadDays: string; minimum: string;
  products: Label[]; product: string; capabilities: Label[]; capability: string;
};
export type Box = Exclude<keyof Form, "product" | "capability">;
export type Wrong = Partial<Record<Box, string>>;

// ---------------------------------------------------------------- One box for two languages

/** Words whose translation is known, offered while somebody types. Anything else can be typed as well. */
export const cities: Label[] = [
  ["الرياض", "Riyadh"], ["جدة", "Jeddah"], ["مكة المكرمة", "Makkah"], ["المدينة المنورة", "Madinah"], ["الدمام", "Dammam"], ["الخبر", "Khobar"],
  ["الظهران", "Dhahran"], ["الجبيل", "Jubail"], ["القطيف", "Qatif"], ["الأحساء", "Al Ahsa"], ["الطائف", "Taif"], ["ينبع", "Yanbu"],
  ["بريدة", "Buraydah"], ["عنيزة", "Unaizah"], ["الخرج", "Al Kharj"], ["حائل", "Hail"], ["تبوك", "Tabuk"], ["أبها", "Abha"],
  ["خميس مشيط", "Khamis Mushait"], ["جازان", "Jazan"], ["نجران", "Najran"], ["الباحة", "Al Baha"], ["سكاكا", "Sakaka"], ["عرعر", "Arar"],
].map(([ar, en]) => ({ ar: ar!, en: en! }));
export const categories: Label[] = shopCategories.map(({ ar, en }) => ({ ar, en }));

/** One language is enough: the other one says the same then, because the server lists only what stands in both. */
const both = (ar: string, en: string): Label | null => {
  const [a, e] = [ar.trim(), en.trim()];
  return a || e ? { ar: a || e, en: e || a } : null;
};

/** The text of one box. Unchanged words keep their translation and a known word brings one. Any other new text stands for both languages:
 * the old translation would name something else, such as Riyadh beside جدة. */
export function labelOf(typed: string, stored: Label | undefined, lang: Locale, known: Label[] = []): Label | null {
  const words = typed.trim(), small = words.toLowerCase();
  if (!words) return null;
  if (stored && words === shownIn(stored, lang)) return both(stored.ar, stored.en);
  return known.find(({ ar, en }) => ar === words || en.toLowerCase() === small) ?? { ar: words, en: words };
}

/** The list with what was typed, without a second one of the same. A comma stands between two, but not inside a number. */
export function added(list: Label[], typed: string, lang: Locale): Label[] {
  const next = [...list], shown = (one: Label) => shownIn(one, lang).toLowerCase();
  for (const part of typed.split(/\s*(?:،|,(?!\d)|\n)\s*/)) {
    const one = labelOf(part, undefined, lang);
    if (one && !next.some(other => shown(other) === shown(one))) next.push(one);
  }
  return next;
}
export const separates = (typed: string) => /،|,(?!\d)|\n/.test(typed);

// ---------------------------------------------------------------- The boxes

/** The same words in both languages were written once. They stand in the box of their own script. */
const names = (name: Label | undefined): [string, string] =>
  !name ? ["", ""] : name.ar !== name.en ? [name.ar, name.en] : /[\u0600-\u06FF]/.test(name.ar) ? [name.ar, ""] : ["", name.en];

export function formOf({ kind, fields }: BusinessProfile, lang: Locale, registered?: Label): Form {
  const [nameAr, nameEn] = names(fields.name ?? registered), text = (value: number | undefined) => value === undefined ? "" : String(value);
  return {
    nameAr, nameEn, city: shownIn(fields.city, lang), category: shownIn(fields.category, lang), leadDays: text(fields.leadDays),
    minimum: kind === "factory" ? text(fields.minimumUnits) : fields.minimumHalalas === undefined ? "" : riyals(fields.minimumHalalas),
    products: fields.products ?? [], product: "", capabilities: fields.capabilities ?? [], capability: "",
  };
}

/** 1,000 and ١٬٠٠٠ are 1000. Null: not a whole number. */
export function wholeOf(typed: string): number | null {
  const plain = digits(typed).replace(/[\s,\u066C]/g, "");
  return /^\d{1,9}$/.test(plain) ? Number(plain) : null;
}

type Fields = BusinessProfile["fields"];
/** Null takes a field out. */
export type Changes = { [Name in keyof Fields]?: Fields[Name] | null };

const plain = (value: unknown) => JSON.stringify(Array.isArray(value) && !value.length ? null : value ?? null);

/** What saving would send: only what is different from what is stored. Or the boxes that cannot be sent. */
export function readForm({ kind, fields }: BusinessProfile, form: Form, lang: Locale): { wrong: Wrong; changes?: undefined } | { wrong?: undefined; changes: Changes } {
  const wrong: Wrong = {}, long = ({ ar, en }: Label) => ar.length > mostLetters || en.length > mostLetters;
  const text = (box: Box, value: Label | null) => {
    if (value && long(value)) wrong[box] = "too_long";
    return value;
  };
  const list = (box: "products" | "capabilities", typed: string) => {
    const all = added(form[box], typed, lang);
    if (all.length > mostItems) wrong[box] = "too_large"; else if (all.some(long)) wrong[box] = "too_long";
    return all;
  };
  const number = (box: "leadDays" | "minimum", least: number, most: number, read = wholeOf) => {
    const value = form[box].trim() ? read(form[box]) : null;
    if (form[box].trim() && (value === null || value < least || value > most)) wrong[box] = "invalid";
    return value;
  };
  const wanted: Changes = {
    name: text(form.nameAr.trim() ? "nameAr" : "nameEn", both(form.nameAr, form.nameEn)),
    city: text("city", labelOf(form.city, fields.city, lang, cities)),
    products: list("products", form.product),
    ...(kind === "factory"
      ? { capabilities: list("capabilities", form.capability), leadDays: number("leadDays", 1, 365), minimumUnits: number("minimum", 1, 10_000_000) }
      : { category: text("category", labelOf(form.category, fields.category, lang, categories)), minimumHalalas: number("minimum", 0, 100_000_000_000, minorOf) }),
  };
  if (Object.keys(wrong).length) return { wrong };
  return { changes: Object.fromEntries(Object.entries(wanted).filter(([name, value]) => plain(value) !== plain(fields[name as keyof Fields]))) };
}

/** The server's names of the fields, where a box has another one. */
const boxes: Record<string, Box> = { name: "nameAr", minimumHalalas: "minimum", minimumUnits: "minimum" };
const order: Box[] = ["nameAr", "nameEn", "city", "category", "minimum", "leadDays", "capabilities", "products"];
export const wrongOf = (fields: Record<string, string>): Wrong =>
  Object.fromEntries(Object.entries(fields).map(([name, code]) => [boxes[name] ?? name, code]).filter(([box]) => order.includes(box as Box)));
/** The first box with a mistake, from top to bottom. */
export const firstWrong = (wrong: Wrong) => order.find(box => wrong[box]);

export type Need = "name" | "city" | "category" | "capabilities" | "leadDays" | "minimum";
const needs: Record<Side, Need[]> = { supplier: ["name", "city", "category", "minimum"], factory: ["name", "city", "capabilities", "leadDays", "minimum"] };
/** What is still empty and needed before the business can be listed, as directory.draft_missing counts it. It follows the boxes, so that
 * it gets shorter while somebody fills them in. */
export const needed = (side: Side, form: Form): Need[] => needs[side].filter(name =>
  name === "name" ? !(form.nameAr + form.nameEn).trim() : name === "capabilities" ? !form.capabilities.length && !form.capability.trim() : !form[name].trim());

// ---------------------------------------------------------------- Saving, agreeing and stopping

type Own = { account: string; store: string };
const post = (own: Own, side: Side, body: unknown, send: Send) => call<BusinessProfile>(send, own.account, address(side, own.store), "POST", body);
const look = (own: Own, side: Side, send: Send) => () => call<BusinessProfile>(send, own.account, address(side, own.store), "GET");
const address = (side: Side, store: string) => `/api/${side}/profile/${encodeURIComponent(store)}`;

/** A saved change takes the business out of the list until the owner agrees again: their yes counts for the version they saw. */
export async function saveProfile(own: Own, before: BusinessProfile, changes: Changes, send: Send = fetch): Promise<Answer<BusinessProfile>> {
  if (!Object.keys(changes).length) return { ok: true, value: before };
  return settle(await post(own, before.kind, { action: "save", revision: before.revision, profile: changes }, send), look(own, before.kind, send), before.revision,
    now => now.revision !== before.revision && Object.entries(changes).every(([name, value]) => plain(now.fields[name as keyof Fields]) === plain(value)));
}

/** The owner's yes to exactly this version. */
export const agreeToList = async (own: Own, seen: BusinessProfile, send: Send = fetch): Promise<Answer<BusinessProfile>> =>
  settle(await post(own, seen.kind, { action: "list", revision: seen.revision }, send), look(own, seen.kind, send), seen.revision,
    now => now.listed && now.revision === seen.revision);

/** Takes the yes back at once, whatever was changed since. */
export const stopListing = async (own: Own, seen: BusinessProfile, send: Send = fetch): Promise<Answer<BusinessProfile>> =>
  settle(await post(own, seen.kind, { action: "unlist" }, send), look(own, seen.kind, send), seen.revision, now => !now.listed);

// ---------------------------------------------------------------- Notices

/** The server answers with the kinds of every side. Those of the others would be switches that change nothing here. */
const noticesOf = (side: Party, kinds: NoticeKind[]) => kinds.filter(({ kind }) => kind.startsWith(side + "."));
/** The server's topics that have a card of their own, in the order of the page. */
export const noticeTopics = ["orders", "quotes", "production", "stores", "payments", "stock", "messages", "reports"] as const;
export type NoticeTopic = typeof noticeTopics[number] | "others";
/** A card for each topic with a row. A topic that is new on the server comes last, so that no switch is ever lost. */
export function noticeCards(side: Party, kinds: NoticeKind[]): { topic: NoticeTopic; rows: NoticeKind[] }[] {
  const own = noticesOf(side, kinds), named = (topic: string) => (noticeTopics as readonly string[]).includes(topic);
  return [...noticeTopics.map(topic => ({ topic, rows: own.filter(row => row.topic === topic) })), { topic: "others" as const, rows: own.filter(row => !named(row.topic)) }].filter(({ rows }) => rows.length);
}
