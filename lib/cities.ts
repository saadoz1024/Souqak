// The cities of Saudi Arabia under every spelling people use. A store that sends to "الرياض" also sends to
// "Riyadh". The database has the same list in souqak.city_key: tests/cities.test.ts holds the two together.
import type { Locale, Text } from "./catalog.ts";

export type City = { key: string; name: Text; also: readonly string[] };

/** Large cities first: this is the order in which a person sees them. */
export const cities: readonly City[] = [
  { key: "riyadh", name: { ar: "الرياض", en: "Riyadh" }, also: ["رياض", "Ar Riyadh", "Al Riyadh", "Riyad"] },
  { key: "jeddah", name: { ar: "جدة", en: "Jeddah" }, also: ["Jiddah", "Jedda", "Jidda"] },
  { key: "makkah", name: { ar: "مكة المكرمة", en: "Makkah" }, also: ["مكة", "Mecca", "Makka", "Makkah Al Mukarramah"] },
  { key: "madinah", name: { ar: "المدينة المنورة", en: "Madinah" }, also: ["المدينة", "Medina", "Madina", "Al Madinah", "Al Madinah Al Munawwarah"] },
  { key: "dammam", name: { ar: "الدمام", en: "Dammam" }, also: ["دمام", "Ad Dammam", "Al Dammam"] },
  { key: "khobar", name: { ar: "الخبر", en: "Khobar" }, also: ["Al Khobar", "Alkhobar", "Khubar", "Al Khubar"] },
  { key: "dhahran", name: { ar: "الظهران", en: "Dhahran" }, also: ["Al Dhahran", "Az Zahran"] },
  { key: "ahsa", name: { ar: "الأحساء (الهفوف)", en: "Al Ahsa (Hofuf)" }, also: ["الأحساء", "Al Ahsa", "Al Hasa", "الهفوف", "Hofuf", "Al Hofuf", "Al Hufuf"] },
  { key: "taif", name: { ar: "الطائف", en: "Taif" }, also: ["At Taif", "Al Taif"] },
  { key: "buraydah", name: { ar: "بريدة", en: "Buraydah" }, also: ["Buraidah", "Buraida", "Buraydh"] },
  { key: "tabuk", name: { ar: "تبوك", en: "Tabuk" }, also: ["Tabouk", "Tabook"] },
  { key: "khamis mushait", name: { ar: "خميس مشيط", en: "Khamis Mushait" }, also: ["Khamis Mushayt", "Khamees Mushait"] },
  { key: "abha", name: { ar: "أبها", en: "Abha" }, also: [] },
  { key: "hail", name: { ar: "حائل", en: "Hail" }, also: ["Hayel"] },
  { key: "jubail", name: { ar: "الجبيل", en: "Jubail" }, also: ["Al Jubail", "Al Jubayl", "Jubayl"] },
  { key: "yanbu", name: { ar: "ينبع", en: "Yanbu" }, also: ["ينبع البحر", "Yanbu Al Bahr"] },
  { key: "najran", name: { ar: "نجران", en: "Najran" }, also: [] },
  { key: "jazan", name: { ar: "جازان", en: "Jazan" }, also: ["جيزان", "Jizan", "Gizan"] },
  { key: "kharj", name: { ar: "الخرج", en: "Al Kharj" }, also: ["Kharj", "Alkharj"] },
  { key: "qatif", name: { ar: "القطيف", en: "Qatif" }, also: ["Al Qatif", "Al Qateef", "Qateef"] },
  { key: "hafar al batin", name: { ar: "حفر الباطن", en: "Hafar Al Batin" }, also: ["Hafr Al Batin", "Hafar Al Baten", "Hafr Al Baten"] },
  { key: "unayzah", name: { ar: "عنيزة", en: "Unayzah" }, also: ["Unaizah", "Unaiza", "Onaizah", "Onaiza"] },
  { key: "arar", name: { ar: "عرعر", en: "Arar" }, also: [] },
  { key: "sakaka", name: { ar: "سكاكا", en: "Sakaka" }, also: ["Sakakah"] },
  { key: "bahah", name: { ar: "الباحة", en: "Al Bahah" }, also: ["Bahah", "Al Baha", "Baha"] },
  { key: "bisha", name: { ar: "بيشة", en: "Bisha" }, also: ["Bishah"] },
  { key: "qurayyat", name: { ar: "القريات", en: "Qurayyat" }, also: ["Al Qurayyat", "Qurayat", "Gurayat", "Al Gurayat"] },
  { key: "ras tanura", name: { ar: "رأس تنورة", en: "Ras Tanura" }, also: ["Ras Tanurah", "Ras Tannurah"] },
  { key: "saihat", name: { ar: "سيهات", en: "Saihat" }, also: ["Sayhat"] },
  { key: "abqaiq", name: { ar: "بقيق", en: "Abqaiq" }, also: ["Buqayq", "Buqaiq"] },
  { key: "khafji", name: { ar: "الخفجي", en: "Khafji" }, also: ["Al Khafji"] },
  { key: "diriyah", name: { ar: "الدرعية", en: "Diriyah" }, also: ["Ad Diriyah", "Al Diriyah"] },
  { key: "majmaah", name: { ar: "المجمعة", en: "Al Majmaah" }, also: ["Majmaah", "Al Majma'ah"] },
  { key: "zulfi", name: { ar: "الزلفي", en: "Zulfi" }, also: ["Al Zulfi", "Az Zulfi"] },
  { key: "dawadmi", name: { ar: "الدوادمي", en: "Dawadmi" }, also: ["Al Dawadmi", "Ad Dawadmi"] },
  { key: "shaqra", name: { ar: "شقراء", en: "Shaqra" }, also: ["شقرا"] },
  { key: "afif", name: { ar: "عفيف", en: "Afif" }, also: [] },
  { key: "wadi ad dawasir", name: { ar: "وادي الدواسر", en: "Wadi Ad Dawasir" }, also: ["Wadi Al Dawasir", "Wadi Dawasir"] },
  { key: "rass", name: { ar: "الرس", en: "Ar Rass" }, also: ["Rass", "Al Rass"] },
  { key: "rabigh", name: { ar: "رابغ", en: "Rabigh" }, also: [] },
  { key: "qunfudhah", name: { ar: "القنفذة", en: "Al Qunfudhah" }, also: ["Qunfudhah", "Al Qunfudah"] },
  { key: "ula", name: { ar: "العلا", en: "AlUla" }, also: ["Al Ula", "Ula"] },
  { key: "umluj", name: { ar: "أملج", en: "Umluj" }, also: [] },
  { key: "wajh", name: { ar: "الوجه", en: "Al Wajh" }, also: ["Wajh"] },
  { key: "duba", name: { ar: "ضباء", en: "Duba" }, also: ["ضبا", "Dhuba"] },
  { key: "tayma", name: { ar: "تيماء", en: "Tayma" }, also: ["تيما", "Taima"] },
  { key: "dumat al jandal", name: { ar: "دومة الجندل", en: "Dumat Al Jandal" }, also: ["Domat Al Jandal"] },
  { key: "turaif", name: { ar: "طريف", en: "Turaif" }, also: ["Turayf"] },
  { key: "rafha", name: { ar: "رفحاء", en: "Rafha" }, also: ["رفحا"] },
  { key: "sabya", name: { ar: "صبيا", en: "Sabya" }, also: ["Sabia"] },
  { key: "samtah", name: { ar: "صامطة", en: "Samtah" }, also: ["Samta"] },
  { key: "muhayil", name: { ar: "محايل عسير", en: "Muhayil Aseer" }, also: ["محايل", "Muhayil", "Mahayel", "Mahayel Aseer"] },
  { key: "namas", name: { ar: "النماص", en: "Al Namas" }, also: ["Namas", "An Namas"] },
  { key: "sharurah", name: { ar: "شرورة", en: "Sharurah" }, also: ["Sharura"] },
];

/** The rule of souqak.search_text, and of normalize() in lib/catalog.ts. "Al-Khobar" and "Ta'if" are common, so a hyphen is a space and an apostrophe is nothing. */
export function foldCity(text: string): string {
  return text.normalize("NFKD").toLowerCase()
    .replace(/[\p{M}ـ]/gu, "")
    .replace(/ٱ/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه")
    .replace(/['’‘`]/g, "").replace(/[-‐‑–]/g, " ")
    .replace(/\s+/g, " ").trim();
}

export const citySpellings = ({ key, name, also }: City): string[] =>
  [...new Set([key, name.ar, name.en, ...also].map(foldCity))];

const known = new Map(cities.flatMap(city => citySpellings(city).map(spelling => [spelling, city] as const)));

export const findCity = (text: string): City | undefined => known.get(foldCity(text));

/** Two texts with the same key are the same place. A town that is not in the list is compared as it was typed. */
export const cityKey = (text: string): string => findCity(text)?.key ?? foldCity(text);

/** A known city in the language of the page. Any other town stays as the person wrote it. */
export const cityName = (text: string, lang: Locale): string => findCity(text)?.name[lang] ?? text;

/** The cities a person may mean while typing. Names that begin with the text come before names that only hold it. */
export function searchCities(text: string): City[] {
  const wanted = foldCity(text);
  if (!wanted) return [...cities];
  const place = (city: City) => {
    const spellings = citySpellings(city);
    // "رياض" and "kharj" are how people begin to type "الرياض" and "Al Kharj".
    if (spellings.some(spelling => spelling.replace(/^(ال|al )/, "").startsWith(wanted) || spelling.startsWith(wanted))) return 0;
    return spellings.some(spelling => spelling.includes(wanted)) ? 1 : 2;
  };
  const places = cities.map(city => ({ city, at: place(city) }));
  return places.filter(({ at }) => at < 2).sort((a, b) => a.at - b.at).map(({ city }) => city);
}
