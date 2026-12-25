// The shipping of a store as its two pages show and change it: conditions and zones (V043), companies (V037 to V042).
// No server parts. The server checks everything again: lib/server/store-settings.ts.
import type { Locale, Text } from "./catalog.ts";
import { cityKey, cityName } from "./cities.ts";
import { money } from "./supplier-orders.ts";
import { amountText, minorOf } from "./supplier-quotes.ts";
import { call, type Failure, type Send } from "./vendor-documents.ts";
import { latinDigits } from "./vendor-register.ts";

export type Errors = Record<string, string>;
export type Checked<T> = { value: T } | { errors: Errors };
const checked = <T>(value: T, errors: Errors): Checked<T> => Object.keys(errors).length ? { errors } : { value };

export const shippingPage = (store: string) => "/vendor/settings/shipping" + (store && "?store=" + store);
export const companiesPage = (store: string) => "/vendor/settings/shipping/companies" + (store && "?store=" + store);

// ---------------------------------------------------------------- The conditions for the whole store

/** The page does not ask for `confirmFirst` and `notifyCustomer`, because nothing reads them yet, and not yet for the last three:
 * whether the store ships, and one price for everywhere. A server that does not know those three answers without them. */
export type Rules = { revision: string; freeFromMinor: number | null; maxGrams: number | null; daysFrom: number | null; daysTo: number | null; confirmFirst: boolean; notifyCustomer: boolean;
  enabled?: boolean; pricing?: "zone" | "flat"; flatMinor?: number | null };
export type RulesText = Record<"freeFrom" | "kilos" | "daysFrom" | "daysTo", string>;

export const rulesText = (rules: Rules | null): RulesText => ({
  freeFrom: amountText(rules?.freeFromMinor ?? null), kilos: String((rules?.maxGrams ?? 0) / 1000 || ""),
  daysFrom: String(rules?.daysFrom ?? ""), daysTo: String(rules?.daysTo ?? ""),
});

const plain = (text: string) => latinDigits(text).replace(/٫/g, ".").replace(/[,٬\s]/g, "");
/** "2.5" kilograms are 2500 grams. */
export function gramsOf(text: string): number | null {
  const [, whole, part = ""] = /^(\d{1,5})(?:\.(\d{1,3}))?$/.exec(plain(text)) ?? [];
  return whole === undefined ? null : Number(whole) * 1000 + Number(part.padEnd(3, "0"));
}
const wholeOf = (text: string) => /^\d{1,3}$/.test(plain(text)) ? Number(plain(text)) : null;

/** Null: left empty. Undefined: not a value that fits. */
function optional(text: string, read: (text: string) => number | null, least: number, most = Infinity) {
  if (!text.trim()) return null;
  const value = read(text);
  return value === null || value < least || value > most ? undefined : value;
}

export function readRules(text: RulesText, saved: Rules | null): Checked<Omit<Rules, "revision">> {
  const found = {
    freeFromMinor: optional(text.freeFrom, minorOf, 0), maxGrams: optional(text.kilos, gramsOf, 1, 10_000_000),
    daysFrom: optional(text.daysFrom, wholeOf, 0, 90), daysTo: optional(text.daysTo, wholeOf, 0, 90),
  };
  const errors: Errors = Object.fromEntries(Object.entries(found).filter(([, value]) => value === undefined).map(([name]) => [name, "invalid"]));
  const { daysFrom, daysTo } = found;
  if (daysFrom === null && daysTo !== null) errors.daysFrom = "required";
  if (daysTo === null && daysFrom !== null) errors.daysTo = "required";
  if (typeof daysFrom === "number" && typeof daysTo === "number" && daysTo < daysFrom) errors.daysTo = "invalid";
  // The server takes the whole form and gives what is missing its default. So what the page does not ask goes back as it was
  // saved: without the three, saving a weight would switch shipping back on and put a price for each zone.
  const kept = saved?.enabled === undefined ? {} : { enabled: saved.enabled, pricing: saved.pricing, flatMinor: saved.flatMinor };
  return checked({ ...found as Omit<Rules, "revision">, confirmFirst: saved?.confirmFirst ?? false, notifyCustomer: saved?.notifyCustomer ?? true, ...kept }, errors);
}

/** "3 - 5 days", as the page says it. */
export function daysWords(from: number, to: number, lang: Locale): string {
  if (to === 0) return lang === "ar" ? "في اليوم نفسه" : "The same day";
  const range = from === to ? String(to) : `${from} - ${to}`;
  if (lang === "en") return `${range} ${to === 1 ? "day" : "days"}`;
  if (from === to && to <= 2) return to === 1 ? "يوم واحد" : "يومان";
  return `${range} ${to < 3 ? "يوم" : to <= 10 ? "أيام" : "يومًا"}`;
}

// ---------------------------------------------------------------- Zones

/** `city` null: every city of the country that has no zone of its own. */
export type Zone = { id: string; revision: string; country: string; city: string | null; priceMinor: number; active: boolean };
export type ZoneText = { rest: boolean; city: string; price: string; active: boolean };

export const zoneText = (zone: Zone | null): ZoneText =>
  zone ? { rest: zone.city === null, city: zone.city ?? "", price: amountText(zone.priceMinor), active: zone.active } : { rest: false, city: "", price: "", active: true };
export const zoneName = ({ city }: Pick<Zone, "city">, lang: Locale) => city === null ? lang === "ar" ? "بقية المدن" : "All other cities" : cityName(city, lang);
export const countryName = (code: string, lang: Locale) => new Intl.DisplayNames([lang], { type: "region" }).of(code) ?? code;

/** Cities by their names, and what counts for the rest of a country after them. */
export const sortZones = (zones: readonly Zone[], lang: Locale) => [...zones].sort((a, b) =>
  Number(a.city === null) - Number(b.city === null) || zoneName(a, lang).localeCompare(zoneName(b, lang), lang));

type Place = Pick<Zone, "country" | "city">;
const samePlace = (a: Place, b: Place) => a.country === b.country && (a.city === null || b.city === null ? a.city === b.city : cityKey(a.city) === cityKey(b.city));

/** `zones` are all of the store: "Riyadh" and "الرياض" are one place. */
export function readZone(text: ZoneText, zone: Zone | null, zones: readonly Zone[]): Checked<Omit<Zone, "id" | "revision">> {
  const place = { country: zone?.country ?? "SA", city: text.rest ? null : text.city.trim() }, priceMinor = minorOf(text.price), errors: Errors = {};
  if (place.city === "") errors.city = "required";
  else if (zones.some(other => other.id !== zone?.id && samePlace(other, place))) errors.city = "duplicate";
  if (priceMinor === null) errors.priceMinor = text.price.trim() ? "invalid" : "required";
  return checked({ ...place, priceMinor: priceMinor!, active: text.active }, errors);
}

/** What shoppers of a zone meet without it. idle: nothing changes. rest: the price of the other cities. none: no delivery. last: no active zone is left. */
export function without(zone: Zone, zones: readonly Zone[]): { kind: "idle" | "none" | "last" } | { kind: "rest"; priceMinor: number } {
  if (!zone.active) return { kind: "idle" };
  const left = zones.filter(({ id, active }) => active && id !== zone.id);
  const rest = left.find(({ country, city }) => city === null && country === zone.country);
  return rest ? { kind: "rest", priceMinor: rest.priceMinor } : { kind: left.length ? "none" : "last" };
}

// ---------------------------------------------------------------- Companies

/** The names are those of the server, which writes them into the row. */
export const knownCompanies = {
  smsa: { ar: "سمسا", en: "SMSA" },
  dhl: { ar: "دي إتش إل", en: "DHL" },
  aramex: { ar: "أرامكس", en: "Aramex" },
  "saudi-post": { ar: "البريد السعودي", en: "Saudi Post" },
} satisfies Record<string, Text>;
export type Company = keyof typeof knownCompanies | "custom";
export const companyKeys = [...Object.keys(knownCompanies), "custom"] as Company[];
export const companyName = (company: Company, lang: Locale) => company === "custom" ? lang === "ar" ? "شركة أخرى" : "Another company" : knownCompanies[company][lang];

export const pricings = ["zone", "flat", "free-from"] as const;
export const carrierStates = ["active", "inactive", "setup"] as const;
export type CarrierState = typeof carrierStates[number];
export type Carrier = {
  id: string; revision: string; company: Company; nameAr: string; nameEn: string; active: boolean;
  /** setup: a known company whose number was not entered or does not look like one. */
  status: CarrierState;
  accountNumber: string | null; accountName: string | null;
  /** Only of a company that the store wrote down itself. */
  phone: string | null; email: string | null; notes: string | null; pricing: typeof pricings[number]; flatMinor: number | null; freeFromMinor: number | null;
  /** Kept by the server. The page does not ask: no company is connected, and shoppers do not choose one. */
  tracking: boolean; automaticCost: boolean; barcode: boolean; chosenBy: "customer" | "merchant";
  updatedAt: string;
};
export type CarrierText = Record<"accountNumber" | "accountName" | "name" | "phone" | "email" | "notes" | "amount", string> & { pricing: Carrier["pricing"]; active: boolean };

export const carrierName = ({ nameAr, nameEn }: Pick<Carrier, "nameAr" | "nameEn">, lang: Locale) => lang === "ar" ? nameAr || nameEn : nameEn || nameAr;
export const statusWords = (status: CarrierState, lang: Locale) => ({ active: { ar: "نشطة", en: "Active" }, inactive: { ar: "غير نشطة", en: "Inactive" }, setup: { ar: "تحتاج إعداد", en: "Needs setup" } })[status][lang];
/** What the shopper pays with this company. */
export function priceWords({ pricing, flatMinor, freeFromMinor }: Pick<Carrier, "pricing" | "flatMinor" | "freeFromMinor">, lang: Locale): string {
  if (pricing === "flat") return flatMinor ? money(flatMinor, lang) : lang === "ar" ? "مجاني" : "Free";
  const zone = lang === "ar" ? "سعر المنطقة" : "Zone price";
  return pricing === "zone" ? zone : zone + (lang === "ar" ? "، ومجاني من " : ", free from ") + money(freeFromMinor ?? 0, lang);
}

export const carrierText = (row: Carrier | null, lang: Locale): CarrierText => ({
  accountNumber: row?.accountNumber ?? "", accountName: row?.accountName ?? "", name: row ? carrierName(row, lang) : "", phone: row?.phone ?? "", email: row?.email ?? "", notes: row?.notes ?? "",
  pricing: row?.pricing ?? "zone", amount: amountText(row?.pricing === "flat" ? row.flatMinor : row?.pricing === "free-from" ? row.freeFromMinor : null), active: row?.active ?? true,
});

/** "050 123 4567", "+966 50 123 4567" and "00966501234567" are one number. Null when it is none. */
export function phoneOf(text: string): string | null {
  const clean = latinDigits(text).replace(/[\s().-]/g, "").replace(/^00/, "+").replace(/^(?=966\d{9})/, "+").replace(/^\+9660/, "+966")
    .replace(/^0(?=[1-9])/, "+966").replace(/^(?=5\d{8}$|9200\d{5}$)/, "+966");
  return /^\+[1-9]\d{6,14}$/.test(clean) ? clean : null;
}

/** The kept fields of a row, and what was typed. Another number of a company we know is checked again after saving. */
export function readCarrier(text: CarrierText, company: Company, row: Carrier | null, lang: Locale): Checked<object> {
  const errors: Errors = {}, none = (words: string) => words.trim() || null;
  const kept = { company, active: text.active, tracking: row?.tracking ?? false, automaticCost: row?.automaticCost ?? false, barcode: row?.barcode ?? false, chosenBy: row?.chosenBy ?? "customer" };
  if (company !== "custom") {
    const accountNumber = latinDigits(text.accountNumber).trim();
    if (!/^[A-Za-z0-9-]{4,60}$/.test(accountNumber)) errors.accountNumber = accountNumber ? "invalid" : "required";
    return checked({ ...kept, accountNumber, accountName: none(text.accountName) }, errors);
  }
  const name = text.name.trim(), amount = minorOf(text.amount), phone = text.phone.trim() ? phoneOf(text.phone) : null, email = none(text.email);
  if (!name) errors.nameAr = "required";
  if (text.phone.trim() && !phone) errors.phone = "invalid";
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.email = "invalid";
  const priced = text.pricing === "flat" ? "flatMinor" : text.pricing === "free-from" ? "freeFromMinor" : null;
  if (priced && amount === null) errors[priced] = text.amount.trim() ? "invalid" : "required";
  // One field for the name, as drawn. A name that nobody changed keeps both languages.
  const names = row && name === carrierName(row, lang) ? { nameAr: row.nameAr, nameEn: row.nameEn } : /[\u0600-\u06FF]/.test(name) ? { nameAr: name, nameEn: "" } : { nameAr: "", nameEn: name };
  return checked({ ...kept, ...names, phone, email, notes: none(text.notes), pricing: text.pricing, flatMinor: priced === "flatMinor" ? amount : null, freeFromMinor: priced === "freeFromMinor" ? amount : null }, errors);
}

/** The whole row again with another switch, for the switch in the list. */
export const switched = (row: Carrier, active: boolean, lang: Locale) => readCarrier({ ...carrierText(row, lang), active }, row.company, row, lang);

// ---------------------------------------------------------------- Saving

const api = (store: string, part: string) => `/api/vendor/store/${store}/${part}`;
/** The answer got lost, or the row is not the one this page knew: the server's own copy says whether the change is there all the same. */
const unsure = ({ code, fields }: Failure) => ["unconfirmed", "stale", "missing"].includes(code) || Object.values(fields).includes("duplicate");
const holds = (row: object | null | undefined, sent: object) => !!row && Object.entries(sent).every(([name, value]) => ((row as Record<string, unknown>)[name] ?? null) === (value ?? null));
/** Read again and not there: it was not saved, and nobody needs to guess. */
const settled = (failure: Failure): Failure => failure.code === "unconfirmed" ? { ...failure, code: "failed" } : failure;

/** `latest`: what the server has now, when that is something else than this page knew. */
export async function saveRules(account: string, store: string, saved: Rules | null, value: Omit<Rules, "revision">, send: Send = fetch):
  Promise<{ ok: true; rules: Rules } | Failure & { latest?: Rules | null }> {
  const address = api(store, "shipping");
  const answer = await call<Rules>(send, account, address, "POST", { revision: saved?.revision ?? "0", shipping: value });
  if (answer.ok) return { ok: true, rules: answer.value };
  if (!unsure(answer)) return answer;
  const now = await call<{ shipping: Rules | null }>(send, account, address, "GET");
  if (!now.ok) return answer;
  const latest = now.value.shipping;
  return latest && holds(latest, value) ? { ok: true, rules: latest } : { ...settled(answer), ...(latest?.revision !== saved?.revision && { latest }) };
}

type Row = { id: string; revision: string };
/** `rows` is the list as it stands after the change, null when nobody could read it. */
export type Changed<R> = { ok: true; row: R | null; rows: R[] } | Failure & { rows: R[] | null };

async function change<R extends Row>(send: Send, account: string, list: string, rows: readonly R[], id: string, body: Record<string, unknown>, arrived: (row: R | undefined) => boolean): Promise<Changed<R>> {
  const answer = await call<R | null>(send, account, "key" in body ? list : `${list}/${id}`, "POST", body);
  if (answer.ok) return { ok: true, row: answer.value, rows: [...rows.filter(row => row.id !== id), ...answer.value ? [answer.value] : []] };
  if (!unsure(answer)) return { ...answer, rows: null };
  const now = await call<{ rows: R[] }>(send, account, list, "GET");
  if (!now.ok) return { ...answer, rows: null };
  const row = now.value.rows.find(one => one.id === id);
  return arrived(row) ? { ok: true, row: row ?? null, rows: now.value.rows } : { ...settled(answer), rows: now.value.rows };
}

/** `key` belongs to one open form: the same form sent twice makes one row. */
export function saveZone(account: string, store: string, rows: readonly Zone[], zone: Zone | null, key: string, value: Omit<Zone, "id" | "revision">, send: Send = fetch) {
  return change(send, account, api(store, "zones"), rows, zone?.id ?? "z-" + key,
    zone ? { action: "edit", revision: zone.revision, zone: value } : { key, zone: value }, row => holds(row, value));
}
export const deleteZone = (account: string, store: string, rows: readonly Zone[], { id, revision }: Zone, send: Send = fetch) =>
  change(send, account, api(store, "zones"), rows, id, { action: "delete", revision }, row => !row);

/** A company we know becomes usable once its number looks like one. That check asks nobody: no company is connected yet. */
export async function saveCarrier(account: string, store: string, rows: readonly Carrier[], row: Carrier | null, key: string, value: object, send: Send = fetch): Promise<Changed<Carrier>> {
  const list = api(store, "carriers"), id = row?.id ?? "c-" + key;
  const saved = await change(send, account, list, rows, id, row ? { action: "edit", revision: row.revision, carrier: value } : { key, carrier: value }, now => holds(now, value));
  if (!saved.ok || saved.row?.status !== "setup") return saved;
  const looked = await change<Carrier>(send, account, list, saved.rows, id, { action: "test", revision: saved.row.revision }, now => !!now && now.status !== "setup");
  // It is saved either way. Without the check the list says that it needs setup, and saving again repeats it.
  return looked.ok ? looked : { ...saved, rows: looked.rows ?? saved.rows };
}
export const deleteCarrier = (account: string, store: string, rows: readonly Carrier[], { id, revision }: Carrier, send: Send = fetch) =>
  change(send, account, api(store, "carriers"), rows, id, { action: "delete", revision }, row => !row);

// ---------------------------------------------------------------- What the person reads

/** Why a change was not saved, and what to do. */
export function failureWords({ code }: Pick<Failure, "code">, lang: Locale): string {
  const [ar, en] = ({
    invalid: ["لم يُحفظ. راجع الخانات المحددة بالأحمر.", "Not saved. Check the fields marked in red."],
    stale: ["غيّرها شخص آخر قبل أن تحفظ. راجع القيم الحالية ثم احفظ.", "Someone else changed this before you saved. Check the current values, then save."],
    missing: ["حذفها شخص آخر قبلك.", "Someone else deleted this before you."],
    denied: ["ليس لديك إذن لتغيير الشحن. اطلبه من مالك المتجر.", "You do not have permission to change shipping. Ask the owner of the store."],
    closed: ["متجرك مغلق حاليًا، ولا يمكن تغيير شيء فيه.", "Your store is closed at the moment. Nothing in it can be changed."],
    signed_out: ["انتهى تسجيل دخولك. ادخل من جديد ثم احفظ.", "You are signed out. Sign in again, then save."],
    other_account: ["سُجّل الدخول الآن بحساب آخر في هذا المتصفح. حدّث الصفحة.", "Another account is signed in on this browser now. Reload the page."],
    unconfirmed: ["لم نستطع التأكد من الحفظ. تحقق من اتصالك ثم احفظ مرة أخرى.", "We could not confirm that this was saved. Check your connection, then save again."],
  } as Record<string, [string, string]>)[code] ?? ["لم يُحفظ. حاول مرة أخرى.", "Not saved. Try again."];
  return lang === "ar" ? ar : en;
}

/** What is wrong with one field, by the names of the server. */
export function fieldWords(field: string, code: string | undefined, lang: Locale): string | undefined {
  if (!code) return undefined;
  const [ar, en] = ({
    freeFromMinor: ["اكتب المبلغ بالأرقام، مثل 200 أو 199.50.", "Write the amount in numbers, such as 200 or 199.50."],
    maxGrams: ["اكتب وزنًا من 0.001 إلى 10000 كجم.", "Write a weight from 0.001 to 10,000 kg."],
    daysFrom: ["اكتب عددًا من 0 إلى 90.", "Write a number from 0 to 90."],
    daysTo: ["اكتب عددًا من 0 إلى 90، لا يقل عن الأول.", "Write a number from 0 to 90, not below the first."],
    city: code === "duplicate" ? ["توصل إلى هذا المكان بالفعل. عدّل منطقته من القائمة.", "You deliver to this place already. Change its zone in the list."] : ["اختر المدينة أو اكتبها.", "Choose or type a city."],
    accountNumber: ["اكتب رقم الحساب: من 4 إلى 60 حرفًا إنجليزيًا أو رقمًا، بلا مسافات.", "Write the account number: 4 to 60 letters or digits, without spaces."],
    company: ["أضفت هذه الشركة من قبل. عدّلها من القائمة.", "You added this company already. Change it in the list."],
    nameAr: ["اكتب اسم الشركة.", "Write the name of the company."],
    phone: ["اكتب رقمًا صحيحًا، مثل 0501234567.", "Write a real number, such as 0501234567."],
    email: ["اكتب بريدًا صحيحًا، مثل name@example.com.", "Write a real email address, such as name@example.com."],
    flatMinor: ["اكتب السعر بالأرقام، مثل 25.", "Write the price in numbers, such as 25."],
    priceMinor: ["اكتب سعر التوصيل بالأرقام، مثل 25. اكتب 0 إذا كان مجانيًا.", "Write the delivery price in numbers, such as 25. Write 0 if it is free."],
  } as Record<string, [string, string]>)[field] ?? ["راجع هذه الخانة.", "Check this field."];
  return lang === "ar" ? ar : en;
}
