// Marketing companies, models and influencers as a vendor's pages show them: the addresses, the words and what a search
// may be. Who may see whom is decided on the server (lib/server/services.ts).
import type { Locale, Text } from "./catalog.ts";
import type { ProviderForm, StaffProvider, StaffTime } from "./server/providers.ts";
import { call, type Answer, type Send } from "./vendor-documents.ts";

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

// ---- What Souqak's team does with them, on /staff/providers. The rules are the server's (lib/server/providers.ts).
export const providerStates = ["waiting", "listed", "off"] as const;
export type ProviderState = (typeof providerStates)[number];
export type ProvidersAsked = { state: ProviderState; kind: Kind | ""; search: string; page: number };
export const readProvidersAsked = (input: Record<string, string | string[] | undefined>): ProvidersAsked =>
  ({ ...readAsked(input), state: providerStates.find(one => one === input.state) ?? "waiting", kind: isKind(input.kind) ? input.kind : "" });

const withQuery = (path: string, given: Record<string, string>) => {
  const query = new URLSearchParams(Object.entries(given).filter(([, value]) => value)).toString();
  return path + (query && "?" + query);
};
export const staffProvidersPage = ({ state = "waiting", kind = "", search = "", page = 1 }: Partial<ProvidersAsked> = {}) =>
  withQuery("/staff/providers", { state: state === "waiting" ? "" : state, kind, search, page: page > 1 ? String(page) : "" });
/** `id` "new" is the empty form: every real one is a long number. `month` is written as 2027-01. */
export const staffProviderPage = (id: string, month = "") => withQuery("/staff/providers", { one: id, month });

/** What stands in the boxes. A word that was typed and not added yet is kept too. */
export type ProviderDraft = Record<"nameAr" | "nameEn" | "summaryAr" | "summaryEn" | "aboutAr" | "aboutEn" | "cityAr" | "cityEn" | "tag" | "language"
  | "instagram" | "tiktok" | "youtube" | "years" | "agreedOn" | "agreement", string> & {
  kind: Kind; tags: Text[]; languages: Text[]; gender: "" | "male" | "female"; featured: boolean;
};
export function draftOf(one: (ProviderForm & { kind: Kind }) | null): ProviderDraft {
  const pair = (name: "name" | "summary" | "about" | "city") => ({ [name + "Ar"]: one?.[name]?.ar ?? "", [name + "En"]: one?.[name]?.en ?? "" });
  return {
    ...pair("name"), ...pair("summary"), ...pair("about"), ...pair("city"), tag: "", language: "", tags: one?.tags ?? [], languages: one?.languages ?? [],
    instagram: one?.links.instagram ?? "", tiktok: one?.links.tiktok ?? "", youtube: one?.links.youtube ?? "", kind: one?.kind ?? "model", gender: one?.gender ?? "",
    years: one?.experienceYears?.toString() ?? "", featured: one?.featured ?? false, agreedOn: one?.agreedOn ?? "", agreement: one?.agreement ?? "",
  } as ProviderDraft;
}

/** Adds what was typed, several at once with commas between them. The letters say which language a word is in. */
export function addWords(list: readonly Text[], typed: string): Text[] {
  const next = [...list];
  for (const part of typed.split(/[،,\n]/)) {
    const word = part.trim().replace(/\s+/g, " "), same = (other: string) => other.toLowerCase() === word.toLowerCase();
    if (word && !next.some(({ ar, en }) => same(ar) || same(en))) next.push(/[\u0600-\u06ff]/.test(word) ? { ar: word, en: "" } : { ar: "", en: word });
  }
  return next;
}

const accounts = {
  instagram: ["https://www.instagram.com/", "[a-z0-9._]"], tiktok: ["https://www.tiktok.com/@", "[a-z0-9._]"], youtube: ["https://www.youtube.com/@", "[a-z0-9._-]"],
} as const;
export type Network = keyof typeof accounts;
/** "@name" and a copied address with its tail become the one form that the server takes. Anything else goes as it was typed: then the server names the box. */
export function socialLink(network: Network, typed: string): string | null {
  const text = typed.trim(), [address, letter] = accounts[network];
  const name = new RegExp(`^(?:(?:https?://)?(?:www\\.|m\\.)?${network}\\.com/|(?!.*\\.com))@?(${letter}{1,30})/?(?:[?#].*)?$`, "i").exec(text)?.[1];
  return name ? address + name : text || null;
}

const western = (text: string) => text.trim().replace(/[٠-٩۰-۹]/g, digit => String(digit.charCodeAt(0) % 16));
/** What the browser can see by itself. The server looks at everything again. */
export function draftErrors(draft: ProviderDraft): Record<string, string> {
  const years = western(draft.years), person = draft.kind !== "company";
  return {
    ...(!(draft.nameAr + draft.nameEn).trim() && { name: "required" }), ...(!(draft.summaryAr + draft.summaryEn).trim() && { summary: "required" }),
    ...(person && years && !(/^\d{1,2}$/.test(years) && Number(years) <= 80) && { experienceYears: "invalid" }),
    ...(person && !!draft.agreedOn !== !!draft.agreement.trim() && (draft.agreedOn ? { agreement: "required" } : { agreedOn: "required" })),
  };
}
/** The whole form, always. A company has no gender, no years and no agreement, so what stood there before is not sent. */
export function providerForm(draft: ProviderDraft): ProviderForm {
  const pair = (ar: string, en: string) => ({ ar: ar.trim(), en: en.trim() }), maybe = (ar: string, en: string) => (ar + en).trim() ? pair(ar, en) : null;
  const person = draft.kind !== "company", links = (Object.keys(accounts) as Network[]).flatMap(network => { const link = socialLink(network, draft[network]); return link ? [[network, link]] : []; });
  return {
    name: pair(draft.nameAr, draft.nameEn), summary: pair(draft.summaryAr, draft.summaryEn), about: maybe(draft.aboutAr, draft.aboutEn), city: maybe(draft.cityAr, draft.cityEn),
    tags: addWords(draft.tags, draft.tag), languages: addWords(draft.languages, draft.language), links: Object.fromEntries(links), featured: draft.featured,
    gender: person && draft.gender || null, experienceYears: person && western(draft.years) ? Number(western(draft.years)) : null,
    agreedOn: person && draft.agreedOn || null, agreement: person && draft.agreement.trim() || null,
  };
}

const staffAddress = (id = "") => "/api/staff/providers" + (id && "/" + encodeURIComponent(id));
const following = (revision: string) => String(Number(revision) + 1);
/** The database gives the parts of a value back in its own order. */
const inOrder = (value: unknown): unknown => value && typeof value === "object" && !Array.isArray(value) ? Object.entries(value).sort(([a], [b]) => a < b ? -1 : 1).map(([name, part]) => [name, inOrder(part)])
  : Array.isArray(value) ? value.map(inOrder) : value;
const holds = (saved: ProviderForm, form: ProviderForm) => (Object.keys(form) as (keyof ProviderForm)[]).every(name => JSON.stringify(inOrder(saved[name])) === JSON.stringify(inOrder(form[name])));
const readAgain = (account: string, id: string, send: Send) => call<StaffProvider>(send, account, staffAddress(id), "GET");
/** The answer was lost, or it belongs to a second press: the first one may have been saved. */
const unclear = (code: string) => code === "unconfirmed" || code === "stale";

/** `key` belongs to the open form. The same key again answers with what was saved, so after a lost answer it is simply sent once more. */
export async function addProvider(account: string, key: string, kind: Kind, form: ProviderForm, send: Send = fetch): Promise<Answer<StaffProvider>> {
  const once = () => call<StaffProvider>(send, account, staffAddress(), "POST", { key, kind, ...form }), answer = await once();
  return answer.ok || answer.code !== "unconfirmed" ? answer : once();
}
/** Exactly one change since, and it holds these words: then it was this one. */
export async function changeProvider(account: string, { id, revision }: Pick<StaffProvider, "id" | "revision">, form: ProviderForm, send: Send = fetch): Promise<Answer<StaffProvider>> {
  const answer = await call<StaffProvider>(send, account, staffAddress(id), "POST", { action: "save", revision, ...form });
  if (answer.ok || !unclear(answer.code)) return answer;
  const now = await readAgain(account, id, send);
  return now.ok && now.value.revision === following(revision) && holds(now.value, form) ? now : answer;
}
export type Check = "list" | "take_off";
/** The server answers a second "list" with "stale" although the first one worked, so the state is read before anything is said: exactly
 * one change since, into the state that was asked for, means that it worked. */
export async function checkProvider(account: string, { id, revision }: Pick<StaffProvider, "id" | "revision">, action: Check, reason?: string, send: Send = fetch): Promise<Answer<StaffProvider>> {
  const answer = await call<StaffProvider>(send, account, staffAddress(id), "POST", { action, revision, ...(reason !== undefined && { reason }) });
  if (answer.ok || !unclear(answer.code)) return answer;
  const now = await readAgain(account, id, send);
  return now.ok && now.value.revision === following(revision) && now.value.state === (action === "list" ? "listed" : "off") ? now : answer;
}

export type NewTime = { date: string; time: string; minutes: number };
const timesOf = (account: string, id: string, month: string, send: Send) => call<{ times: StaffTime[] }>(send, account, staffAddress(id) + "/times?month=" + month, "GET");
/** A time that stands already is "taken", so after a lost answer the month is read instead of sending it again. */
export async function addTime(account: string, id: string, wanted: NewTime, send: Send = fetch): Promise<Answer<unknown>> {
  const answer = await call<unknown>(send, account, staffAddress(id) + "/times", "POST", { times: [wanted] });
  if (answer.ok || answer.code !== "unconfirmed") return answer;
  const now = await timesOf(account, id, wanted.date.slice(0, 7), send);
  return now.ok && now.value.times.some(({ date, time, minutes }) => date === wanted.date && time === wanted.time && minutes === wanted.minutes) ? now : answer;
}
/** Gone is gone, whoever took it off. */
export async function removeTime(account: string, id: string, { id: time, date }: Pick<StaffTime, "id" | "date">, send: Send = fetch): Promise<Answer<unknown>> {
  const answer = await call<unknown>(send, account, staffAddress(id) + "/times", "POST", { remove: time });
  if (answer.ok || answer.code !== "unconfirmed" && answer.code !== "missing") return answer;
  const now = await timesOf(account, id, date.slice(0, 7), send);
  return now.ok && !now.value.times.some(({ id }) => id === time) ? now : answer;
}
/** When the next time may begin, so that a row of them needs one press each. Empty after midnight. */
export function timeAfter({ time, minutes }: NewTime): string {
  const end = Number(time.slice(0, 2)) * 60 + Number(time.slice(3)) + minutes;
  return end < 1440 ? String(Math.floor(end / 60)).padStart(2, "0") + ":" + String(end % 60).padStart(2, "0") : "";
}

/** Why the team's change was not saved, and what to do now. */
export function providerWords(code: string, lang: Locale): string {
  const [ar, en] = ({
    invalid: ["لم يُحفظ. راجع الخانات المحددة بالأحمر.", "Not saved. Check the fields marked in red."],
    stale: ["غيّر شخص آخر من الفريق هذه البيانات قبلك، فلم يُحفظ شيء. حدّث الصفحة لترى آخر حالة.", "Somebody else of the team changed this before you, so nothing was saved. Reload the page to see its latest state."],
    closed: ["تغيّرت الحالة قبل ضغطتك، فلم يُحفظ شيء. حدّث الصفحة.", "The state changed before you pressed, so nothing was saved. Reload the page."],
    not_ready: ["لا يمكن إظهار شخص قبل تسجيل موافقته. أضف يوم الموافقة ومكان حفظها.", "A person cannot be shown before their agreement is recorded. Add the day of the agreement and where it is kept."],
    reused: ["حُفظت هذه الإضافة من قبل بكلمات أخرى. افتحها من القائمة وعدّلها هناك.", "This was saved before with other words. Open it from the list and change it there."],
    taken: ["يتقاطع هذا مع موعد آخر، أو طلبه متجر. لم يُحفظ شيء.", "This meets another time, or a store has asked for it. Nothing was saved."],
    expired: ["انتهى هذا الوقت. اختر وقتًا قادمًا.", "This time is over. Choose one that is still to come."],
    missing: ["لم يعد هذا موجودًا. حدّث الصفحة.", "This no longer exists. Reload the page."],
    denied: ["ليس لحسابك إذن لهذا.", "Your account does not have permission for this."],
    signed_out: ["انتهى تسجيل دخولك. ادخل من جديد ثم حاول.", "You are signed out. Sign in again, then try once more."],
    other_account: ["سُجّل الدخول الآن بحساب آخر في هذا المتصفح. حدّث الصفحة.", "Another account is signed in on this browser now. Reload the page."],
    unconfirmed: ["لم يصل رد من سوقك، فلا نعرف هل حُفظ. اضغط مرة أخرى، ولن يُحفظ مرتين.", "Souqak did not answer, so we do not know whether it was saved. Press again: it is not saved twice."],
  } as Record<string, string[]>)[code] ?? ["لم يُحفظ. حاول مرة أخرى بعد قليل.", "Not saved. Try again in a moment."];
  return lang === "ar" ? ar! : en!;
}
/** What to repair in one box. The server names it by its path, such as links.instagram. */
export function providerFieldWords(field: string, lang: Locale): string {
  const [ar, en] = ({
    name: ["اكتب الاسم بلغة واحدة على الأقل، وبحد أقصى 100 حرف.", "Write the name in at least one language, up to 100 characters."],
    summary: ["اكتب النبذة القصيرة بلغة واحدة على الأقل، وبحد أقصى 200 حرف.", "Write the short text in at least one language, up to 200 characters."],
    about: ["بحد أقصى 2000 حرف.", "At most 2,000 characters."], city: ["بحد أقصى 100 حرف.", "At most 100 characters."],
    tags: ["20 كلمة على الأكثر، وكل واحدة 40 حرفًا على الأكثر.", "At most 20, each up to 40 characters."], languages: ["20 لغة على الأكثر، وكل واحدة 40 حرفًا على الأكثر.", "At most 20, each up to 40 characters."],
    links: ["اكتب اسم الحساب، مثل ‎@name، أو انسخ عنوان صفحته.", "Write the name of the account, such as @name, or copy the address of its page."],
    experienceYears: ["اكتب عددًا صحيحًا من 0 إلى 80.", "Enter a whole number from 0 to 80."],
    agreedOn: ["اختر اليوم الذي وافق فيه الشخص. لا يمكن أن يكون في المستقبل.", "Choose the day the person agreed. It cannot be in the future."],
    agreement: ["اكتب أين حُفظت الموافقة، مثل رقم الملف.", "Write where the agreement is kept, such as the number of a file."],
  } as Record<string, string[]>)[field.split(".")[0]!] ?? ["لا يمكن حفظ هذه القيمة.", "This value cannot be saved."];
  return lang === "ar" ? ar! : en!;
}
