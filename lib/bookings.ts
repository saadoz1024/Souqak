// The free times of a model and the bookings of a store, as the pages show them. Every day and time is in Riyadh, which has
// no summer time. What may be booked is decided on the server (lib/server/bookings.ts).
import type { Locale, Text } from "./catalog.ts";
import { call, type Answer, type Send } from "./vendor-documents.ts";

export const plainDigits = (text: string) => text.replace(/[٠-٩۰-۹]/g, digit => String(digit.charCodeAt(0) % 16));

const zone = "Asia/Riyadh";
const parts = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" });
/** The day in Riyadh, written as 2027-01-31. */
export const today = (now = new Date()) => parts.format(now);

const isMonth = (value: unknown): value is string => typeof value === "string" && /^20\d\d-(0[1-9]|1[0-2])$/.test(value);
/** The month that an address asks for: never one that is over. */
export const readMonth = (value: unknown, now = new Date()) => {
  const first = today(now).slice(0, 7);
  return isMonth(value) && value > first ? value : first;
};
export const nextMonth = (month: string, by: 1 | -1) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)) - 1 + by, 1)).toISOString().slice(0, 7);

const inUtc = (day: string) => new Date(day + "T00:00:00Z");
const words = (lang: Locale, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(lang === "ar" ? "ar-SA-u-ca-gregory-nu-latn" : "en-GB", options);
export const monthName = (month: string, lang: Locale) => words(lang, { timeZone: "UTC", month: "long", year: "numeric" }).format(inUtc(month + "-01"));
export const dayName = (day: string, lang: Locale) => words(lang, { timeZone: "UTC", weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(inUtc(day));
export const momentName = (moment: string, lang: Locale) => words(lang, { timeZone: zone, weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true }).format(new Date(moment));
/** 14:00 becomes 2:00 م or 2:00 pm. */
export const timeName = (time: string, lang: Locale) => {
  const hour = Number(time.slice(0, 2));
  return `${hour % 12 || 12}${time.slice(2)} ${hour < 12 ? lang === "ar" ? "ص" : "am" : lang === "ar" ? "م" : "pm"}`;
};

/** Saturday first, as in the picture. */
export const weekDays = (lang: Locale) => Array.from({ length: 7 }, (_, index) => {
  const day = new Date(Date.UTC(2027, 0, 2 + index));
  return { short: words(lang, { timeZone: "UTC", weekday: "short" }).format(day), long: words(lang, { timeZone: "UTC", weekday: "long" }).format(day) };
});
/** The weeks of a month, seven places each. A place outside the month is null. */
export function weeks(month: string): (string | null)[][] {
  const before = (inUtc(month + "-01").getUTCDay() + 1) % 7, days = inUtc(nextMonth(month, 1) + "-01").getTime() - 864e5;
  const places = [...Array<null>(before).fill(null), ...Array.from({ length: new Date(days).getUTCDate() }, (_, index) => `${month}-${String(index + 1).padStart(2, "0")}`)];
  while (places.length % 7) places.push(null);
  return Array.from({ length: places.length / 7 }, (_, index) => places.slice(index * 7, index * 7 + 7));
}

export type Time = { id: string; startsAt: string; time: string; free: boolean };
export type Day = { date: string; times: Time[] };
/** Only what can be asked for. Taken times are left out: the page has no use for them. */
export const freeDays = (days: Day[]) => days.map(({ date, times }) => ({ date, times: times.filter(({ free }) => free) })).filter(({ times }) => times.length);

export const sessions = ["fashion", "products", "ads"] as const;
export type Session = (typeof sessions)[number];
export const sessionNames: Record<Session, Text> = {
  fashion: { ar: "تصوير أزياء", en: "Fashion shoot" }, products: { ar: "تصوير منتجات", en: "Product shoot" }, ads: { ar: "إعلانات", en: "Ads" },
};
export const longestNote = 1000;

export const states = ["waiting", "confirmed", "declined", "cancelled"] as const;
export type State = (typeof states)[number];
export const stateNames: Record<State, Text> = {
  waiting: { ar: "بانتظار الرد", en: "Waiting for an answer" },
  confirmed: { ar: "مؤكد", en: "Confirmed" },
  declined: { ar: "تم الاعتذار عنه", en: "Declined" },
  cancelled: { ar: "ملغى", en: "Cancelled" },
};
export const readState = (value: unknown): State => states.find(one => one === value) ?? "waiting";

export type Asked = { id: string; startsAt: string; session: Session; state: string };
const model = (store: string, id: string) => `/api/vendor/services/${store}/model/${encodeURIComponent(id)}`;
export const readTimes = (account: string, store: string, id: string, month: string, send: Send = fetch): Promise<Answer<{ days: Day[] }>> =>
  call(send, account, `${model(store, id)}/times?month=${month}`, "GET");
/** The same key again answers with the request that was saved, so after a lost answer it is simply asked once more. */
export async function askFor(account: string, store: string, id: string, wish: { key: string; time: string; session: Session; notes?: string }, send: Send = fetch): Promise<Answer<Asked>> {
  const once = () => call<Asked>(send, account, model(store, id) + "/bookings", "POST", wish);
  const answer = await once();
  return answer.ok || answer.code !== "unconfirmed" ? answer : once();
}

// ---- The answer of Souqak's team
export type Step = "confirm" | "decline" | "cancel";
export const longestReason = 500;
export const staffBookingsPage = (state: State = "waiting", page = 1) => {
  const query = new URLSearchParams({ ...(state !== "waiting" && { state }), ...(page > 1 && { page: String(page) }) }).toString();
  return "/staff/bookings" + (query && "?" + query);
};
/** The same answer of the same person again is answered with "ok", so after a lost answer it is simply sent once more. */
export async function answerBooking(account: string, id: string, action: Step, revision: string, reason?: string, send: Send = fetch): Promise<Answer<{ state: State }>> {
  const once = () => call<{ state: State }>(send, account, "/api/staff/bookings/" + encodeURIComponent(id), "POST", { action, revision, ...(reason !== undefined && { reason }) });
  const answer = await once();
  return answer.ok || answer.code !== "unconfirmed" ? answer : once();
}
/** Why the answer was not saved, and what to do now. */
export function answerWords(code: string, lang: Locale): string {
  const other = ["غيّر شخص آخر من الفريق هذا الطلب قبلك. ما تراه الآن هو آخر حالة له.", "Somebody else of the team changed this request before you. What you see now is its latest state."];
  const [ar, en] = ({
    stale: other, closed: other,
    store_stopped: ["أوقف سوقك هذا المتجر، فلا يمكن تأكيد طلبه حتى يُفتح من جديد. يمكنك الاعتذار عنه.", "Souqak has stopped this store, so its request cannot be confirmed until the store is open again. You can decline it."],
    expired: ["انتهى وقت هذا الموعد، فلا يمكن تأكيده. اعتذر عنه.", "The time of this request is over, so it cannot be confirmed. Decline it."],
    own: ["أنت تعمل في هذا المتجر، فيرد على طلبه شخص آخر من الفريق.", "You work for this store, so somebody else of the team answers its request."],
    invalid: ["لم يُحفظ. اكتب سببًا لا يزيد على 500 حرف.", "Not saved. Write a reason of at most 500 characters."],
    missing: ["لم يعد هذا الطلب موجودًا.", "This request no longer exists."],
    denied: ["ليس لحسابك إذن للرد على الحجوزات.", "Your account does not have permission to answer bookings."],
    signed_out: ["انتهى تسجيل دخولك. ادخل من جديد ثم حاول.", "You are signed out. Sign in again, then try once more."],
    other_account: ["سُجّل الدخول الآن بحساب آخر في هذا المتصفح. حدّث الصفحة.", "Another account is signed in on this browser now. Reload the page."],
    unconfirmed: ["لم يصل رد من سوقك، فلا نعرف هل حُفظ. اضغط مرة أخرى، ولن يُحفظ مرتين.", "Souqak did not answer, so we do not know whether it was saved. Press again: it is not saved twice."],
  } as Record<string, string[]>)[code] ?? ["لم يُحفظ. حاول مرة أخرى بعد قليل.", "Not saved. Try again in a moment."];
  return lang === "ar" ? ar! : en!;
}
