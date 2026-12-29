// The draft of a manufacturing request, shared by SUP-016 (factories), SUP-017 (needs) and SUP-019 (delivery):
// the form, its checks, the complete input for the server, the calls, and what the person reads. Nothing here sends a request.
import type { Locale } from "./catalog.ts";
import { forAccount } from "./for-account.ts";
import type { FieldError, Label, Offer, Specification, SupplierRequest } from "./server/manufacturing.ts";
import { checkDelivery } from "./supplier-manufacturing-delivery.ts";

export type DraftFactory = Offer["factory"];
export const labelFields = ["category", "productType", "color", "print", "fabric"] as const;
export type LabelField = typeof labelFields[number];

/** Everything as the person typed it. Empty means not filled in: a draft may be incomplete. */
export type DraftForm = Record<LabelField, Label> & {
  /** Public ids. SUP-016 puts the first one in. */
  factories: string[];
  sku: string; quantity: string; sizes: string; notes: string;
  /** SUP-019. */
  wishedOn: string; speed: NonNullable<Specification["speed"]> | ""; packaging: NonNullable<Specification["packaging"]> | ""; requirements: string;
};
/** By the server's own names, such as "quantity" and "category.en". */
export type DraftErrors = Record<string, FieldError>;

/** `today` is the server's day in Riyadh. `savedWish` is the day in the stored draft, which may have passed since. Both YYYY-MM-DD. */
export type DraftDay = { today: string; savedWish: string | null };

/** What a step gets. It keeps no state of its own that the person would miss. */
export type StepProps = {
  lang: Locale;
  form: DraftForm;
  errors: DraftErrors;
  day: DraftDay;
  /** `fields` are the errors that this change answers. */
  edit(change: Partial<DraftForm>, ...fields: string[]): void;
  /** For what only the browser knows, such as a half-typed day, which it gives as an empty one. Null takes it back. */
  report(field: string, code: FieldError | null): void;
};

export const steps = ["needs", "delivery", "review"] as const;
export type Step = typeof steps[number];
const deliveryFields: readonly string[] = ["wishedOn", "speed", "packaging", "requirements"];
/** The step that shows a field. Null: no step does. */
export function stepOf(field: string): Exclude<Step, "review"> | null {
  const name = field.split(".")[0]!;
  if (deliveryFields.includes(name)) return "delivery";
  return (labelFields as readonly string[]).includes(name) || ["sku", "quantity", "sizes", "notes"].includes(name) ? "needs" : null;
}

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
export const isDraftId = (id: string) => uuid.test(id);
export const draftAddress = (store: string, at: { draft?: string; factory?: string; page?: number } = {}) =>
  "/supplier/manufacturing?" + new URLSearchParams({ store, ...(at.draft && { draft: at.draft }), ...(at.factory && { factory: at.factory }),
    ...(at.page && at.page > 1 && { page: String(at.page) }) });

/** The directory of factories. With one, SUP-016 opens its profile again. */
export const factoriesAddress = (store: string, factory = "") => "/supplier/factories?" + new URLSearchParams({ store, ...(factory && { factory }) });

// The form.
const both = (label: Label | null | undefined): Label => ({ ar: label?.ar ?? "", en: label?.en ?? "" });

/** `factory`: the one that a new draft begins with. */
export function formOf(saved: SupplierRequest | null, factory?: DraftFactory | null): DraftForm {
  const from = saved?.specification;
  return {
    factories: saved ? (saved.factories ?? []).map(({ id }) => id) : factory ? [factory.id] : [],
    category: both(from?.category), productType: both(from?.productType), color: both(from?.color), print: both(from?.print), fabric: both(from?.fabric),
    sku: from?.sku ?? "", quantity: from?.quantity == null ? "" : String(from.quantity), sizes: from?.sizes ?? "", notes: from?.notes ?? "",
    wishedOn: from?.wishedOn ?? "", speed: from?.speed ?? "", packaging: from?.packaging ?? "", requirements: from?.requirements ?? "",
  };
}

export const quantityLimit = 10_000_000;
/** In 0-9, Arabic or Persian digits, with or without a comma before every three. "1.5", "1,50" and "5 00" are no quantity. */
export function readQuantity(typed: string): number | "invalid" | "too_high" {
  const plain = typed.trim().replace(/[\u0660-\u0669\u06F0-\u06F9]/g, digit => String(digit.charCodeAt(0) & 15));
  if (!/^(?:[0-9]+|[0-9]{1,3}(?:[,\u066C][0-9]{3})+)$/.test(plain)) return "invalid";
  const count = Number(plain.replace(/[,\u066C]/g, ""));
  return count < 1 ? "invalid" : count > quantityLimit ? "too_high" : count;
}

/** As the server cleans it. */
const clean = (text: string) => text.replace(/\r\n?/g, "\n").trim();

/** The server's own rules, so that the person reads them before a request. It checks again. */
export function checkDraft(form: DraftForm, day: DraftDay): DraftErrors {
  const errors: DraftErrors = {};
  const text = (field: string, value: string, limit: number, lines = false) => {
    const given = clean(value);
    if (/[\p{Cc}\p{Cs}\ufffd]/u.test(lines ? given.replaceAll("\n", "") : given)) errors[field] = "invalid";
    else if (given.length > limit) errors[field] = "too_long";
  };
  for (const name of labelFields) {
    const { ar, en } = form[name];
    // One language alone cannot be saved, and it is never copied into the other.
    if (!clean(ar) && clean(en)) errors[`${name}.ar`] = "required"; else text(`${name}.ar`, ar, 120);
    if (!clean(en) && clean(ar)) errors[`${name}.en`] = "required"; else text(`${name}.en`, en, 120);
  }
  text("sku", form.sku, 64);
  if (form.quantity.trim()) { const count = readQuantity(form.quantity); if (typeof count === "string") errors.quantity = count; }
  text("sizes", form.sizes, 120);
  text("notes", form.notes, 2000, true);
  return { ...errors, ...checkDelivery(form, day) };
}

/** `Specification` without the files: they stay at the draft whatever is saved, and are removed only through /api/files.
 * A field that the server learns later is missing here, so this does not compile until somebody decides about it. */
export type DraftInput = { factories: string[] } & Omit<Specification, "files">;

/** The WHOLE draft, because `edit` replaces it: what is not named here is erased. Only for a form without errors.
 * Null: this person may not see the files, so saving would take away the main picture without a word. Then nothing may be saved. */
export function draftInput(form: DraftForm, saved: SupplierRequest | null): DraftInput | null {
  if (saved && saved.specification.files === null) return null;
  const text = (value: string) => clean(value) || null;
  const label = ({ ar, en }: Label) => clean(ar) || clean(en) ? { ar: clean(ar), en: clean(en) } : null;
  const count = form.quantity.trim() ? readQuantity(form.quantity) : null;
  if (typeof count === "string") throw new Error("A wrong quantity never leaves the form");
  return {
    factories: form.factories,
    category: label(form.category), productType: label(form.productType), color: label(form.color), print: label(form.print), fabric: label(form.fabric),
    sku: text(form.sku), quantity: count, sizes: text(form.sizes), notes: text(form.notes),
    wishedOn: form.wishedOn || null, speed: form.speed || null, packaging: form.packaging || null, requirements: text(form.requirements),
    picture: saved?.specification.picture ?? null,
  };
}

/** Whether the server holds what was sent. The answer to a repeated click is the draft as it is NOW, perhaps with somebody else's change. */
export const holds = (now: SupplierRequest, sent: DraftInput) => JSON.stringify(draftInput(formOf(now), now)) === JSON.stringify(sent);

// The calls.
/** One click. Sent again as it is after a lost answer, it is done once: the server knows its key. */
export type Attempt = { id: string | null; input: DraftInput; key: string; revision?: string };
/** The page may not stay open: what was typed and loaded leaves the screen. */
const losses = ["signed_out", "denied", "other_account"] as const;
export type Loss = typeof losses[number];
const refusals = [...losses, "missing", "stale", "status", "invalid", "unconfirmed"] as const;
export type Refusal = typeof refusals[number] | "failed" | "files_hidden";
export type Saved = { ok: true; request: SupplierRequest } | { ok: false; refusal: Refusal; fields?: DraftErrors };
export const lossOf = (refusal: Refusal) => losses.find(one => one === refusal) ?? null;
type Send = (address: string, init: RequestInit) => Promise<Response>;

/** Creates or edits, and never anything else. */
export async function saveDraft(account: string, store: string, { id, input, key, revision }: Attempt, send: Send = fetch): Promise<Saved> {
  try {
    const response = await send(`/api/supplier/manufacturing/${store}${id ? "/" + id : ""}`, {
      method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json", ...forAccount(account) },
      body: JSON.stringify({ ...(id && { action: "edit", revision }), key, ...input }), signal: AbortSignal.timeout(20_000),
    });
    const answer = await response.json().catch(() => null) as { result?: SupplierRequest; error?: string; fields?: DraftErrors } | null;
    if (response.ok) {
      const request = answer?.result;
      // Without an answer of ours, as from the sign-in page of a hotel, nobody knows whether it was saved.
      if (!request || !isDraftId(request.id) || (id && request.id !== id)) return { ok: false, refusal: "unconfirmed" };
      // Saved, but the right to read was withdrawn meanwhile: the server gives no more than the number.
      if (!request.specification) return { ok: false, refusal: "denied" };
      if (request.status !== "draft") return { ok: false, refusal: "status" };
      return holds(request, input) ? { ok: true, request } : { ok: false, refusal: "stale" };
    }
    const known = refusals.find(one => one === answer?.error);
    return { ok: false, refusal: known ?? (response.status >= 500 && !answer?.error ? "unconfirmed" : "failed"), ...(answer?.fields && { fields: answer.fields }) };
  } catch {
    return { ok: false, refusal: "unconfirmed" };
  }
}

/** Whether the page may stay open. Null when it may, and also when nobody could say: a lost connection takes nothing away. */
export async function askAccess(account: string, store: string, send: Send = fetch): Promise<Loss | null> {
  try {
    const response = await send(`/api/supplier/manufacturing/${store}/access`, { credentials: "same-origin", cache: "no-store",
      headers: forAccount(account), signal: AbortSignal.timeout(20_000) });
    if (response.ok) return null;
    const answer = await response.json().catch(() => null) as { error?: string } | null;
    return losses.find(one => one === answer?.error) ?? null;
  } catch {
    return null;
  }
}

// The words.
export function refusalWords(refusal: Refusal, lang: Locale): string {
  const words: Record<Refusal, readonly [ar: string, en: string]> = {
    signed_out: ["انتهت جلستك.", "Your session ended."],
    denied: ["لم تعد لديك صلاحية لمسودات التصنيع في هذا المتجر.", "You no longer have the right to this store's manufacturing drafts."],
    other_account: ["سُجّل الدخول الآن بحساب آخر في هذا المتصفح.", "Another account is signed in on this browser now."],
    missing: ["لم تعد هذه المسودة في متجرك. ما كتبته باقٍ هنا.", "This draft is no longer in your store. What you wrote is still here."],
    stale: ["غيّر شخص آخر هذه المسودة، ولم نستبدل تغييره. ما كتبته باقٍ هنا.", "Somebody else changed this draft, and their change was not replaced. What you wrote is still here."],
    status: ["لم يعد هذا الطلب مسودة، فلا يمكن تغييره هنا.", "This request is no longer a draft, so it cannot be changed here."],
    invalid: ["لم يُحفظ شيء. صحّح الحقول المحددة.", "Nothing was saved. Correct the marked fields."],
    unconfirmed: ["لم يصلنا رد، وقد تكون المسودة حُفظت. تحقّق من اتصالك ثم أعد المحاولة: لن تُحفظ مرتين.", "No answer came back, and the draft may be saved. Check your connection, then try again: it is not saved twice."],
    files_hidden: ["لم يُحفظ شيء: لا يمكنك رؤية ملفات هذه المسودة، وقد يحذف الحفظ صورتها الرئيسية.", "Nothing was saved: you may not see this draft's files, and saving could remove its main picture."],
    failed: ["لم يُحفظ شيء. حاول مرة أخرى بعد قليل.", "Nothing was saved. Try again in a moment."],
  };
  return words[refusal][lang === "ar" ? 0 : 1];
}

/** What stands under a field. */
export function errorWords(field: string, code: FieldError, lang: Locale): string {
  const [name, language] = field.split("."), t = (ar: string, en: string) => lang === "ar" ? ar : en;
  if (name === "quantity") return code === "too_high" ? t("أكبر كمية هي 10,000,000.", "The largest quantity is 10,000,000.") : t("اكتب عددًا صحيحًا من 1 إلى 10,000,000.", "Write a whole number from 1 to 10,000,000.");
  if (code === "required" && language === "ar") return t("اكتبه بالعربية أيضًا، أو امسح الإنجليزية.", "Write it in Arabic too, or clear the English.");
  if (code === "required" && language === "en") return t("اكتبه بالإنجليزية أيضًا، أو امسح العربية.", "Write it in English too, or clear the Arabic.");
  if (code === "too_long") {
    const limit = name === "sku" ? "64" : name === "notes" || name === "requirements" ? "2,000" : "120";
    return t(`النص أطول من ${limit} حرف.`, `This is longer than ${limit} characters.`);
  }
  if (name === "wishedOn") return code === "past" ? t("هذا اليوم مضى. اختر اليوم أو يومًا بعده.", "This day is over. Choose today or a later day.") : t("اختر يومًا كاملًا، أو امسح الحقل.", "Choose a whole day, or clear the field.");
  if (name === "factories") return t("لا يمكن حفظ المصنع المختار. اختره من جديد من قائمة المصانع.", "The chosen factory cannot be saved. Choose it again from the list of factories.");
  if (name === "picture" || name === "files") return t("تغيّرت ملفات المسودة. افتحها كما هي الآن.", "The draft's files changed. Open it as it is now.");
  return t("في هذا الحقل رموز لا يمكن حفظها.", "This field holds characters that cannot be saved.");
}
