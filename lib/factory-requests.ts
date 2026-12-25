// F002 and F003, what a factory was asked to make: the addresses and the words. Used by the pages and in the browser.
import type { Locale } from "./catalog.ts";
import { searchWords, shown } from "./factories.ts";
import { unitsOf } from "./manufacturing.ts";
import type { Batch, FactoryRequest, Label, Offer } from "./server/manufacturing.ts";
import { amountText, minorOf, today } from "./supplier-quotes.ts";
import { listAddress, listQuery, readList, type ListAddress } from "./supplier-requests.ts";

type Words = readonly [ar: string, en: string];

export const requestsTitle = { ar: "طلبات التصنيع", en: "Manufacturing requests" };
export const requestTitle = { ar: "تفاصيل الطلب", en: "Request details" };

/** One copy of a request as its factory sees it. Why it was closed is not said: others may have been asked. */
export const offerWords: Record<Offer["status"], Words> = {
  new: ["جديد", "New"], review: ["قيد المراجعة", "In review"], ready: ["جاهز للتسعير", "Ready to price"], quoted: ["أُرسل عرض السعر", "Quote sent"], accepted: ["قُبل عرضك", "Quote accepted"],
  production: ["قيد التصنيع", "In production"], completed: ["مكتمل", "Completed"], rejected: ["اعتذرت عنه", "Declined"], closed: ["أغلقه التاجر", "Closed by the trader"],
};

// ---------- the list ----------

const { new: fresh, review, ready, quoted, accepted, production, completed } = offerWords;
export type Group = "progress" | "cancelled" | Exclude<Offer["status"], "rejected" | "closed">;
/** The groups of the list. What is under way has its exact states below it. */
export const groupWords: Record<Group, Words> = { new: fresh, progress: ["قيد التنفيذ", "In progress"], review, ready, quoted, accepted, production, completed, cancelled: ["ملغي", "Cancelled"] };
export const groups = Object.keys(groupWords) as Group[];
export const underWay: readonly Group[] = ["review", "ready", "quoted", "accepted", "production"];

export type RequestsAddress = ListAddress & { month: string; sku: string };
export function readRequests(params: URLSearchParams): RequestsAddress {
  const month = params.get("month") ?? "";
  return { ...readList(params, groups), month: /^2[01]\d\d-(?:0[1-9]|1[0-2])$/.test(month) ? month : "", sku: searchWords(params.get("sku")).slice(0, 64) };
}
const filled = (fields: Record<string, string>) => Object.entries(fields).filter(([, value]) => value);
export function requestsAddress(store: string, now: RequestsAddress, change: Partial<RequestsAddress> = {}): string {
  const { month, sku, ...rest } = { ...now, page: "1", ...change }, more = new URLSearchParams(filled({ month, sku }));
  return listAddress("/factory/requests", store, rest, rest) + (more.size ? "&" + more : "");
}
/** What the server is asked. */
export const requestsQuery = (now: RequestsAddress) => new URLSearchParams([...listQuery(now), ...filled({ month: now.month, sku: now.sku })]);
export const requestAddress = (store: string, request: string) => `/factory/requests/${encodeURIComponent(request)}?` + new URLSearchParams({ store });

export type Row = Pick<Offer, "id" | "status" | "sentAt"> & Pick<FactoryRequest, "number"> & {
  trader: { name: Partial<Label>; city: Partial<Label> } | null; productType: Partial<Label> | null; sku: string | null; sizes: string | null; color: Partial<Label> | null;
  picture: string | null; quantity: number; minimumUnits: number;
};
export type Rows = {
  page: number; pageSize: number; total: number; counts: Partial<Record<Group, number>>; items: Row[]; skus: string[];
  /** From the accepted quote to the last receipt. Null until something was completed. */
  averageDays: number | null;
};

// ---------- one request: the quote and the plan ----------

/** A quote can be written, changed or refused until it is accepted. */
export const mayQuote = (status: Offer["status"]) => ["new", "review", "ready", "quoted"].includes(status);

type Errors = Record<string, string>;
/** The fields as the server takes them, or what is wrong. The names of the errors are the server's own. */
type Read = { fields: Record<string, unknown> } | { errors: Errors };
const either = (errors: Errors, fields: Record<string, unknown>): Read => Object.keys(errors).length ? { errors } : { fields };
const missing = (text: string) => text.trim() ? "invalid" : "required";
const notesOf = (text: string) => text.trim() ? { notes: text.trim() } : {};

export const readReason = (text: string): Read => either(text.trim() ? {} : { reason: "required" }, { reason: text.trim() });

export type QuoteForm = { quantity: string; total: string; readyOn: string; notes: string };
export const quoteOf = ({ quote, specification }: Pick<FactoryRequest, "quote" | "specification">): QuoteForm =>
  ({ quantity: String(quote?.quantity ?? specification.quantity ?? ""), total: amountText(quote?.totalMinor ?? null), readyOn: quote?.readyOn ?? "", notes: quote?.notes ?? "" });
export function readQuote(form: QuoteForm, now = today()): Read {
  const quantity = unitsOf(form.quantity), totalMinor = minorOf(form.total);
  return either({ ...(quantity === null && { quantity: missing(form.quantity) }), ...(!totalMinor && { totalMinor: missing(form.total) }), ...(form.readyOn < now && { readyOn: form.readyOn ? "past" : "required" }) },
    { quantity, totalMinor, currency: "SAR", readyOn: form.readyOn, ...notesOf(form.notes) });
}

/** What is agreed and not in a batch yet can be planned, until everything was received. */
export const mayPlan = ({ status, unplanned }: Pick<Offer, "status" | "unplanned">) => ["accepted", "production"].includes(status) && !!unplanned;
/** The one step that can be started or finished now: they go one after the other. */
export const nextStep = ({ status, steps }: Pick<Batch, "status" | "steps">) => ["planned", "started"].includes(status) ? steps.find(({ finishedAt }) => !finishedAt)?.number : undefined;

export type PlanStep = { name: string; line: string; startsOn: string; endsOn: string };
export type PlanForm = { quantity: string; steps: PlanStep[] };
export const mostSteps = 20;
export const planOf = (batch: Batch | null, unplanned: number, lang: Locale, now = today()): PlanForm => batch
  ? { quantity: String(batch.quantity), steps: batch.steps.map(one => ({ name: shown(one.name, lang), line: one.line ?? "", startsOn: one.startsOn, endsOn: one.endsOn })) }
  : { quantity: String(unplanned), steps: [{ name: "", line: "", startsOn: now, endsOn: "" }] };
/** `batch`: the one whose plan is changed. A name that was not touched keeps both its languages. */
export function readPlan(form: PlanForm, batch: Batch | null, lang: Locale): Read {
  const quantity = unitsOf(form.quantity), errors: Errors = quantity === null ? { quantity: missing(form.quantity) } : {};
  form.steps.forEach(({ name, startsOn, endsOn }, n) => {
    if (!name.trim()) errors[`steps.${n}.name`] = "required";
    if (!startsOn) errors[`steps.${n}.startsOn`] = "required";
    if (!endsOn || endsOn < startsOn) errors[`steps.${n}.endsOn`] = endsOn ? "order" : "required";
  });
  const names = batch?.steps.map(one => one.name) ?? [];
  return either(errors, { ...(batch && { batch: batch.id }), quantity, steps: form.steps.map(({ name, line, startsOn, endsOn }) =>
    ({ name: names.find(one => shown(one, lang) === name.trim()) ?? { [lang]: name.trim() }, ...(line.trim() && { line: line.trim() }), startsOn, endsOn })) });
}
export function readHandover(batch: Batch, form: { quantity: string; notes: string }): Read {
  const quantity = unitsOf(form.quantity), errors: Errors = {};
  if (quantity === null) errors.quantity = missing(form.quantity); else if (quantity > batch.quantity) errors.quantity = "too_high";
  return either(errors, { batch: batch.id, quantity, ...notesOf(form.notes) });
}

export function errorWords(error: string, lang: Locale): string {
  const words: Record<string, Words> = {
    required: ["هذا الحقل مطلوب.", "This field is required."], past: ["اختر اليوم أو يومًا بعده.", "Choose today or a later day."], order: ["لا يمكن أن يسبق هذا التاريخ ما قبله.", "This date cannot be before the one it follows."],
    too_high: ["هذا أكثر من الكمية المتاحة.", "This is more than what is there."], too_long: ["النص أطول من المسموح.", "The text is too long."],
  };
  return (Object.hasOwn(words, error) ? words[error]! : ["صحّح هذه القيمة.", "Correct this value."] as const)[lang === "ar" ? 0 : 1];
}
