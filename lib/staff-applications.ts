// What Souqak's team reads and sends about store applications: words, dates and the calls to our own routes.
import type { Locale } from "./catalog.ts";
import { forAccount } from "./for-account.ts";

export const statuses = ["submitted", "more", "approved", "refused"] as const;
export type Status = typeof statuses[number];
export type Kind = "vendor" | "supplier" | "factory" | "investor";
type Pair = readonly [ar: string, en: string];

/** One row of the list, as lib/server/staff.ts answers it. */
export type Row = { id: string; kind: Kind; status: Status; storeName: string; sentAt: string };
export type HistoryLine = { actor: string; action: string; note: string | null; at: string };
export type SentDocument = { id: string; name: string; bytes: number };
export type StaffApplication = {
  id: string; kind: Kind; status: Status; revision: string; sentAt: string; reason: string | null;
  steps: {
    person: { fullName: string; phone: string; language: "ar" | "en" };
    activities: string[];
    store: { name: string; link: string; description: string; logoId?: string; coverId?: string };
    address: { country: string; postalCode?: string; city: string; buildingType: string; buildingNumber?: string; fullAddress: string };
    /** Only their number for somebody who may read and not decide. */
    documents?: SentDocument[] | number;
  };
};

export const pageSize = 50;
export const mostWords = 2000;

export const statusWords: Record<Status, Pair> = {
  submitted: ["بانتظار المراجعة", "Waiting for review"], more: ["بانتظار التصحيح", "Waiting for a correction"],
  approved: ["مقبول", "Accepted"], refused: ["مرفوض", "Refused"],
};
export const tabWords: Record<Status, Pair> = { ...statusWords, approved: ["المقبولة", "Accepted"], refused: ["المرفوضة", "Refused"] };
export const kindWords: Record<Kind, Pair> = { vendor: ["تاجر", "Vendor"], supplier: ["مورّد", "Supplier"], factory: ["مصنع", "Factory"], investor: ["مستثمر", "Investor"] };
const activityWords: Record<string, Pair> = {
  electronics: ["الإلكترونيات", "Electronics"], fashion: ["الأزياء", "Fashion"], home: ["المنزل", "Home"], sports: ["الرياضة", "Sports"],
  beauty: ["الجمال والصحة", "Beauty and health"], grocery: ["البقالة", "Groceries"], supplies: ["المستلزمات", "Supplies"], toys: ["الألعاب والأطفال", "Toys and baby"],
};
export const countryWords: Record<string, Pair> = { sa: ["المملكة العربية السعودية", "Saudi Arabia"], ae: ["الإمارات العربية المتحدة", "United Arab Emirates"], id: ["إندونيسيا", "Indonesia"] };
export const buildingWords: Record<string, Pair> = { house: ["منزل", "House"], flat: ["شقة", "Flat"], office: ["مكتب", "Office"] };

export const say = (lang: Locale) => (ar: string, en: string) => lang === "ar" ? ar : en;
export const word = (pair: Pair | undefined, lang: Locale, other = "") => pair?.[lang === "ar" ? 0 : 1] ?? other;
export const activitiesText = (list: string[], lang: Locale) => list.map(one => word(activityWords[one], lang, one)).join(lang === "ar" ? "، " : ", ");

export const readStatus = (value: unknown): Status => statuses.find(one => one === value) ?? "submitted";
export const listAddress = (status: Status) => "/staff/applications" + (status === "submitted" ? "" : "?status=" + status);

const zone = "Asia/Riyadh";
/** The day and the time in Riyadh. Put together here, because browsers join them in different ways. */
export function moment(at: string, lang: Locale): { day: string; time: string } {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: zone, day: "numeric", month: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .formatToParts(new Date(at)).map(({ type, value }) => [type, value]));
  const hour = Number(parts.hour), month = new Intl.DateTimeFormat(lang === "ar" ? "ar-EG" : "en-GB", { timeZone: zone, month: "long" }).format(new Date(at));
  const half = hour < 12 ? say(lang)("ص", "AM") : say(lang)("م", "PM");
  return { day: `${parts.day} ${month} ${parts.year}`, time: `${String(hour % 12 || 12).padStart(2, "0")}:${parts.minute} ${half}` };
}

const dayNumber = (at: string) => Math.floor((Date.parse(at) + 3 * 3_600_000) / 86_400_000);
/** Whole days in Riyadh, which has no summer time. */
export function waited(at: string, now: string, lang: Locale): string {
  const days = Math.max(0, dayNumber(now) - dayNumber(at));
  if (days === 0) return say(lang)("اليوم", "Today");
  if (days === 1) return say(lang)("أمس", "Yesterday");
  if (lang === "en") return `${days} days ago`;
  const last = days % 100;
  return days === 2 ? "منذ يومين" : `منذ ${days} ${last >= 3 && last <= 10 ? "أيام" : last >= 11 ? "يومًا" : "يوم"}`;
}

export function size(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kilo = bytes / 1024;
  return kilo < 1024 ? `${Math.round(kilo)} KB` : `${(kilo / 1024).toFixed(1)} MB`;
}
export const phoneText = (phone: string) => phone.replace(/^\+966(\d\d)(\d{3})(\d{4})$/, "+966 $1 $2 $3");

export function documentCount(count: number, lang: Locale): string {
  if (lang === "en") return `${count} ${count === 1 ? "document was" : "documents were"} sent with the application.`;
  if (count === 0) return "لم يُرسل مع الطلب أي مستند.";
  if (count === 1) return "أُرسل مع الطلب مستند واحد.";
  if (count === 2) return "أُرسل مع الطلب مستندان.";
  const last = count % 100;
  return `أُرسل مع الطلب ${count} ${last >= 3 && last <= 10 ? "مستندات" : last >= 11 ? "مستندًا" : "مستند"}.`;
}

/** Files can be read while the application waits, or after a refusal. In between the applicant changes them, and after the
 * acceptance they belong to the store. The database has the same rule. */
export const filesReadable = (status: Status) => status === "submitted" || status === "refused";

// ---------------------------------------------------------------- Calls

export type Action = "ask" | "approve" | "refuse";
/** "changed": somebody was faster. "unconfirmed": nobody knows whether it was saved, and the same press again is safe. */
export type Trouble = "changed" | "own" | "taken" | "files" | "reason" | "denied" | "signed_out" | "other_account" | "missing" | "unconfirmed" | "unavailable";
export type Decided = { ok: true; status: Status; revision: string; at: string } | { ok: false; trouble: Trouble };
type Send = (address: string, init?: RequestInit) => Promise<Response>;

const known: Record<string, Trouble> = {
  stale: "changed", closed: "changed", own: "own", taken: "taken", denied: "denied", signed_out: "signed_out",
  other_account: "other_account", missing: "missing", unconfirmed: "unconfirmed",
};
const address = (id: string) => "/api/staff/applications/" + encodeURIComponent(id);

export async function decide(id: string, revision: string, action: Action, reason: string, account: string, send: Send = fetch): Promise<Decided> {
  try {
    const response = await send(address(id), {
      method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json", ...forAccount(account) },
      body: JSON.stringify({ action, revision, ...(action !== "approve" && { reason }) }),
    });
    const { result, error, fields } = await response.json();
    if (response.ok && result) {
      // The server's clock, as in the history.
      const at = new Date(response.headers.get("date") ?? Date.now()).toISOString();
      return { ok: true, status: result.status, revision: result.revision, at };
    }
    if (error === "invalid") return { ok: false, trouble: fields?.reason ? "reason" : action === "approve" ? "files" : "unavailable" };
    return { ok: false, trouble: known[error] ?? "unavailable" };
  } catch {
    // The connection broke, before or after the server saved it.
    return { ok: false, trouble: "unconfirmed" };
  }
}

export type OpenTrouble = "waiting" | "refused" | "closed" | "gone" | "denied" | "signed_out" | "other_account" | "failed";
export type OpenedDocument = { recordedAt: string | null } & ({ content: Blob } | { trouble: OpenTrouble });

/** First the line in the history, then the content. Without the line the database gives no content. */
export async function openDocument(id: string, file: string, account: string, send: Send = fetch): Promise<OpenedDocument> {
  const init = { credentials: "same-origin" as const, headers: forAccount(account) };
  const refused = async (response: Response): Promise<OpenTrouble> => {
    const code = (await response.json().catch(() => null))?.error;
    if (code === "missing") return "gone";
    return ["waiting", "refused", "closed", "denied", "signed_out", "other_account"].includes(code) ? code : "failed";
  };
  let recordedAt: string | null = null;
  try {
    const looked = await send(`${address(id)}/documents/${encodeURIComponent(file)}`, init);
    if (!looked.ok) return { recordedAt, trouble: await refused(looked) };
    recordedAt = new Date(looked.headers.get("date") ?? Date.now()).toISOString();
    const content = await send("/api/files/" + encodeURIComponent(file), init);
    return content.ok ? { recordedAt, content: await content.blob() } : { recordedAt, trouble: await refused(content) };
  } catch {
    return { recordedAt, trouble: "failed" };
  }
}

export type NextRows = { ok: true; rows: Row[]; more: boolean } | { ok: false; trouble: "denied" | "signed_out" | "other_account" | "failed" };
export async function nextRows(status: Status, last: Row, account: string, send: Send = fetch): Promise<NextRows> {
  const page = async (after: Row): Promise<Row[]> => {
    const response = await send("/api/staff/applications?" + new URLSearchParams({ status, after: after.id, afterAt: after.sentAt }),
      { credentials: "same-origin", headers: forAccount(account) });
    const { result, error } = await response.json();
    if (!response.ok) throw Error(error);
    return result;
  };
  try {
    const rows = await page(last);
    return { ok: true, rows, more: rows.length === pageSize && (await page(rows.at(-1)!)).length > 0 };
  } catch (error) {
    const code = (error as Error).message;
    return { ok: false, trouble: code === "denied" || code === "signed_out" || code === "other_account" ? code : "failed" };
  }
}
