// A supplier's manufacturing request, S016 to S018: its form, its addresses, its files and its words. Used by the pages and in the
// browser.
import type { Locale } from "./catalog.ts";
import { shown, type Partners } from "./factories.ts";
import { forAccount } from "./for-account.ts";
import type { Label, Specification, SupplierRequest } from "./server/manufacturing.ts";
import { call, type Answer, type Document, type Failure, type Limits, type Send } from "./vendor-documents.ts";

export type Factory = NonNullable<SupplierRequest["factories"]>[number];
export type Speed = NonNullable<Specification["speed"]>;
export type Packaging = NonNullable<Specification["packaging"]>;
type Texts = "category" | "productType" | "quantity" | "color" | "sizes" | "print" | "fabric" | "notes" | "requirements";
export type Form = Record<Texts, string> & { factories: Factory[]; speed: Speed | null; packaging: Packaging | null; picture: string | null };
export type Errors = Record<string, string>;
type Words = readonly [ar: string, en: string];

/** The names of the pages. Here and not beside the components: a page on the server gets only a reference out of a browser file, not the words. */
export const formTitle = { ar: "طلب تصنيع جديد", en: "New manufacturing request" };
export const mostFactories = 10;

// ---------- addresses ----------

/** The form: empty, with a factory already chosen, or going on with a draft. */
export const formAddress = (store: string, { request = "", factory = "" } = {}) =>
  "/supplier/manufacturing/new?" + new URLSearchParams({ store, ...(request && { request }), ...(factory && { factory }) });
export const requestAddress = (store: string, request: string) => `/supplier/manufacturing/${encodeURIComponent(request)}?` + new URLSearchParams({ store });
export const requestsAddress = (store: string) => "/supplier/manufacturing?" + new URLSearchParams({ store });

// ---------- the form ----------

const latin = (text: string) => text.replace(/[٠-٩]/g, one => String(one.charCodeAt(0) - 0x660)).replaceAll("٬", ",");

/** A whole number from 1 to 10,000,000, as the server takes it. "1,5" is no thousand and stays wrong. */
export function unitsOf(text: string): number | null {
  const clean = latin(text).trim();
  if (!/^(?:[0-9]{1,8}|[0-9]{1,3}(?:,[0-9]{3})+)$/.test(clean)) return null;
  const count = Number(clean.replaceAll(",", ""));
  return count >= 1 && count <= 10_000_000 ? count : null;
}

export function formOf(before: Specification | null, factories: Factory[], lang: Locale): Form {
  return {
    factories, category: shown(before?.category, lang), productType: shown(before?.productType, lang), quantity: before?.quantity?.toString() ?? "",
    color: shown(before?.color, lang), sizes: before?.sizes ?? "", print: shown(before?.print, lang), fabric: shown(before?.fabric, lang),
    notes: before?.notes ?? "", requirements: before?.requirements ?? "", picture: before?.picture ?? null, packaging: before?.packaging ?? null,
    // As drawn. The one without an extra wish is the only one that may stand there unasked.
    speed: before ? before.speed : "normal",
  };
}

/** A person writes a word in one language, and it is kept as that. Words that were not touched keep what they had. */
const label = (text: string, before: Partial<Label> | null | undefined, lang: Locale): Partial<Label> | null => {
  const clean = text.trim();
  return !clean ? null : before && shown(before, lang) === clean ? before : { [lang]: clean };
};

/** The whole draft: the server takes nothing less, and what this form does not show would be lost without `before`. */
export const fieldsOf = (form: Form, files: string[], before: Specification | null, lang: Locale) => ({
  factories: form.factories.map(({ id }) => id),
  category: label(form.category, before?.category, lang), productType: label(form.productType, before?.productType, lang),
  color: label(form.color, before?.color, lang), print: label(form.print, before?.print, lang), fabric: label(form.fabric, before?.fabric, lang),
  quantity: unitsOf(form.quantity), sizes: form.sizes.trim(), notes: form.notes.trim(), requirements: form.requirements.trim(),
  speed: form.speed, packaging: form.packaging, picture: form.picture, files: files.filter(id => id !== form.picture),
  sku: before?.sku ?? null, wishedOn: before?.wishedOn ?? null,
});

/** A draft may have gaps, but nothing that was written is dropped in silence. */
export function checkForm(form: Form, sending: boolean): Errors {
  const errors: Errors = {};
  if (form.quantity.trim() && unitsOf(form.quantity) === null) errors.quantity = "invalid";
  if (!sending) return errors;
  if (!form.factories.length) errors.factories = "required";
  else if (form.factories.some(({ available }) => !available)) errors.factories = "unavailable";
  for (const name of ["category", "productType", "quantity"] as const) if (!form[name].trim()) errors[name] = "required";
  for (const name of ["speed", "packaging"] as const) if (!form[name]) errors[name] = "required";
  return errors;
}

const places: Record<string, 1 | 2 | 3> = { factories: 1, category: 1, productType: 1, quantity: 1, color: 1, sizes: 1, print: 1, fabric: 1, picture: 1,
  files: 2, notes: 2, speed: 3, packaging: 3, requirements: 3 };
/** The step that holds a field, and nothing for one that this form does not show. */
export const stepOf = (field: string): 1 | 2 | 3 | undefined => Object.hasOwn(places, field) ? places[field] : undefined;

/** The server names a part of a field, such as `category.ar` or `factories.0`. The form shows one message for the whole field. */
export const errorsOf = (fields: Record<string, string>): Errors =>
  Object.fromEntries(Object.entries(fields).map(([name, code]) => [name.split(".")[0]!, code] as const).filter(([name]) => stepOf(name)));

// ---------- the server ----------

/** One click. `wanted` is what the person pressed: after a draft that had to be saved first, the sending follows. */
export type Attempt = { id: string | null; body: Record<string, unknown>; wanted: "draft" | "send" };
export type Saved = Pick<SupplierRequest, "id" | "number" | "status" | "revision">;
const at = (store: string) => "/api/supplier/manufacturing/" + encodeURIComponent(store);
export const saveRequest = (account: string, store: string, { id, body }: Attempt, send: Send = fetch): Promise<Answer<Saved>> =>
  call<Saved>(send, account, at(store) + (id ? "/" + id : ""), "POST", body);

export const findFactories = (account: string, store: string, search: string, send: Send = fetch): Promise<Answer<Partners>> =>
  call<Partners>(send, account, `/api/supplier/factories/${encodeURIComponent(store)}?` + new URLSearchParams({ ...(search && { search }), size: "10" }), "GET");

// ---------- files ----------

export type Files = { files: Document[]; limits: Limits & { maxFiles?: number | null }; open: boolean };
/** Without a request these are the person's own files that belong to none yet. */
export const filesAddress = (store: string, request: string | null) =>
  `/api/files/of/${encodeURIComponent(store)}/manufacturing-attachment` + (request ? "/" + encodeURIComponent(request) : "");
export const readFiles = (account: string, store: string, request: string | null, send: Send = fetch) => call<Files>(send, account, filesAddress(store, request), "GET");
export const fileAddress = (store: string, id: string) => `/api/files/${encodeURIComponent(id)}?` + new URLSearchParams({ as: store });
export const deleteFile = (account: string, store: string, { id, revision }: Pick<Document, "id" | "revision">, send: Send = fetch) =>
  call<null>(send, account, `/api/files/${encodeURIComponent(id)}?` + new URLSearchParams({ as: store, revision }), "DELETE");

export const isPicture = ({ mediaType }: Pick<Document, "mediaType">) => mediaType.startsWith("image/");

/** What speaks against a file before it is sent anywhere. */
export function fileProblem(file: Pick<File, "type" | "size">, { mediaTypes, maxBytes, maxFiles }: Files["limits"], there: number): "type" | "size" | "many" | "empty" | null {
  if (!mediaTypes.includes(file.type)) return "type";
  if (!file.size) return "empty";
  if (file.size > maxBytes) return "size";
  return maxFiles && there >= maxFiles ? "many" : null;
}

/** One file. Only this way of sending tells how far it is. The same key again never saves a second file. */
export function upload(account: string, address: string, file: File, key: string, progress: (percent: number) => void): Promise<Answer<Document>> {
  return new Promise(done => {
    const request = new XMLHttpRequest(), lost = (): Failure => ({ ok: false, code: "unconfirmed", fields: {} });
    request.open("POST", address);
    request.timeout = 5 * 60_000;
    for (const [name, value] of Object.entries({ "Content-Type": file.type || "application/octet-stream", "X-File-Name": encodeURIComponent(file.name), "X-Upload-Key": key, ...forAccount(account) }))
      request.setRequestHeader(name, value);
    request.upload.onprogress = ({ loaded, total }) => progress(total ? Math.floor(loaded / total * 100) : 0);
    request.onload = () => {
      let body: { result?: Document; error?: string } | null = null;
      try { body = JSON.parse(request.responseText); } catch { /* Not an answer of ours. */ }
      done(request.status < 300 && body?.result?.id ? { ok: true, value: body.result } : typeof body?.error === "string" ? { ok: false, code: body.error, fields: {} } : lost());
    };
    request.onerror = request.ontimeout = request.onabort = () => done(lost());
    request.send(file);
  });
}

// ---------- words ----------

const say = ([ar, en]: Words, lang: Locale) => lang === "ar" ? ar : en;

/** The factory reads the same words that the supplier chose. */
export const speedWords: Record<Speed, { name: Words; days: Words }> = {
  economy: { name: ["اقتصادي", "Economy"], days: ["46 - 60 يومًا", "46 - 60 days"] },
  normal: { name: ["عادي", "Standard"], days: ["31 - 45 يومًا", "31 - 45 days"] },
  fast: { name: ["سريع", "Express"], days: ["21 - 30 يومًا", "21 - 30 days"] },
};
export const packagingWords: Record<Packaging, { name: Words; about: Words }> = {
  none: { name: ["بدون تغليف مخصص", "No custom packaging"], about: ["بدون تغليف خاص", "No special packaging"] },
  custom: { name: ["تغليف مخصص", "Custom packaging"], about: ["تصميم تغليف خاص بعلامتك التجارية", "Packaging designed for your brand"] },
  basic: { name: ["تغليف أساسي", "Basic packaging"], about: ["تغليف قياسي للمصنع", "The factory's standard packaging"] },
};

export function sizeWords(bytes: number, lang: Locale): string {
  const [count, unit] = bytes < 1_048_576 ? [Math.max(1, Math.round(bytes / 1024)), ["كيلوبايت", "KB"] as const] : [Math.round(bytes / 104_857.6) / 10, ["ميجابايت", "MB"] as const];
  return count.toLocaleString("en-US") + " " + say(unit, lang);
}

/** "PNG, JPG, PDF" from what the server takes. */
export const typeWords = (mediaTypes: string[]) => mediaTypes.map(one => ({ "image/jpeg": "JPG", "image/png": "PNG", "application/pdf": "PDF" })[one] ?? one.split("/").pop()!.toUpperCase()).join(", ");

export function fileWords(problem: string, limits: Files["limits"] | null, lang: Locale): string {
  const words: Record<string, Words> = {
    type: [`نوع الملف غير مقبول. المقبول: ${typeWords(limits?.mediaTypes ?? [])}.`, `This kind of file is not accepted. Accepted: ${typeWords(limits?.mediaTypes ?? [])}.`],
    size: [`الملف أكبر من ${sizeWords(limits?.maxBytes ?? 0, "ar")}.`, `The file is larger than ${sizeWords(limits?.maxBytes ?? 0, "en")}.`],
    empty: ["الملف فارغ.", "The file is empty."],
    many: [`${limits?.maxFiles} ملفًا على الأكثر.`, `${limits?.maxFiles} files at most.`],
    denied: ["ليست لديك صلاحية لرفع الملفات.", "You do not have the right to upload files."],
    signed_out: ["انتهت جلستك. سجّل الدخول ثم أعد المحاولة.", "You are signed out. Sign in, then try again."],
    unconfirmed: ["انقطع الرفع. أعد المحاولة، ولن يُحفظ الملف مرتين.", "The upload was interrupted. Try again; the file is never saved twice."],
  };
  return say(Object.hasOwn(words, problem) ? words[problem]! : ["لم يُرفع الملف. أعد المحاولة.", "The file was not uploaded. Try again."], lang);
}
/** The same file again can only help where the file itself was not the reason. */
export const mayRepeat = (problem: string) => !["type", "size", "empty", "many", "denied"].includes(problem);

export function errorWords(field: string, code: string, lang: Locale): string {
  const own: Record<string, Words> = {
    "factories required": ["اختر مصنعًا واحدًا على الأقل.", "Choose at least one factory."],
    "factories unavailable": ["لم يعد أحد المصانع في القائمة. احذفه أو اختر غيره.", "One of the factories is not in the list any more. Remove it or choose another one."],
    "factories too_many": ["10 مصانع على الأكثر.", "10 factories at most."],
    "quantity required": ["اكتب الكمية المطلوبة.", "Enter the quantity needed."],
    "packaging required": ["اختر نوع التغليف.", "Choose the packaging."],
    "speed required": ["اختر مدة التسليم.", "Choose the delivery time."],
    "files too_many": ["عدد الملفات أو حجمها أكبر من المسموح. احذف ملفًا.", "There are too many files, or they are too large. Remove one."],
  };
  const any: Record<string, Words> = {
    required: ["هذا الحقل مطلوب.", "This field is needed."],
    too_long: ["النص أطول من المسموح.", "The text is too long."],
    unavailable: ["لم يعد أحد الملفات متاحًا. احذفه وارفعه من جديد.", "One of the files is not available any more. Remove it and upload it again."],
  };
  const other: Words = field === "quantity" ? ["اكتب رقمًا من 1 إلى 10,000,000.", "Enter a number from 1 to 10,000,000."] : ["في هذا الحقل رموز لا يمكن حفظها.", "This field has signs that cannot be saved."];
  return say(own[field + " " + code] ?? any[code] ?? other, lang);
}

export function refusalWords(code: string, lang: Locale): string {
  const words: Record<string, Words> = {
    invalid: ["لم يُحفظ شيء. صحّح الحقول المحددة.", "Nothing was saved. Correct the marked fields."],
    denied: ["لم تعد لديك صلاحية لهذه الخطوة. اطلبها من مالك المتجر.", "You no longer have the right to do this. Ask the store's owner for it."],
    missing: ["لم نجد هذا الطلب في متجرك.", "We could not find this request in your store."],
    stale: ["تغيّر الطلب في نافذة أخرى قبل أن تحفظ. لم يُحفظ شيء.", "The request was changed somewhere else before you saved. Nothing was saved."],
    status: ["أُرسل هذا الطلب من قبل، فلا يمكن تغييره.", "This request was sent already, so it cannot be changed."],
    signed_out: ["انتهت جلستك. سجّل الدخول ثم أعد المحاولة، وما كتبته باقٍ هنا.", "You are signed out. Sign in, then try again. What you wrote stays here."],
    unconfirmed: ["انقطع الاتصال، ولا نعرف إن حُفظ الطلب. أعد المحاولة، ولن يُحفظ مرتين.", "The connection was lost and we do not know whether the request was saved. Try again; it is never saved twice."],
  };
  return say(Object.hasOwn(words, code) ? words[code]! : ["لم يُحفظ الطلب، وما كتبته باقٍ هنا. أعد المحاولة بعد قليل.", "The request was not saved. What you wrote stays here. Try again in a moment."], lang);
}
