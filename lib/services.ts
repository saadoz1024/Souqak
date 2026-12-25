// Marketing companies, models and influencers as a vendor's pages show them: the addresses, the words and what a search
// may be. Who may see whom is decided on the server (lib/server/services.ts).
import type { Locale, Text } from "./catalog.ts";

export const kinds = ["company", "model", "influencer"] as const;
export type Kind = (typeof kinds)[number];
export const isKind = (value: unknown): value is Kind => kinds.includes(value as Kind);

const at = (path: string, store: string, more: Record<string, string | false> = {}) => {
  const search = new URLSearchParams({ store });
  for (const [name, value] of Object.entries(more)) if (value) search.set(name, value);
  return `/vendor/services${path}?${search}`;
};
const beyond = (page: number) => page > 1 && String(page);

export const servicesPage = (store: string) => at("", store);
export const affiliatePage = (store: string) => at("/affiliate", store);
export const bookingsPage = (store: string, page = 1) => at("/bookings", store, { page: beyond(page) });
export const kindPage = (store: string, kind: Kind, search = "", page = 1) => at("/" + kind, store, { search, page: beyond(page) });
/** `month` is written as 2027-01 and opens the calendar there. */
export const providerPage = (store: string, kind: Kind, id: string, month = "") =>
  at(`/${kind}/${encodeURIComponent(id)}`, store, { month });

export const servicesTitle: Text = { ar: "الخدمات", en: "Services" };
/** `text` promises no booking and no result: a vendor finds people here, and what follows is said on their own page. */
export const kindWords: Record<Kind, { one: Text; many: Text; text: Text; show: Text; none: Text }> = {
  company: {
    one: { ar: "شركة تسويق", en: "Marketing company" }, many: { ar: "شركات التسويق", en: "Marketing companies" },
    text: { ar: "تصفّح شركات التسويق المتخصصة في إدارة الحملات الإعلانية.", en: "Browse companies that run advertising campaigns." },
    show: { ar: "عرض الشركات", en: "View companies" }, none: { ar: "لم تُضف أي شركة تسويق بعد.", en: "No marketing company has been added yet." },
  },
  model: {
    one: { ar: "موديل", en: "Model" }, many: { ar: "الموديل", en: "Models" },
    text: { ar: "تصفّح الموديلات المناسبين لتصوير منتجاتك وإعلاناتك.", en: "Browse models for photos of your products and ads." },
    show: { ar: "عرض الموديل", en: "View models" }, none: { ar: "لم يُضف أي موديل بعد.", en: "No model has been added yet." },
  },
  influencer: {
    one: { ar: "مؤثر", en: "Influencer" }, many: { ar: "المؤثرون", en: "Influencers" },
    text: { ar: "تصفّح المؤثرين المناسبين للتعاون والترويج لمنتجاتك.", en: "Browse influencers who could promote your products." },
    show: { ar: "عرض المؤثرين", en: "View influencers" }, none: { ar: "لم يُضف أي مؤثر بعد.", en: "No influencer has been added yet." },
  },
};

/** What somebody wrote in one language or in two. A missing one is never made up: the other is shown, with its own language named. */
export function inWords(text: Partial<Text> | null | undefined, lang: Locale): { text: string; lang: Locale } | null {
  for (const one of [lang, lang === "ar" ? "en" : "ar"] as const) {
    const found = text?.[one]?.trim();
    if (found) return { text: found, lang: one };
  }
  return null;
}

const networks = [["instagram", "Instagram"], ["tiktok", "TikTok"], ["youtube", "YouTube"]] as const;
/** Only the three known networks, and only over https. */
export const socialLinks = (links: Partial<Record<string, string>>) => networks.flatMap(([key, name]) => {
  const href = links[key];
  return typeof href === "string" && href.startsWith("https://") ? [{ key, name, href }] : [];
});

/** What the address asks for. A page that is no number is the first one, and a search is cut where the server stops reading. */
export function readAsked(input: Record<string, string | string[] | undefined>) {
  const { search, page } = input;
  return {
    search: typeof search === "string" ? search.trim().slice(0, 100).trim() : "",
    page: typeof page === "string" && /^[1-9]\d{0,5}$/.test(page) ? Number(page) : 1,
  };
}

export const lastPage = (total: number, size: number) => Math.max(1, Math.ceil(total / size));

/** Why something was not saved. The codes are the server's. */
export function failureWords(code: string, lang: Locale): string {
  const [ar, en] = ({
    invalid: ["لم يُحفظ. راجع الخانات المحددة بالأحمر.", "Not saved. Check the fields marked in red."],
    stale: ["غيّرها شخص آخر قبل أن تحفظ. راجع القيمة الحالية ثم احفظ.", "Someone else changed this before you saved. Check the current value, then save."],
    taken: ["سبقك متجر آخر إلى هذا الوقت. اختر وقتاً آخر.", "Another store was faster and took this time. Choose another one."],
    missing: ["لم يعد هذا متاحاً. حدّث الصفحة.", "This is no longer available. Reload the page."],
    denied: ["ليس لحسابك إذن لهذا في هذا المتجر.", "Your account does not have permission for this in this store."],
    closed: ["متجرك مغلق حالياً، ولا يمكن تغيير شيء فيه.", "Your store is closed at the moment. Nothing in it can be changed."],
    signed_out: ["انتهى تسجيل دخولك. ادخل من جديد ثم حاول.", "You are signed out. Sign in again, then try once more."],
    other_account: ["سُجّل الدخول الآن بحساب آخر في هذا المتصفح. حدّث الصفحة.", "Another account is signed in on this browser now. Reload the page."],
    unconfirmed: ["لم يصل رد من سوقك، فلا نعرف هل حُفظ. تحقق من اتصالك ثم حاول مرة أخرى.", "Souqak did not answer, so we do not know whether this was saved. Check your connection, then try again."],
  } as Record<string, [string, string]>)[code]
    ?? (code.endsWith("_closed") ? ["أُغلقت هذه الخدمة الآن، ولم يُحفظ شيء.", "This service is closed now. Nothing was saved."] : ["لم يُحفظ. حاول مرة أخرى.", "Not saved. Try again."]);
  return lang === "ar" ? ar! : en!;
}

export function yearsWords(years: number, lang: Locale): string {
  if (lang === "en") return years === 0 ? "Less than a year" : years === 1 ? "1 year" : years + " years";
  return years === 0 ? "أقل من سنة" : years === 1 ? "سنة واحدة" : years === 2 ? "سنتان" : years + (years <= 10 ? " سنوات" : " سنة");
}
