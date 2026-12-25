// The shopper's own account (W045, W046, W049, W050) as the browser sees it: the calls, what may be sent and the words.
import type { Locale } from "./catalog.ts";
import { call, type FieldErrors, type Reply } from "./checkout.ts";
import { forAccount } from "./for-account.ts";
import type { Address } from "./server/addresses.ts";
import type { Order } from "./server/orders.ts";
import type { KeptMethod } from "./server/payment-methods.ts";
import type { Profile } from "./server/profile.ts";

type Send = (address: string, init?: RequestInit) => Promise<Response>;
type Words = readonly [ar: string, en: string];
/** A name in the page's language, or the one there is: one language is enough, and the missing one is "". Never save the answer. */
export const inWords = (ar: string | null, en: string | null, lang: Locale): string => (lang === "ar" ? ar || en : en || ar) ?? "";

// ---------------------------------------------------------------- One way to read every answer

const refusals = [
  "stale", "missing", "conflict", "used", "full", "invalid", "too_many", "too_late", "state", "signed_out", "other_account", "denied", "unavailable",
] as const;
/** unconfirmed: saved or not, nobody knows. The page reads again and never calls it done. failed: nothing was changed. */
export type Problem = typeof refusals[number] | "unconfirmed" | "failed";
export type Refused = { problem: Problem; fields?: FieldErrors; waitMs?: number };
export type Told<T> = { value: T } | Refused;
export const refused = <T>(told: Told<T>): told is Refused => "problem" in told;

/** Also for lib/returns.ts. `pick` takes the value out of our server's result, null when it is not there. `lost`: what a missing answer means here. */
export function tell<T>(answer: Reply, pick: (result: Record<string, unknown>) => T | null, lost: "unconfirmed" | "failed"): Told<T> {
  if (!answer) return { problem: lost };
  const { result, error, fields, retryAfterMs } = answer.body;
  const value = answer.status === 200 && result && typeof result === "object" ? pick(result as Record<string, unknown>) : null;
  if (value !== null) return { value };
  const code = refusals.find(name => name === error);
  // Only a refusal of our own server says that nothing was saved.
  if (!code) return { problem: answer.status === 200 || answer.status >= 500 ? lost : "failed" };
  return {
    problem: code, ...(!!fields && typeof fields === "object" && { fields: fields as FieldErrors }),
    ...(typeof retryAfterMs === "number" && { waitMs: retryAfterMs }),
  };
}

// ---------------------------------------------------------------- W045: my account

/** The form as it is typed. The birth date has three boxes. */
export type ProfileDraft = { fullName: string; country: string; language: string; year: string; month: string; day: string };
const birth = ["year", "month", "day"] as const;

export function profileDraft({ fullName, country, language, birthDate }: Profile): ProfileDraft {
  const [year = "", month = "", day = ""] = birthDate?.split("-") ?? [];
  return { fullName: fullName ?? "", country: country ?? "", language: language ?? "", year, month: month.replace(/^0/, ""), day: day.replace(/^0/, "") };
}

/** Arabic and Persian digits as 0 to 9. */
export const plainDigits = (text: string) =>
  text.replace(/[٠-٩۰-۹]/g, digit => String(digit.charCodeAt(0) & 0xf)).trim();

/** "2000-12-31", "" while no box is filled in, and null for something that is no day. The server has the last word. */
export function birthDay(draft: Pick<ProfileDraft, typeof birth[number]>, now = Date.now()): string | null {
  const [year, month, day] = birth.map(part => plainDigits(draft[part]));
  if (!year && !month && !day) return "";
  const text = [year, month!.padStart(2, "0"), day!.padStart(2, "0")].join("-");
  const found = /^\d{4}-\d\d-\d\d$/.test(text) ? new Date(text) : null;
  // 30 February becomes a day in March, so the text must come back unchanged.
  if (!found || Number.isNaN(found.getTime()) || found.toISOString().slice(0, 10) !== text) return null;
  // Today in Riyadh, three hours ahead of UTC all year.
  return text >= "1900-01-01" && text <= new Date(now + 3 * 3_600_000).toISOString().slice(0, 10) ? text : null;
}

export type ProfileChanges = Partial<Record<"fullName" | "country" | "language", string> & { birthDate: string | null }>;

/** Only what the person changed: what was changed elsewhere meanwhile stays as it is. */
export function profileChanges(seen: Profile, draft: ProfileDraft, now = Date.now()): { changes: ProfileChanges } | { errors: FieldErrors } {
  const errors: FieldErrors = {}, changes: ProfileChanges = {};
  for (const name of ["fullName", "country", "language"] as const) {
    const typed = draft[name].trim();
    if (typed === (seen[name] ?? "")) continue;
    if (typed) changes[name] = typed; else errors[name] = "required";
  }
  const day = birthDay(draft, now);
  if (day === null) errors.birthDate = "invalid";
  else if (day !== (seen.birthDate ?? "")) changes.birthDate = day || null;
  return Object.keys(errors).length ? { errors } : { changes };
}

/** The profile was changed elsewhere: what was typed here stays, and everything else is what is saved now. */
export function rebaseDraft(seen: Profile, draft: ProfileDraft, now: Profile): ProfileDraft {
  const before = profileDraft(seen), fresh = profileDraft(now);
  const keep = (names: readonly (keyof ProfileDraft)[]) =>
    names.some(name => draft[name] !== before[name]) ? Object.fromEntries(names.map(name => [name, draft[name]])) : {};
  return { ...fresh, ...keep(["fullName"]), ...keep(["country"]), ...keep(["language"]), ...keep(birth) };
}

const profileAt = "/api/account/profile";
const profileOf = ({ profile }: Record<string, unknown>) => typeof (profile as Profile | null)?.revision === "string" ? profile as Profile : null;
export const readProfile = async (account: string, send: Send = fetch) => tell(await call(send, account, profileAt), profileOf, "failed");
export const saveProfile = async (account: string, revision: string, profile: ProfileChanges, send: Send = fetch) =>
  tell(await call(send, account, profileAt, { revision, profile }), profileOf, "unconfirmed");

/** After a lost answer: whether the profile that was read again has everything that was sent. */
export const hasChanges = (profile: Profile, changes: ProfileChanges) =>
  Object.entries(changes).every(([name, value]) => profile[name as keyof ProfileChanges] === value);

/** `key` stands for one message. The same key again sends no second one. */
export const askPhoneCode = async (account: string, key: string, phone: string, send: Send = fetch) =>
  tell(await call(send, account, profileAt + "/phone", { key, phone }), ({ phone }) => typeof phone === "string" ? phone : null, "unconfirmed");
export const confirmPhone = async (account: string, key: string, code: string, send: Send = fetch) =>
  tell(await call(send, account, profileAt + "/phone", { key, code }), profileOf, "unconfirmed");

// The picture of the person is a file of their own, with one place: their account. The purpose comes with 2027-01-10-11-account.sql.
export type Photo = { id: string; revision: string; scan: "waiting" | "clean" | "refused" };
/** `open` is false while this Souqak keeps no files. */
export type PhotoBox = { open: boolean; photo: Photo | null; maxBytes: number; mediaTypes: string[] };
const photoAt = (account: string) => "/api/files/mine/profile-picture/" + encodeURIComponent(account);
function photoBox({ files, limits, open }: Record<string, unknown>): PhotoBox | null {
  const rule = limits as { maxBytes?: unknown; mediaTypes?: unknown } | null | undefined;
  if (!Array.isArray(files) || typeof rule?.maxBytes !== "number" || !Array.isArray(rule.mediaTypes)) return null;
  return { open: open === true, photo: files[0] as Photo | undefined ?? null, maxBytes: rule.maxBytes, mediaTypes: rule.mediaTypes as string[] };
}
export const readPhoto = async (account: string, send: Send = fetch) => tell(await call(send, account, photoAt(account)), photoBox, "failed");

async function askFiles(send: Send, account: string, path: string, method: string, body?: BodyInit, more: Record<string, string> = {}): Promise<Reply> {
  try {
    const response = await send(path, {
      method, body, credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(60_000), headers: { ...forAccount(account), ...more },
    });
    const answer = await response.json();
    // A new file is answered with 201, which means the same here.
    return answer && typeof answer === "object" ? { status: response.status === 201 ? 200 : response.status, body: answer } : null;
  } catch {
    return null;
  }
}
const json = { "Content-Type": "application/json" };
const placed = (answer: Reply): Told<true> => answer?.status === 200 ? { value: true } : tell<true>(answer, () => null, "unconfirmed");

/** Sends the picture and puts it in its place. `key` stands for this one file, so the same try again makes no second one. */
export async function putPhoto(account: string, key: string, file: File, old: Pick<Photo, "id" | "revision"> | null, send: Send = fetch): Promise<Told<true>> {
  // Until it is in its place it is only a draft: whatever goes wrong before that, the photo has not changed.
  const draft = tell(await askFiles(send, account, "/api/files/mine/profile-picture", "POST", file,
    { "Content-Type": file.type, "x-file-name": encodeURIComponent(file.name), "x-upload-key": key }),
  result => typeof result.id === "string" && typeof result.revision === "string" ? { id: result.id, revision: result.revision } : null, "failed");
  if (refused(draft)) return draft;
  return placed(old
    ? await askFiles(send, account, "/api/files/" + encodeURIComponent(old.id), "PUT", JSON.stringify({ draft: draft.value.id, revision: old.revision }), json)
    : await askFiles(send, account, photoAt(account), "PUT", JSON.stringify({ files: [draft.value] }), json));
}
export const dropPhoto = async (account: string, { id, revision }: Pick<Photo, "id" | "revision">, send: Send = fetch) =>
  placed(await askFiles(send, account, `/api/files/${encodeURIComponent(id)}?revision=${encodeURIComponent(revision)}`, "DELETE"));

/** Why this file cannot be the picture, before it is sent. */
export const photoError = ({ size, type }: Pick<File, "size" | "type">, { maxBytes, mediaTypes }: Pick<PhotoBox, "maxBytes" | "mediaTypes">) =>
  !mediaTypes.includes(type) ? "type" as const : size > maxBytes ? "size" as const : size === 0 ? "empty" as const : null;

// ---------------------------------------------------------------- W046: my orders

/** The drawn "confirmed" and "packing" are one state on the server, so its place is taken by the one before: waiting for the store. */
export const orderTabs = ["all", "new", "accepted", "shipped", "completed", "cancelled"] as const;
export type OrderTab = typeof orderTabs[number];
export const pageSize = 10;

type Search = Record<string, string | string[] | undefined>;
const one = (value: string | string[] | undefined) => Array.isArray(value) ? value[0] : value;
/** What the address of the page asks for. Something unknown is the first page of all orders. */
export function askedOrders(search: Search): { tab: OrderTab; page: number } {
  const page = one(search.page) ?? "";
  return { tab: orderTabs.find(tab => tab === one(search.status)) ?? "all", page: /^[1-9]\d{0,4}$/.test(page) ? Number(page) : 1 };
}
export function ordersAddress(tab: OrderTab, page = 1): string {
  const query = new URLSearchParams({ ...(tab !== "all" && { status: tab }), ...(page > 1 && { page: String(page) }) }).toString();
  return "/account/orders" + (query && "?" + query);
}
export const pagesOf = (total: number, size = pageSize) => Math.max(1, Math.ceil(total / size));
/** The numbers to press: the first, the last and those around this page. 0 stands for a gap. */
export function pageNumbers(page: number, pages: number): number[] {
  const shown = [...new Set([1, page - 1, page, page + 1, pages])].filter(n => n >= 1 && n <= pages).sort((a, b) => a - b);
  return shown.flatMap((n, at) => at && n - shown[at - 1]! > 1 ? [0, n] : [n]);
}

type Parts = readonly Pick<Order["stores"][number], "merchantId" | "status">[];
/** Before a store has confirmed its part, that part can be cancelled. The server decides again.
 * `sent`: the stores whose digital code went out. Their part is still "new", and it stays. */
export const canCancel = ({ stores }: { stores: Parts }, sent: readonly string[] = []) =>
  stores.some(({ merchantId, status }) => status === "new" && !sent.includes(merchantId));
/** After the server has answered a cancel, a part that is still new is one whose digital code went out. */
export const stillNew = ({ stores }: { stores: Parts }) => stores.filter(({ status }) => status === "new").map(({ merchantId }) => merchantId);

/** The same before anybody cancels, out of the server's view of the returns of an order, which says of each part whether it can still go. */
export const sentCodes = (view: unknown): string[] =>
  ((view as { stores?: { merchantId: string; status: string; canCancel: boolean }[] } | null)?.stores ?? [])
    .filter(({ status, canCancel }) => status === "new" && !canCancel).map(({ merchantId }) => merchantId);

/** Why parts of an order stay: their store confirmed them, or their digital code went out. */
export type Stays = "store" | "code" | "both";
export function whyStays(parts: Parts, sent: readonly string[] = stillNew({ stores: parts })): Stays | null {
  const store = parts.some(({ status }) => status === "accepted" || status === "shipped" || status === "completed");
  const code = parts.some(({ merchantId, status }) => status === "new" && sent.includes(merchantId));
  return store && code ? "both" : store ? "store" : code ? "code" : null;
}
/** An order that is not paid yet, or whose payment failed, still has its way to pay while its products are held. */
export const canPay = ({ status, heldUntil }: Pick<Order, "status" | "heldUntil">, now = Date.now()) =>
  (status === "awaiting_payment" || status === "payment_failed") && new Date(heldUntil).getTime() > now;

/** Every part that can still go. `kept`: why the others stay, null when nothing stays. */
export const cancelOrder = async (account: string, id: string, send: Send = fetch) =>
  tell(await call(send, account, `/api/shopper/orders/${encodeURIComponent(id)}/cancel`, {}), ({ order, kept }) =>
    typeof (order as Order | null)?.id === "string" ? { order: order as Order, kept: Array.isArray(kept) ? whyStays(kept as Parts) : null } : null, "unconfirmed");
export const readOrder = async (account: string, id: string, send: Send = fetch) =>
  tell(await call(send, account, "/api/shopper/orders/" + encodeURIComponent(id)), result => typeof result.id === "string" ? result as unknown as Order : null, "failed");

export type Tone = "waiting" | "moving" | "good" | "quiet" | "bad";
export const orderWords: Record<Order["status"], { words: Words; tone: Tone }> = {
  awaiting_payment: { words: ["بانتظار الدفع", "Awaiting payment"], tone: "waiting" },
  payment_failed: { words: ["لم يتم الدفع", "Payment failed"], tone: "bad" },
  abandoned: { words: ["توقف الدفع", "Payment stopped"], tone: "quiet" },
  expired: { words: ["انتهت مهلة الدفع", "Time to pay ran out"], tone: "quiet" },
  new: { words: ["انتظار", "Waiting"], tone: "waiting" },
  accepted: { words: ["تغليف", "Packing"], tone: "moving" },
  shipped: { words: ["جارٍ التوصيل", "On delivery"], tone: "moving" },
  completed: { words: ["مكتمل", "Completed"], tone: "good" },
  cancelled: { words: ["ملغى", "Cancelled"], tone: "quiet" },
};

/** "Saturday, 30 October 2025", the same on the server and in the browser. `at` is a moment or a day. */
export const weekday = (at: string, lang: Locale) => new Intl.DateTimeFormat(lang === "ar" ? "ar-EG-u-nu-latn" : "en-GB",
  { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: at.length === 10 ? "UTC" : "Asia/Riyadh" }).format(new Date(at));
/** "September 2020" */
export const monthOf = (at: string, lang: Locale) => new Intl.DateTimeFormat(lang === "ar" ? "ar-EG-u-nu-latn" : "en-GB",
  { month: "long", year: "numeric", timeZone: "Asia/Riyadh" }).format(new Date(at));

/** "65 products", in the forms of both languages. */
export function productWords(count: number, lang: Locale): string {
  const shown = count.toLocaleString("en-US"), last = count % 100;
  if (lang === "en") return `${shown} ${count === 1 ? "product" : "products"}`;
  if (count === 1) return "منتج واحد";
  if (count === 2) return "منتجان";
  return `${shown} ${last >= 3 && last <= 10 ? "منتجات" : last >= 11 ? "منتجًا" : "منتج"}`;
}

// ---------------------------------------------------------------- W049: payment methods

export type { KeptMethod };
const methodsAt = "/api/account/payment-methods";
/** `company` is null while no payment company is connected. Then nothing can be kept. */
export type MethodBox = { company: string | null; methods: KeptMethod[] };
const methodBox = ({ company, methods }: Record<string, unknown>): MethodBox | null =>
  Array.isArray(methods) ? { company: typeof company === "string" ? company : null, methods: methods as KeptMethod[] } : null;
export const readMethods = async (account: string, send: Send = fetch) => tell(await call(send, account, methodsAt), methodBox, "failed");
export const changeMethod = async (account: string, { id, revision }: Pick<KeptMethod, "id" | "revision">, action: "default" | "remove", send: Send = fetch) =>
  tell(await call(send, account, `${methodsAt}/${encodeURIComponent(id)}`, { action, revision }), methodBox, "unconfirmed");

export const brandWords: Record<KeptMethod["brand"], Words> = {
  mada: ["مدى", "mada"], visa: ["فيزا", "Visa"], mastercard: ["ماستركارد", "Mastercard"], amex: ["أمريكان إكسبريس", "American Express"], other: ["بطاقة", "Card"],
};
/** "05/28". `expires` is the last month in which the card works, such as 2028-05. */
export const shownExpiry = (expires: string) => expires.slice(5, 7) + "/" + expires.slice(2, 4);
/** A card works until the end of its month in Riyadh. */
export const isExpired = (expires: string, now = Date.now()) => new Date(now + 3 * 3_600_000).toISOString().slice(0, 7) > expires;

// ---------------------------------------------------------------- W050: my addresses

/** `label`: the name that the person gave it, such as "Office". It comes once its lines in WISHES.md are in. */
export type NamedAddress = Address & { label?: string | null };
export const addressName = ({ label, firstName, lastName }: Pick<NamedAddress, "label" | "firstName" | "lastName">) => label || `${firstName} ${lastName}`;
/** "King Fahd Road, Al Olaya, Riyadh 12345" */
export const addressLine = ({ fullAddress, district, city, postalCode }: Pick<Address, "fullAddress" | "district" | "city" | "postalCode">, lang: Locale) =>
  [fullAddress.replace(/\s*\n\s*/g, lang === "ar" ? "، " : ", "), district, city].filter(Boolean).join(lang === "ar" ? "، " : ", ") + " " + postalCode;

/** Making it the default, or deleting it. Adding and editing are in the form (components/store/address-form.tsx). */
export const changeAddress = async (account: string, { id, revision }: Pick<Address, "id" | "revision">, action: "default" | "delete", send: Send = fetch) =>
  tell(await call(send, account, `/api/account/addresses/${encodeURIComponent(id)}`, { action, revision }),
    ({ addresses }) => Array.isArray(addresses) ? addresses as Address[] : null, "unconfirmed");

/** The most that one person can keep: `addressLimit` of lib/server/addresses.ts, which a browser cannot import. */
export const mostAddresses = 20;

// ---------------------------------------------------------------- Words

/** return: asking for one. decision: every later step of it. */
export type Doing = "profile" | "phone" | "photo" | "order" | "method" | "address" | "return" | "decision";
const nothing: Record<Doing, Words> = {
  profile: ["لم يُحفظ شيء.", "Nothing was saved."], phone: ["لم يتغيّر رقمك.", "Your number has not changed."], photo: ["لم تتغيّر الصورة.", "The photo has not changed."],
  order: ["لم يُلغَ الطلب.", "The order was not cancelled."], method: ["لم يتغيّر شيء.", "Nothing has changed."], address: ["لم يتغيّر شيء.", "Nothing has changed."],
  return: ["لم يُرسل طلب الإرجاع.", "The return was not asked for."], decision: ["لم يتغيّر طلب الإرجاع.", "The return has not changed."],
};

/** What happened, what is safe and what to do next. Whatever it was about is read again before `stale`, `missing` and `unconfirmed` are said.
 * `read`: whether that reading came through. Without it the page still shows the old state, and says so. `why`: what the reading says about an order that stays. */
export function problemWords({ problem, waitMs = 0 }: Pick<Refused, "problem" | "waitMs">, doing: Doing, lang: Locale, read = true, why: Stays | null = null): string {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const same = t(...nothing[doing]);
  if (!read && problem === "unconfirmed") return t("انقطع الاتصال، ولا نعرف إن حُفظ التغيير. حمّل الصفحة من جديد لترى المحفوظ.",
    "The connection broke, and we do not know whether your change was saved. Load the page again to see what is saved.");
  if (!read && (problem === "stale" || problem === "conflict" || problem === "missing" || problem === "state")) return t(`تغيّر هذا في مكان آخر. ${same} حمّل الصفحة من جديد.`,
    `This was changed elsewhere. ${same} Load the page again.`);
  switch (problem) {
    case "invalid": return t("راجع الحقول المحددة.", "Look at the marked fields.");
    case "stale": case "conflict": return doing === "profile"
      ? t("تغيّر حسابك في مكان آخر. ما كتبته ما زال هنا، احفظ مرة أخرى.", "Your account was changed elsewhere. What you typed is still here. Save again.")
      : t(`تغيّر هذا في مكان آخر، وهذه حالته الآن. ${same}`, `This was changed elsewhere. This is how it stands now. ${same}`);
    case "missing": return t(`لم يعد هذا موجودًا. ${same}`, `This no longer exists. ${same}`);
    case "state": return t(`سبقت خطوة أخرى هذه الخطوة، وهذه الحالة الآن. ${same}`, `Another step came before this one. This is how it stands now. ${same}`);
    case "too_late": if (doing !== "order") return t(`انتهت مهلة الإرجاع. ${same}`, `The time to give this back has run out. ${same}`);
      return why === "store" ? t("أكّد المتجر الطلب قبل قليل، فلم يعد إلغاؤه ممكنًا.", "The store has just confirmed the order, so it can no longer be cancelled.")
        : why === "code" ? t("أُرسل إليك الكود الرقمي لهذا الطلب، فلم يعد إلغاؤه ممكنًا.", "The digital code of this order has been sent to you, so it can no longer be cancelled.")
        : why === "both" ? t("أكّد متجر جزءًا من هذا الطلب، وأُرسل إليك الكود الرقمي للجزء الآخر، فلم يعد إلغاؤه ممكنًا.",
          "A store has confirmed one part of this order, and the digital code of the other part has been sent to you, so it can no longer be cancelled.")
        : t("لم يعد إلغاء هذا الطلب ممكنًا. حمّل الصفحة من جديد لترى حالته.", "This order can no longer be cancelled. Load the page again to see how it stands.");
    case "used": return t("طُلب رمز آخر بعد هذا. اطلب رمزًا جديدًا.", "Another code was asked for after this one. Ask for a new code.");
    case "full": return t(`وصلت إلى الحد الأقصى. ${same}`, `You have reached the most that can be kept. ${same}`);
    case "too_many": {
      const minutes = Math.max(1, Math.ceil(waitMs / 60_000));
      return t(`محاولات كثيرة. حاول بعد ${minutes === 1 ? "دقيقة" : minutes === 2 ? "دقيقتين" : `${minutes} ${minutes <= 10 ? "دقائق" : "دقيقة"}`}.`,
        `Too many tries. Try again in ${minutes} ${minutes === 1 ? "minute" : "minutes"}.`);
    }
    case "signed_out": return t(`انتهت جلستك. سجّل الدخول ثم حاول مرة أخرى. ${same}`, `Your session has ended. Sign in, then try again. ${same}`);
    case "other_account": return t(`سُجّل الدخول الآن بحساب آخر في هذا المتصفح. ${same}`, `Another account is signed in on this browser now. ${same}`);
    case "denied": return t(`لا يُسمح لهذا الحساب بذلك. ${same}`, `This account may not do that. ${same}`);
    case "unavailable": case "failed": return t(`تعذّر ذلك الآن. ${same} حاول مرة أخرى.`, `That did not work just now. ${same} Try again.`);
    case "unconfirmed": return t("انقطع الاتصال قبل أن يصل الرد. هذا هو المحفوظ الآن. إن لم تجد تغييرك فحاول مرة أخرى.",
      "The connection broke before the answer came. This is what is saved now. If your change is not there, try again.");
  }
}

/** Before the person cancels an order: what goes, and what stays. */
export function cancelQuestion(why: Stays | null, lang: Locale): string {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  switch (why) {
    case "store": return t("يُلغى فقط ما لم يؤكده متجره بعد. الباقي يصلك كالمعتاد.", "Only what its store has not confirmed yet is cancelled. The rest still comes to you.");
    case "code": return t("يُلغى الطلب ما عدا الجزء الذي أُرسل إليك كوده الرقمي. هذا الجزء يبقى كما هو.",
      "The order is cancelled, except the part whose digital code was sent to you. That part stays as it is.");
    case "both": return t("يُلغى فقط ما لم يؤكده متجره ولم يُرسل إليك كوده الرقمي. الباقي يبقى كما هو.",
      "Only what its store has not confirmed, and whose digital code was not sent to you, is cancelled. The rest stays as it is.");
    default: return t("لا يمكن التراجع عن الإلغاء.", "This cannot be undone.");
  }
}
/** After the server has cancelled what it could. */
export function cancelledWords(number: string, why: Stays | null, lang: Locale): string {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  switch (why) {
    case "store": return t(`أُلغي ما لم يؤكده المتجر من الطلب ${number}. أكّد متجر آخر جزأه قبل ذلك، فبقي كما هو.`,
      `What no store had confirmed of order ${number} is cancelled. Another store had confirmed its part before that, so it stays.`);
    case "code": return t(`أُلغي ما أمكن إلغاؤه من الطلب ${number}. بقي الجزء الذي أُرسل إليك كوده الرقمي.`,
      `What could still be cancelled of order ${number} is cancelled. The part whose digital code was sent to you stays.`);
    case "both": return t(`أُلغي ما أمكن إلغاؤه من الطلب ${number}. بقي ما أكّده متجره وما أُرسل إليك كوده الرقمي.`,
      `What could still be cancelled of order ${number} is cancelled. What its store had confirmed stays, and so does the part whose digital code was sent to you.`);
    default: return t(`أُلغي الطلب ${number}.`, `Order ${number} is cancelled.`);
  }
}

/** Under a box of the profile or the phone window. */
export function profileFieldWords(name: string, error: string, lang: Locale): string {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  if (error === "too_long") return t("النص أطول من المسموح.", "This is too long.");
  if (error === "required") return name === "fullName" ? t("اكتب اسمك.", "Enter your name.") : t("هذا الحقل مطلوب.", "This field is required.");
  if (name === "birthDate") return t("اكتب يومًا صحيحًا، مثل 31 ديسمبر 2000، أو اترك الخانات الثلاث فارغة.", "Enter a real day, such as 31 December 2000, or leave all three boxes empty.");
  if (name === "phone") return error === "unchanged" ? t("هذا رقمك الحالي.", "This is your number already.") : t("اكتب رقم جوال سعوديًا، مثل 50 123 4567.", "Enter a Saudi mobile number, such as 50 123 4567.");
  if (name === "code") return error === "expired" ? t("انتهت مدة هذا الرمز. اطلب رمزًا جديدًا.", "This code has run out. Ask for a new one.") : t("الرمز غير صحيح. راجع الرسالة.", "The code is not right. Look at the message again.");
  return t("راجع هذا الحقل.", "Check this field.");
}
