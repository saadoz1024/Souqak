// The steps of registering a business after its account exists: activity, store and address (V005 to V007). No server parts.
// The account itself (V003, V004) is lib/register.ts, the documents (V008) are lib/vendor-documents.ts.
import type { Application } from "./server/applications.ts";
import { forAccount } from "./for-account.ts";
import { call, type Answer, type Document, type Failure, type Send } from "./vendor-documents.ts";

export type Kind = Application["kind"];
/** What a person can register as, in the order of the approved page. */
export const openKinds: readonly Kind[] = ["investor", "vendor", "supplier", "factory"];

export const activities = ["electronics", "fashion", "home", "sports", "beauty", "grocery", "supplies", "toys"] as const;
export type Activity = typeof activities[number];
export const buildings = ["house", "flat", "office"] as const;

export type Store = { name: string; link: string; description: string; logoId?: string; coverId?: string };
/** Souqak delivers in Saudi Arabia only, so the country is not a question. */
export type Address = { country: "sa"; postalCode: string; city: string; buildingType: typeof buildings[number]; buildingNumber?: string; fullAddress: string };

const pages = { person: "/vendor/register/account", activities: "/vendor/register/activity", store: "/vendor/register/store", address: "/vendor/register/address" } as const;
export type Step = Exclude<keyof typeof pages, "person">;
export const accountPage = (kind: Kind) => pages.person + "?kind=" + kind;
export const stepPage = (step: Step) => pages[step];
/** The first page (V002) for somebody who wants to register as something else. */
export const chooseAgainPage = "/vendor/register?again=1";
/** The page that says how an application stands. */
export const statusPage = (kind: Kind) => `/${kind}/start`;
/** Where the documents are sent, after the address, and where somebody applies again. Only a vendor has a page of its own for that. */
export const documentsPage = (kind: Kind) => kind === "vendor" ? "/vendor/documents" : statusPage(kind);
/** The steps, V005 to V007, by their number of seven. The documents are the seventh. */
export const stepNumber: Record<Step, number> = { activities: 4, store: 5, address: 6 };
export const stepsInAll = 7;

/** The page of the first step before `step` that has nothing yet. Null: this step may open. */
export function earlierPage(kind: Kind, steps: Record<string, unknown>, step: Step): string | null {
  if (steps.person === undefined) return accountPage(kind);
  const order: Step[] = ["activities", "store", "address"];
  const missing = order.slice(0, order.indexOf(step)).find(name => steps[name] === undefined);
  return missing ? pages[missing] : null;
}

export type OpenApplication = Pick<Application, "id" | "kind" | "status" | "revision" | "steps" | "uploadsOpen">;
export type RegisterScreen =
  /** none: nobody chose yet what to register as. */
  | { kind: "closed" | "failed" | "denied" | "signed_out" | "none" }
  /** earlier: a step before this one has nothing yet. home: it was sent or decided, and that page says how it stands. */
  | { kind: "earlier" | "home"; page: string }
  | { kind: "open"; account: string; application: OpenApplication };

export const saveStep = (account: string, { id, revision }: Pick<OpenApplication, "id" | "revision">, step: Step, value: unknown, send: Send = fetch) =>
  call<OpenApplication>(send, account, "/api/applications/" + id, "POST", { action: "save", revision, step, value });

// ---------------------------------------------------------------- What is checked before it is sent

/** Digits of the Arabic keyboard count like the others. */
export const latinDigits = (text: string) => text.replace(/[٠-٩۰-۹]/g, digit => String(digit.charCodeAt(0) & 15));
/** What a person types or pastes becomes a link: the last part of a whole address, small letters, hyphens for spaces. */
export const linkOf = (text: string) => text.trim().replace(/[?#].*$/, "").replace(/\/+$/, "").replace(/^.*\//, "").toLowerCase().replace(/[\s_]+/g, "-");

type Errors = Record<string, string>;
const longest = { name: 200, description: 5000, city: 100, buildingNumber: 20, fullAddress: 500 } as const;
const written = (text: string, field: keyof typeof longest) => !text.trim() ? "required" : text.trim().length > longest[field] ? "too_long" : "";
const wrong = (errors: Errors): Errors => Object.fromEntries(Object.entries(errors).filter(([, code]) => code));

/** The rules of lib/server/applications.ts, which checks again. Only the server knows whether a link is taken. */
export const storeErrors = ({ name, link, description }: Store): Errors => wrong({
  name: written(name, "name"),
  link: !link ? "required" : link.length < 3 || link.length > 40 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(link) ? "invalid" : "",
  description: written(description, "description"),
});
export const addressErrors = ({ postalCode, city, buildingType, buildingNumber = "", fullAddress }: Omit<Address, "buildingType"> & { buildingType: string }): Errors => wrong({
  postalCode: !postalCode ? "required" : /^\d{5}$/.test(postalCode) ? "" : "invalid",
  city: written(city, "city"),
  buildingType: (buildings as readonly string[]).includes(buildingType) ? "" : "required",
  buildingNumber: buildingNumber && written(buildingNumber, "buildingNumber"),
  fullAddress: written(fullAddress, "fullAddress"),
});

// ---------------------------------------------------------------- The logo and the cover

const pictures = "/api/files/mine/application-picture";
/** The pictures that belong to the application, or were uploaded for it and not saved yet. */
export async function readPictures(account: string, application: string, send: Send = fetch): Promise<Answer<Document[]>> {
  const [kept, loose] = await Promise.all([pictures + "/" + application, pictures].map(address => call<{ files: Document[] }>(send, account, address, "GET")));
  if (!kept.ok) return kept;
  if (!loose.ok) return loose;
  return { ok: true, value: [...kept.value.files, ...loose.value.files] };
}
export type Tried = { key: string; file: File };
/** The key for a file that somebody chose. The same file tried again keeps its key: after a lost answer the server may have it already. */
export const triedAgain = (file: File, last: Tried | null): Tried =>
  last && (["name", "size", "type", "lastModified"] as const).every(part => last.file[part] === file[part]) ? last : { key: crypto.randomUUID(), file };
/** The same key again never saves a second file. */
export async function uploadPicture(account: string, file: File, key: string, send: Send = fetch): Promise<Answer<Document>> {
  try {
    const response = await send(pictures, { method: "POST", credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(120_000), body: file,
      headers: { "Content-Type": file.type || "application/octet-stream", "X-File-Name": encodeURIComponent(file.name), "X-Upload-Key": key, ...forAccount(account) } });
    const read = await response.json().catch(() => null) as { result?: Document; error?: string; fields?: Record<string, string> } | null;
    if (response.ok && read?.result?.id) return { ok: true, value: read.result };
    return { ok: false, code: read?.error ?? (response.status >= 500 ? "unconfirmed" : "failed"), fields: read?.fields ?? {} };
  } catch {
    return { ok: false, code: "unconfirmed", fields: {} };
  }
}

// ---------------------------------------------------------------- Words

type Say = (ar: string, en: string) => string;
/** What a field says under itself. */
export function fieldWords(field: string, code: string | undefined, t: Say): string | undefined {
  if (!code) return undefined;
  if (code === "too_long") return t("النص أطول من اللازم.", "This text is too long.");
  if (field === "link") return code === "taken" ? t("هذا الرابط مستخدم. اختر رابطًا آخر.", "This link is taken. Choose another one.")
    : code === "required" ? t("اكتب رابط متجرك.", "Enter your store link.")
      : t("من 3 إلى 40 حرفًا إنجليزيًا أو رقمًا، ويمكن الفصل بينها بشرطة.", "Use 3 to 40 English letters or digits. Hyphens may stand between them.");
  if (field === "postalCode") return t("الرمز البريدي خمسة أرقام.", "The postal code has five digits.");
  if (field === "logoId" || field === "coverId") return code === "too_large" ? t("لا تكفي المساحة لهذه الصورة.", "There is no room for this picture.")
    : t("هذه الصورة لم تعد صالحة. اختر صورة أخرى.", "This picture is no longer valid. Choose another one.");
  if (code !== "required") return t("راجع هذه القيمة.", "Check this value.");
  return ({
    activities: t("اختر نشاطًا واحدًا على الأقل.", "Choose at least one activity."), name: t("اكتب اسم متجرك.", "Enter your store name."),
    description: t("اكتب وصفًا لمتجرك.", "Enter a description of your store."), city: t("اختر المدينة أو اكتبها.", "Choose or type your city."),
    buildingType: t("اختر نوع المبنى.", "Choose the building type."), fullAddress: t("اكتب عنوانك الكامل.", "Enter your full address."),
  } as Record<string, string>)[field] ?? t("هذا الحقل مطلوب.", "This field is required.");
}
/** What went wrong with the whole step. The same press again is safe: a step that is saved already stays as it is. */
export function saveWords({ code }: Failure, t: Say): string {
  switch (code) {
    case "invalid": return t("راجع الحقول المحددة، ثم حاول مرة أخرى.", "Check the marked fields, then try again.");
    case "stale": return t("تغيّر طلبك في نافذة أخرى. حدّث الصفحة لترى آخر ما حُفظ.", "Your application was changed in another window. Reload the page to see what was saved last.");
    case "closed": case "missing": return t("أُرسل طلبك أو تغيّرت حالته. ترى حالته في الصفحة الرئيسية للوحة متجرك.", "Your application was sent or decided. Home in your dashboard shows how it stands.");
    case "signed_out": return t("انتهت جلستك. سجّل الدخول ثم أكمل من هذه الخطوة.", "Your session has ended. Sign in, then go on from this step.");
    case "other_account": return t("سُجّل الدخول الآن بحساب آخر في هذا المتصفح. حدّث الصفحة.", "Another account is signed in on this browser now. Reload the page.");
    case "denied": return t("لا يسمح حسابك بهذه الخطوة.", "Your account does not allow this step.");
    case "unconfirmed": return t("انقطع الاتصال. حاول مرة أخرى، ولن يُحفظ شيء مرتين.", "The connection broke. Try again. Nothing is saved twice.");
    default: return t("تعذّر الحفظ الآن. حاول مرة أخرى.", "This could not be saved just now. Try again.");
  }
}
/** What is wrong with a picture. */
export function pictureWords({ code, fields }: Failure, t: Say): string {
  switch (fields.file ?? code) {
    case "too_large": return t("الصورة أكبر من 3.1 ميجابايت. اختر صورة أصغر.", "The picture is larger than 3.1 MB. Choose a smaller one.");
    case "wrong_type": return t("اختر صورة JPG أو PNG أو GIF.", "Choose a JPG, PNG or GIF picture.");
    case "required": case "broken": case "too_many_pixels": return t("لا يمكن قراءة هذه الصورة. اختر صورة أخرى.", "This picture cannot be read. Choose another one.");
    case "full": case "too_many": return t("رفعت صورًا كثيرة لم تُحفظ. احفظ هذه الخطوة أولًا.", "You uploaded several pictures that were not saved. Save this step first.");
    case "closed": return t("رفع الصور غير متاح بعد.", "Uploading pictures is not available yet.");
    case "signed_out": case "other_account": return saveWords({ ok: false, code: code, fields }, t);
    default: return t("لم يكتمل الرفع. حاول مرة أخرى.", "The upload did not finish. Try again.");
  }
}
