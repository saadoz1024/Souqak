// The bell of the header: what the server answers, and where a notice leads. Also the one call that the header's windows share.
import type { Locale } from "./catalog.ts";
import { forAccount } from "./for-account.ts";

export type Send = (address: string, init: RequestInit) => Promise<Response>;
const codes = ["signed_out", "other_account", "denied", "missing", "unconfirmed", "unavailable"] as const;
export type Code = typeof codes[number];
export type Answer<T> = { ok: true; value: T } | { ok: false; code: Code };

/** Something private of the person who is signed in. `account` is the one that the window was opened for, so another one answers
 * `other_account`. A write without an answer is `unconfirmed`: it may have been saved. */
export async function own<T extends object>(path: string, real: (value: Partial<T>) => boolean,
  { account = null, body, send = fetch }: { account?: string | null; body?: object; send?: Send } = {}): Promise<Answer<T>> {
  const lost = { ok: false, code: body ? "unconfirmed" : "unavailable" } as const;
  try {
    const response = await send(path, {
      credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(15_000), keepalive: !!body,
      ...(body && { method: "POST", body: JSON.stringify(body) }),
      headers: { ...(body && { "Content-Type": "application/json" }), ...forAccount(account) },
    });
    const { result, error } = await response.json();
    // A 200 that is not what was asked for is not our server's answer.
    if (response.ok) return result && real(result) ? { ok: true, value: result } : lost;
    return { ok: false, code: codes.find(code => code === error) ?? "unavailable" };
  } catch {
    return lost;
  }
}

/** Whose window this is: the page's account, or the one that is signed in now when the page did not say it. */
export async function whose(owner: string | null | undefined, send?: Send): Promise<Answer<{ accountId: string }>> {
  return owner ? { ok: true, value: { accountId: owner } }
    : own<{ accountId: string }>("/api/account", ({ accountId }) => typeof accountId === "string", { send });
}

export type Notice = { id: string; topic: string; important: boolean; titleAr: string; titleEn: string; textAr: string; textEn: string; at: string; read: boolean };
export type Notices = { items: Notice[]; next: string | null; unread: number };
/** The two tabs of the drawing. */
export type Tab = "all" | "offers";

const base = "/api/notifications";
const list = ({ items, next, unread }: Partial<Notices>) => Array.isArray(items) && (next === null || typeof next === "string") && Number.isInteger(unread);
type Options = { account?: string | null; send?: Send };

export const readNotices = (tab: Tab, before: string | null, options: Options) =>
  own<Notices>(`${base}?${new URLSearchParams({ size: "20", ...(tab === "offers" && { topic: "offers" }), ...(before && { before }) })}`, list, options);

export const countUnread = (options: Options) =>
  own<{ unread: number }>(`${base}/unread`, ({ unread }) => Number.isInteger(unread), options);

/** Everything up to the newest one on the screen: what came after it stays unread. */
export const markThrough = (tab: Tab, newest: string, options: Options) =>
  own<object>(`${base}/read`, () => true, { ...options, body: { through: newest, ...(tab === "offers" && { topic: "offers" }) } });

export const markOne = (id: string, options: Options) => own<object>(`${base}/read`, () => true, { ...options, body: { ids: [id] } });

/** What a notice is about. The server looks first whether this person may still see it. */
export const openNotice = (id: string, options: Options) =>
  own<{ type: string; id: string }>(`${base}/${encodeURIComponent(id)}`, ({ type, id: subject }) => typeof type === "string" && typeof subject === "string", options);

/** The page of a subject, or null while it has none. */
export function placeOf({ type, id }: { type: string; id: string }): string | null {
  const key = encodeURIComponent(id);
  if (type === "account") return "/account";
  if (type === "order") return `/account/orders/${key}`;
  if (type === "support-request") return `/account/cases/support/${key}`;
  return null;
}

/** "9+" would hide little, "99+" fits the circle. */
export const badge = (unread: number) => unread > 99 ? "99+" : String(unread);

/** The words of a notice in the page's language, or in the only one it has. */
export const wordsOf = ({ titleAr, titleEn, textAr, textEn }: Notice, lang: Locale) => lang === "ar"
  ? { title: titleAr || titleEn, text: textAr || textEn } : { title: titleEn || titleAr, text: textEn || textAr };

export const timeOf = (at: string, lang: Locale) => Number.isNaN(Date.parse(at)) ? "" : new Intl.DateTimeFormat(
  lang === "ar" ? "ar-SA-u-ca-gregory-nu-latn" : "en-GB",
  { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Riyadh" }).format(new Date(at));

/** Why a window shows nothing. Every sentence says what to do next. */
export function failedWords(code: Code, lang: Locale): string {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  if (code === "signed_out") return t("انتهت جلستك. سجّل الدخول مرة أخرى.", "Your session has ended. Sign in again.");
  if (code === "other_account") return t("سُجّل الدخول بحساب آخر في هذا المتصفح. حدّث الصفحة.", "Another account is signed in in this browser. Reload the page.");
  if (code === "denied") return t("لا يملك هذا الحساب صلاحية عرض ذلك.", "This account is not allowed to see this.");
  if (code === "missing") return t("لم يعد هذا متاحًا.", "This is no longer available.");
  if (code === "unconfirmed") return t("لم يصل رد، وقد يكون التغيير حُفظ. افتح النافذة من جديد للتأكد.", "There was no answer, so the change may have been saved. Open this window again to check.");
  return t("تعذّر التحميل الآن. حاول مرة أخرى.", "This could not be loaded right now. Try again.");
}
