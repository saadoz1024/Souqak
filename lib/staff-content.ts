// Souqak's own content as the team writes it: the home page, the help and how to reach Souqak. What a form holds, what is sent and
// the calls. What a field may hold is decided by lib/server/content.ts alone: its answer names each field that needs repair.
import type { Locale } from "./catalog.ts";
import { email, matching } from "./field-rules.ts";
import { forAccount } from "./for-account.ts";
import { answerOf, ask, inWords, type Answer, type Pair, type Send } from "./staff-pages.ts";

export const contentParts = ["home", "topics", "articles", "contacts"] as const;
export type ContentPart = typeof contentParts[number];
export const contentPartWords: Record<ContentPart, Pair> = {
  home: ["الصفحة الرئيسية", "Home page"], topics: ["مواضيع المساعدة", "Help topics"], articles: ["مقالات المساعدة", "Help articles"], contacts: ["طرق التواصل", "How to reach us"],
};
export const readContentPart = (value: unknown): ContentPart => contentParts.find(one => one === value) ?? "home";
export const contentAddress = (part: ContentPart) => "/staff/content" + (part === "home" ? "" : "?part=" + part);
/** The name of the kind on the server and of its route. The home page and the contact lines are one kind there. */
export const kindOf = { home: ["content", "items"], contacts: ["content", "items"], topics: ["topic", "topics"], articles: ["article", "articles"] } as const satisfies Record<ContentPart, readonly [string, string]>;

/** The places of the home page from top to bottom, then the contact lines. The names are those of the server. */
export const slotWords: Record<string, Pair> = {
  hero: ["الواجهة الرئيسية", "Main banner"], categories: ["مربعات الفئات", "Category tiles"], pictures: ["الصور تحت الفئات", "Pictures under the categories"], stores: ["المتاجر", "Stores"],
  today: ["عروض اليوم", "Today's deals"], feature: ["العرض المميز", "Featured offer"], tiles: ["مربعات العروض", "Offer tiles"], month: ["منتجات الشهر", "Products of the month"],
  exclusive: ["منتجات حصرية", "Exclusive products"], more: ["المزيد", "More"], "help-email": ["البريد الإلكتروني", "Email"], "help-phone": ["الهاتف", "Phone"],
};
export const isContact = (slot: unknown) => typeof slot === "string" && slot.startsWith("help-");
export const slotsOf = (part: "home" | "contacts") => Object.keys(slotWords).filter(slot => isContact(slot) === (part === "contacts"));
/** The pictures a help topic can have. The help page draws them by these names. */
export const topicIcons: Record<string, Pair> = {
  package: ["الطلبات", "Orders"], truck: ["التوصيل", "Delivery"], "credit-card": ["الدفع", "Payment"], undo: ["الإرجاع", "Returns"], user: ["الحساب", "Account"], store: ["المتاجر", "Stores"],
  tag: ["العروض", "Offers"], "shield-check": ["الأمان", "Safety"], "message-circle": ["التواصل", "Contact"], info: ["معلومات عامة", "General information"],
};
export const targetWords: Record<string, Pair> = { category: ["فئة", "A category"], product: ["منتج", "A product"], store: ["متجر", "A store"] };

/** One saved row, as the server answers it. */
export type ContentRow = { id: string; revision: string; published: boolean; position: number; titleAr: string; titleEn: string; updatedAt: string; startsAt?: string | null; endsAt?: string | null } & Record<string, unknown>;
export type ContentLine = { id: string; actor: string; action: string; at: string };

export type Visible = "hidden" | "later" | "over" | "shown";
export const visibleWords: Record<Visible, Pair> = { hidden: ["مخفي", "Hidden"], later: ["لم يبدأ بعد", "Not started yet"], over: ["انتهى وقته", "Its time is over"], shown: ["منشور", "Published"] };
/** Whether visitors can see it now. A published item outside its time is not shown. */
export function visible({ published, startsAt, endsAt }: Pick<ContentRow, "published" | "startsAt" | "endsAt">, now: string): Visible {
  if (!published) return "hidden";
  if (startsAt && Date.parse(startsAt) > Date.parse(now)) return "later";
  return endsAt && Date.parse(endsAt) <= Date.parse(now) ? "over" : "shown";
}

// ---------------------------------------------------------------- The form

const names = ["slot", "position", "eyebrowAr", "eyebrowEn", "titleAr", "titleEn", "textAr", "textEn", "buttonAr", "buttonEn", "pictureFileId", "targetKind", "targetId", "products", "startsAt", "endsAt",
  "contact", "icon", "topicId", "bodyAr", "bodyEn"] as const;
export type FormKey = typeof names[number];
/** What stands in the fields, all of it as text. Fields a page does not show keep what was saved. */
export type ContentForm = Record<FormKey, string>;

const riyadh = 3 * 3_600_000;
/** A moment as the clock in Riyadh shows it, which is what the field for a day and a time holds. Riyadh has no summer time. */
export const toClock = (at: string) => new Date(Date.parse(at) + riyadh).toISOString().slice(0, 16);
/** An unchanged field sends the saved moment, with its seconds. */
const fromClock = (clock: string, saved: unknown) => !clock ? null : typeof saved === "string" && toClock(saved) === clock ? saved : clock + ":00+03:00";

export function formOf(part: ContentPart, row: ContentRow | null): ContentForm {
  const told = (name: FormKey) => {
    const value = row?.[name];
    if (name === "startsAt" || name === "endsAt") return typeof value === "string" ? toClock(value) : "";
    if (Array.isArray(value)) return value.join("\n");
    return value === undefined || value === null ? "" : String(value);
  };
  const form = Object.fromEntries(names.map(name => [name, told(name)])) as ContentForm;
  return row ? form : { ...form, position: "0", slot: part === "contacts" ? "help-email" : "" };
}
export const sameForm = (one: ContentForm, other: ContentForm) => names.every(name => one[name] === other[name]);

/** What is sent. A pair that is empty in both languages is left out, and a number that is none goes as it was typed, so that the server says so. */
export function toSend(part: ContentPart, form: ContentForm, row: ContentRow | null): Record<string, unknown> {
  const pair = (name: "eyebrow" | "text" | "button") => form[`${name}Ar`].trim() || form[`${name}En`].trim() ? { ar: form[`${name}Ar`], en: form[`${name}En`] } : null;
  const one = (name: FormKey) => form[name].trim() || null, place = form.position.trim();
  const shared = { position: /^[0-9]{1,6}$/.test(place) ? Number(place) : place || null, title: { ar: form.titleAr, en: form.titleEn } };
  if (part === "topics") return { ...shared, icon: one("icon"), text: pair("text") };
  if (part === "articles") return { ...shared, topicId: one("topicId"), body: { ar: form.bodyAr, en: form.bodyEn } };
  return {
    ...shared, slot: one("slot"), eyebrow: pair("eyebrow"), text: pair("text"), button: pair("button"), pictureFileId: one("pictureFileId"), targetKind: one("targetKind"), targetId: one("targetId"),
    products: form.products.split(/[\s,،]+/).filter(Boolean), startsAt: fromClock(form.startsAt, row?.startsAt), endsAt: fromClock(form.endsAt, row?.endsAt), contact: one("contact"),
  };
}

/** The server takes any line of text as a contact, but a wrong one would be shown to everybody. An empty one it refuses itself. */
export function contactWrong(part: ContentPart, { slot, contact }: ContentForm): boolean {
  if (part !== "contacts" || !contact.trim()) return false;
  return "errors" in (slot === "help-email" ? email : matching(/^\+?[0-9][0-9 ()-]{2,30}$/))(contact);
}

/** The server's name of a field: "title.ar" for titleAr. */
export const serverName = (key: FormKey) => key.replace(/(Ar|En)$/, end => "." + end.toLowerCase());
/** What is wrong with a field, from the server's answer. A wrong one in a list is told by its place. */
export function fieldTrouble(fields: Record<string, string>, key: FormKey, lang: Locale): string | null {
  const name = serverName(key), found = Object.entries(fields).find(([one]) => one === name || one.startsWith(name + "."));
  if (!found) return null;
  const [at, code] = found, t = (ar: string, en: string) => inWords([ar, en], lang), place = Number(at.slice(name.length + 1));
  if (code === "too_long") return t("هذا النص أطول من المسموح.", "This text is too long.");
  if (code === "too_many") return t("العدد أكبر من المسموح.", "There are too many.");
  if (code === "duplicate") return t("كُتب أحدها مرتين.", "One of them is there twice.");
  if (code === "half") return t("اكتب اليوم والوقت كاملين، أو اترك الخانة فارغة.", "Write the whole day and time, or leave the field empty.");
  if (code === "required") return /^(eyebrow|text|button)\./.test(name) ? t("اكتبه باللغتين، أو اترك الخانتين فارغتين.", "Write it in both languages, or leave both empty.")
    : key === "targetId" ? t("اكتب إلى أين يقود، أو اختر «لا يقود إلى شيء».", "Write where it leads, or choose “Leads nowhere”.") : t("هذه الخانة مطلوبة.", "This field is needed.");
  if (key === "endsAt") return t("يجب أن تكون النهاية بعد البداية.", "The end has to come after the start.");
  if (key === "position") return t("اكتب رقمًا من 0 إلى 1000.", "Write a number from 0 to 1000.");
  if (key === "contact") return t("اكتب عنوان بريد كاملًا، أو رقم هاتف بالأرقام.", "Write a full email address, or a phone number in digits.");
  if (key === "products") return Number.isInteger(place) && at !== name ? t(`الاسم رقم ${place + 1} ليس اسمًا في عنوان منتج.`, `Number ${place + 1} is not a name from a product's address.`) : t("تأكد من أسماء المنتجات.", "Check the names of the products.");
  if (key === "pictureFileId") return t("لا يمكن استخدام هذه الصورة. ارفعها من جديد.", "This picture cannot be used. Upload it again.");
  if (key === "topicId") return t("لم يعد هذا الموضوع موجودًا. اختر موضوعًا آخر.", "This topic is no longer there. Choose another one.");
  return t("لا يمكن حفظ هذه القيمة. تأكد من كتابتها.", "This cannot be saved as it is. Check how it is written.");
}

// ---------------------------------------------------------------- Calls

const address = (part: ContentPart, id?: string) => "/api/staff/content/" + kindOf[part][1] + (id === undefined ? "" : "/" + encodeURIComponent(id));
/** `key` belongs to one new form: sent twice, it still makes one row. */
export const addContent = (account: string, part: ContentPart, key: string, form: ContentForm, send?: Send) =>
  ask<ContentRow>(address(part), account, { key, [kindOf[part][0]]: toSend(part, form, null) }, send);
export const editContent = (account: string, part: ContentPart, row: ContentRow, form: ContentForm, send?: Send) =>
  ask<ContentRow>(address(part, row.id), account, { action: "edit", revision: row.revision, [kindOf[part][0]]: toSend(part, form, row) }, send);
export type ContentStep = "publish" | "unpublish" | "delete";
export const stepContent = (account: string, part: ContentPart, { id, revision }: ContentRow, action: ContentStep, send?: Send) =>
  ask<ContentRow | null>(address(part, id), account, { action, revision }, send);

// ---------------------------------------------------------------- The picture

const pictures = "/api/files/mine/content-picture";
export type PictureBox = { open: boolean; limits: { mediaTypes: string[]; maxBytes: number } };
export const readPictureBox = (account: string, send?: Send) => ask<PictureBox>(pictures, account, undefined, send);
export const pictureAddress = (id: string) => "/api/files/" + encodeURIComponent(id);
/** The same key again never saves a second file. */
export const uploadPicture = (account: string, file: File, key: string, send: Send = fetch): Promise<Answer<{ id: string }>> =>
  answerOf(send(pictures, { method: "POST", credentials: "same-origin", headers: { "Content-Type": file.type || "application/octet-stream", "X-File-Name": encodeURIComponent(file.name), "X-Upload-Key": key, ...forAccount(account) }, body: file }), true);
/** Before anything is sent. */
export function pictureMisfit(file: Pick<File, "type" | "size">, { mediaTypes, maxBytes }: PictureBox["limits"], lang: Locale): string | null {
  if (!mediaTypes.includes(file.type)) return inWords(["اختر صورة من نوع JPEG أو PNG أو GIF.", "Choose a JPEG, PNG or GIF picture."], lang);
  // 3.1 MB is not a whole number of bytes, so the limit lies just under it.
  const most = Math.floor((maxBytes + 1) / 104_857.6) / 10;
  return file.size > maxBytes ? inWords([`هذه الصورة أكبر من ${most} ميغابايت.`, `This picture is larger than ${most} MB.`], lang) : null;
}
