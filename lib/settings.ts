// The settings of a store and of the person who works in it: what the pages read and send. No words of a screen here.
import type { Locale } from "./catalog.ts";
import { call, type Answer, type Limits, type Send } from "./vendor-documents.ts";

export type Both = { ar?: string; en?: string };
/** `null` as a revision: nothing is stored yet. The server calls that "0". */
type Row = { revision: string };

// ---------------------------------------------------------------- A change is sent once and never guessed

/** After a lost answer nobody knows whether the change was saved. So it is read again:
 * it is done only when what is stored is what was wanted. `unsaved`: it did not arrive, the same button sends it again. */
export async function settle<T extends Row | null>(sent: Answer<T>, read: () => Promise<Answer<T>>, before: string, wanted: (now: T) => boolean): Promise<Answer<T>> {
  if (sent.ok || sent.code !== "unconfirmed") return sent;
  const now = await read();
  if (!now.ok) return sent;
  if (wanted(now.value)) return now;
  return { ok: false, code: (now.value?.revision ?? "0") === before ? "unsaved" : "stale", fields: {} };
}

const same = (a: unknown, b: unknown) => (a ?? null) === (b ?? null);

// ---------------------------------------------------------------- How one person sees the dashboard

export const fonts = ["alexandria", "readex-pro", "inter", "inter-tight"] as const;
export const sizes = ["small", "medium", "large"] as const;
export type Look = { colour: string; font: typeof fonts[number]; size: typeof sizes[number] };
/** The look the dashboard has while nobody chose one. */
export const firstLook: Look = { colour: "#7444a4", font: "readex-pro", size: "medium" };

const parts = (colour: string) => [1, 3, 5].map(at => parseInt(colour.slice(at, at + 2), 16));
/** How far a colour stands out from white, as WCAG counts it. */
export function onWhite(colour: string): number {
  const [r = 0, g = 0, b = 0] = parts(colour).map(part => part / 255).map(part => part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4);
  return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05);
}
/** The same colour, darker until white text on it and the colour as text on white can be read (4.5 to 1). */
export function readable(colour: string): string {
  let now = colour.toLowerCase();
  while (onWhite(now) < 4.5) now = "#" + parts(now).map(part => Math.floor(part * 0.96).toString(16).padStart(2, "0")).join("");
  return now;
}
const families: Record<Look["font"], string> = { "readex-pro": '"Souqak Readex"', alexandria: '"Look Alexandria"', inter: '"Look Inter"', "inter-tight": '"Look Inter Tight"' };
const scales: Record<Look["size"], number> = { small: 0.9, medium: 1, large: 1.15 };
/** The look as styles of the part of the page that has it. `--purple` is the main colour of every dashboard page. */
export const lookStyle = ({ colour, font, size }: Look) => ({ "--purple": readable(colour), fontFamily: families[font] + ", Tahoma, Arial, sans-serif", zoom: scales[size] });
/** What a person types as a colour: with or without "#". Null: not a colour. */
export const colourOf = (text: string) => /^#?[0-9a-f]{6}$/i.test(text.trim()) ? "#" + text.trim().replace("#", "").toLowerCase() : null;

const place = (store: string, area = "") => "/api/vendor/store/" + encodeURIComponent(store) + (area && "/" + area);
export const sameLook = (a: Look | null, b: Look) => !!a && a.colour.toLowerCase() === b.colour.toLowerCase() && a.font === b.font && a.size === b.size;

/** The look has no revision: the last choice counts, and it is only this person's own. */
export async function saveLook(account: string, store: string, look: Look, send: Send = fetch): Promise<Answer<Look | null>> {
  const sent = await call<Look | null>(send, account, place(store, "look"), "POST", { look });
  if (sent.ok || sent.code !== "unconfirmed") return sent;
  const now = await call<Look | null>(send, account, place(store, "look"), "GET");
  if (!now.ok) return sent;
  return sameLook(now.value, look) ? now : { ok: false, code: "unsaved", fields: {} };
}

// ---------------------------------------------------------------- What the store offers investors

export type Investment = { revision: string; sharePercent: number; goal: string; targetMinor: number | null; takesOffers: boolean };
/** What stands in the boxes: always text, so that a half-written number stays as it was typed. */
export type InvestmentForm = { share: string; goal: string; target: string; takesOffers: boolean };
export type Codes<Form> = Partial<Record<keyof Form, string>>;

export const investmentFormOf = (stored: Investment | null): InvestmentForm => ({
  share: stored ? String(stored.sharePercent) : "",
  goal: stored?.goal ?? "",
  target: stored?.targetMinor == null ? "" : riyals(stored.targetMinor),
  takesOffers: stored?.takesOffers ?? false,
});

/** 123450 halalas are "1234.50", and "1234" when there are no halalas. */
export const riyals = (minor: number) => {
  const [whole, rest] = [Math.trunc(minor / 100), minor % 100];
  return rest ? whole + "." + String(rest).padStart(2, "0") : String(whole);
};

/** Arabic digits and separators count too. Null: this is not an amount. */
export function minorOf(text: string): number | null {
  const plain = digits(text).replace(/[\s,\u066C]/g, "").replace(/\u066B/g, ".");
  if (!/^\d{1,11}(\.\d{1,2})?$/.test(plain)) return null;
  const [whole = "", rest = ""] = plain.split(".");
  return Number(whole) * 100 + Number(rest.padEnd(2, "0"));
}
export const digits = (text: string) => text.replace(/[\u0660-\u0669]/g, one => String(one.charCodeAt(0) - 0x0660)).replace(/[\u06F0-\u06F9]/g, one => String(one.charCodeAt(0) - 0x06F0));

type InvestmentBody = { sharePercent: number; goal: string; targetMinor: number | null; takesOffers: boolean };
/** The rules of the server, said before anything is sent. */
export function readInvestment(form: InvestmentForm): { errors: Codes<InvestmentForm>; body?: undefined } | { errors?: undefined; body: InvestmentBody } {
  const share = digits(form.share).trim().replace(/%$|\u066A$/, "").trim(), target = form.target.trim() ? minorOf(form.target) : undefined;
  const errors: Codes<InvestmentForm> = {
    ...(!share ? { share: "required" } : (!/^\d{1,2}$/.test(share) || Number(share) < 1 || Number(share) > 49) && { share: "invalid" }),
    ...(!form.goal.trim() ? { goal: "required" } : form.goal.trim().length > 500 && { goal: "long" }),
    ...((target === null || target === 0) && { target: "invalid" }),
  };
  if (Object.keys(errors).length) return { errors };
  return { body: { sharePercent: Number(share), goal: form.goal.trim(), targetMinor: target ?? null, takesOffers: form.takesOffers } };
}

type InvestmentAnswer = { investment: Investment | null };
export async function saveInvestment(account: string, store: string, before: Investment | null, body: InvestmentBody, send: Send = fetch): Promise<Answer<Investment | null>> {
  const revision = before?.revision ?? "0";
  const read = async (): Promise<Answer<Investment | null>> => {
    const now = await call<InvestmentAnswer>(send, account, place(store, "investment"), "GET");
    return now.ok ? { ok: true, value: now.value.investment } : now;
  };
  return settle(await call<Investment | null>(send, account, place(store, "investment"), "POST", { revision, investment: body }), read, revision,
    now => !!now && now.revision !== revision && now.sharePercent === body.sharePercent && now.goal === body.goal && same(now.targetMinor, body.targetMinor) && now.takesOffers === body.takesOffers);
}

/** The words of a text in two languages for this page: its own language, otherwise the other one. */
export const shownIn = (text: Both | null | undefined, page: Locale) => (page === "ar" ? text?.ar || text?.en : text?.en || text?.ar) || "";

// ---------------------------------------------------------------- What investors may see

export const groups = ["sales", "growth", "orders", "products"] as const;
export type Shown = Record<typeof groups[number], boolean>;
export type Consent = Shown & { revision: string; agreedAt: string | null };
/** The server shows an open store to investors as soon as it agreed to one of the four. */
export const listed = (shown: Shown) => groups.some(name => shown[name]);

export async function saveConsent(account: string, store: string, before: Consent, wanted: Shown, send: Send = fetch): Promise<Answer<Consent>> {
  const address = "/api/vendor/investment/" + encodeURIComponent(store) + "/consent";
  const { sales, growth, orders, products } = wanted;
  return settle(await call<Consent>(send, account, address, "POST", { sales, growth, orders, products, revision: before.revision }),
    () => call<Consent>(send, account, address, "GET"), before.revision, now => groups.every(name => now[name] === wanted[name]));
}

// ---------------------------------------------------------------- The store's name, link, description and address

/** The two pictures of a store, by their names in the page. */
export const pictures = ["logoFileId", "coverFileId"] as const;
export type PictureName = typeof pictures[number];
export type Profile = { handle?: string | null; name?: Both | null; description?: Both | null } & { [Name in PictureName]?: string | null };
type Layout = Record<string, unknown> & { profile?: Profile };
/** `page` is what the vendor works on, `live` is what customers see. The website's own parts lie in the same page. */
export type StorePage = { revision: string; page: Layout | null; live: { revision: string; page: Layout } | null };
const kept = ["nameAr", "nameEn", "country", "city", "address", "postalCode", "buildingType", "buildingNumber", "phone", "pictureFileId", "latitude", "longitude", "hours"] as const;
export type Location = { id: string; revision: string; main: boolean } & Record<typeof kept[number], unknown> & { country: string; city: string; address: string; postalCode: string | null };
/** `place` null: no address yet. */
export type StoreStored = { page: StorePage; place: Location | null };
export type StoreForm = { name: string; handle: string; description: string; country: string; city: string; postalCode: string; address: string } & Record<PictureName, /** Empty: no picture. */ string>;

export const mainPlace = (rows: Location[]) => rows.find(({ main }) => main) ?? rows[0] ?? null;
export const storeFormOf = ({ page, place }: StoreStored, lang: Locale): StoreForm => ({
  name: shownIn(page.page?.profile?.name, lang), handle: page.page?.profile?.handle ?? "", description: shownIn(page.page?.profile?.description, lang),
  logoFileId: page.page?.profile?.logoFileId ?? "", coverFileId: page.page?.profile?.coverFileId ?? "",
  country: place?.country ?? "SA", city: place?.city ?? "", postalCode: place?.postalCode ?? "", address: place?.address ?? "",
});

/** The language of a name by its letters. Digits alone belong to the page's language. */
export const languageOf = (text: string, page: Locale): Locale => /[\u0600-\u06FF]/.test(text) ? "ar" : /[A-Za-z]/.test(text) ? "en" : page;
/** One text in one language takes the place of the text that was shown. The other language stays, if somebody wrote it. */
export function rewrite(stored: Both | null | undefined, text: string, page: Locale): Both {
  const now: Both = { ...(stored?.ar && { ar: stored.ar }), ...(stored?.en && { en: stored.en }) };
  if (text === shownIn(stored, page)) return now;
  delete now[page === "ar" ? (now.ar ? "ar" : "en") : now.en ? "en" : "ar"];
  return text ? { ...now, [languageOf(text, page)]: text } : now;
}
/** The text of the language that this page does not show, if there is one. */
export const hiddenText = (stored: Both | null | undefined, page: Locale) => stored?.ar && stored.en ? stored[page === "ar" ? "en" : "ar"]! : "";

const emptyPlace = (form: StoreForm) => !form.city.trim() && !form.address.trim() && !form.postalCode.trim();
/** The rules of the server. An address is given whole or not at all. */
export function checkStore(form: StoreForm, stored: StoreStored): Codes<StoreForm> {
  const long = (text: string, limit: number) => [...text.trim()].length > limit;
  const address = stored.place || !emptyPlace(form);
  return {
    ...(!form.name.trim() ? { name: "required" } : long(form.name, 80) && { name: "long" }),
    ...(!form.handle.trim() ? { handle: "required" } : !/^(?=.{3,40}$)[a-z0-9]+(?:-[a-z0-9]+)*$/.test(form.handle.trim()) && { handle: "invalid" }),
    ...(long(form.description, 1000) && { description: "long" }),
    ...(address && (!form.city.trim() ? { city: "required" } : long(form.city, 100) && { city: "long" })),
    ...(address && (!form.address.trim() ? { address: "required" } : long(form.address, 500) && { address: "long" })),
    ...(long(form.postalCode, 20) && { postalCode: "long" }),
  };
}

export type StoreAt = { account: string; store: string; page: Locale; /** One per opened form: a new address is made once. */ key: string; may: { page: boolean; place: boolean } };
export type StoreSaved = { stored: StoreStored; refusal: string; fields: Codes<StoreForm> };
const boxOf: Record<string, keyof StoreForm> = { name: "name", handle: "handle", description: "description", country: "country", city: "city", postalCode: "postalCode", address: "address", nameAr: "name", nameEn: "name", logoFileId: "logoFileId", coverFileId: "coverFileId" };
/** The boxes that the server found wrong. */
export const fieldsOf = (fields: Record<string, string>) => Object.fromEntries(Object.entries(fields).flatMap(([name, code]) => {
  const box = boxOf[name.split(".").find(part => part in boxOf) ?? ""];
  return box ? [[box, code]] : [];
})) as Codes<StoreForm>;

const readStorePage = async (send: Send, { account, store }: StoreAt): Promise<Answer<StorePage>> => call<StorePage>(send, account, place(store), "GET");

/** First the page, then the address, because the server keeps them apart. What was saved stays saved: `stored` always goes on the screen. */
export async function saveStore(at: StoreAt, form: StoreForm, stored: StoreStored, send: Send = fetch): Promise<StoreSaved> {
  let now = stored;
  const refused = (answer: { code: string; fields: Record<string, string> }): StoreSaved => ({ stored: now, refusal: answer.code, fields: fieldsOf(answer.fields) });
  const profile = now.page.page?.profile ?? {}, name = rewrite(profile.name, form.name.trim(), at.page), description = rewrite(profile.description, form.description.trim(), at.page), handle = form.handle.trim();
  const text = (value: Both | null | undefined) => JSON.stringify([value?.ar || "", value?.en || ""]);
  const pictured = (other: Profile, one: PictureName) => (other[one] ?? "") === form[one];
  const fits = (other: Profile) => text(other.name) === text(name) && text(other.description) === text(description) && other.handle === handle && pictures.every(one => pictured(other, one));
  if (at.may.page && !fits(profile)) {
    const { revision } = now.page;
    // Only a changed picture: the server refuses the whole save when it is given one that is gone, also when it was there before.
    const changed = Object.fromEntries(pictures.filter(one => !pictured(profile, one)).map(one => [one, form[one] || null]));
    const sent = await call<{ revision: string; page: Layout }>(send, at.account, place(at.store), "POST",
      { action: "save", revision, page: { profile: { name, handle, description: description.ar || description.en ? description : null, ...changed } } });
    const answer = await settle<{ revision: string; page: Layout | null }>(sent, () => readStorePage(send, at), revision, ({ page }) => !!page?.profile && fits(page.profile));
    if (!answer.ok) return refused(answer);
    now = { ...now, page: { ...now.page, revision: answer.value.revision, page: answer.value.page } };
  }
  const old = now.place, wanted = { country: form.country, city: form.city.trim(), address: form.address.trim(), postalCode: form.postalCode.trim() || null };
  const there = (row: Location | null) => !!row && row.country === wanted.country && row.city === wanted.city && row.address === wanted.address && same(row.postalCode, wanted.postalCode);
  if (at.may.place && (old || !emptyPlace(form)) && !there(old)) {
    const location = old ? { ...Object.fromEntries(kept.map(key => [key, old[key]])), ...wanted } : { nameAr: name.ar ?? "", nameEn: name.en ?? "", ...wanted };
    const sent = old ? await call<Location>(send, at.account, place(at.store, "locations/" + old.id), "POST", { action: "edit", revision: old.revision, location })
      : await call<Location>(send, at.account, place(at.store, "locations"), "POST", { key: at.key, location });
    const read = async (): Promise<Answer<Location | null>> => {
      const rows = await call<{ rows: Location[] }>(send, at.account, place(at.store, "locations"), "GET");
      return rows.ok ? { ok: true, value: rows.value.rows.find(({ id }) => id === (old?.id ?? "l-" + at.key)) ?? null } : rows;
    };
    const answer = await settle<Location | null>(sent, read, old?.revision ?? "0", there);
    if (!answer.ok) return refused(answer);
    now = { ...now, place: answer.value };
  }
  return { stored: now, refusal: "", fields: {} };
}

const flat = (value: unknown): string => JSON.stringify(value, (_, inner) => inner && typeof inner === "object" && !Array.isArray(inner)
  ? Object.fromEntries(Object.entries(inner).filter(([, one]) => one !== null && one !== "").sort(([a], [b]) => a < b ? -1 : 1)) : inner);
/** What customers do not see yet: nothing, only these details, or parts of the website too. */
export function waiting({ page, live }: StorePage): "" | "details" | "website" {
  const { profile: mine, ...site } = page ?? {}, { profile: theirs, ...liveSite } = live?.page ?? {};
  return flat(site) !== flat(liveSite) ? "website" : flat(mine ?? {}) !== flat(theirs ?? {}) ? "details" : "";
}
export async function publishStore({ account, store }: Pick<StoreAt, "account" | "store">, stored: StorePage, send: Send = fetch): Promise<Answer<StorePage>> {
  const sent = await call<{ live: string }>(send, account, place(store), "POST", { action: "publish", revision: stored.revision });
  if (sent.ok) return { ok: true, value: { ...stored, live: { revision: sent.value.live, page: stored.page ?? {} } } };
  if (sent.code !== "unconfirmed") return sent;
  const now = await call<StorePage>(send, account, place(store), "GET");
  return !now.ok ? sent : waiting(now.value) ? { ok: false, code: "unsaved", fields: {} } : now;
}

// ---------------------------------------------------------------- The logo and the cover

export type Picture = { id: string; scan: "waiting" | "clean" | "refused" };
/** `open` is false while nobody can upload. */
export type PictureRules = { open: boolean; limits: Pick<Limits, "mediaTypes" | "maxBytes"> };
/** The rule of the server (store-picture in db/migrations/2026-12-24-12-shared-files.sql) until its own answer is there. */
export const pictureRules: PictureRules = { open: true, limits: { mediaTypes: ["image/jpeg", "image/png", "image/gif"], maxBytes: 3_250_585 } };
const pictureBox = (store: string) => `/api/files/of/${encodeURIComponent(store)}/store-picture`;
export const pictureAt = (store: string, id: string) => `/api/files/${encodeURIComponent(id)}?as=${encodeURIComponent(store)}`;
export const readPictureRules = (account: string, store: string, send: Send = fetch) => call<PictureRules>(send, account, pictureBox(store), "GET");

/** What is wrong with a file before it is sent. The server looks at the content itself. */
export const pictureFault = ({ type, size }: Pick<File, "type" | "size">, { mediaTypes, maxBytes }: PictureRules["limits"]): "" | "broken" | "wrong_type" | "too_large" =>
  !size ? "broken" : !mediaTypes.includes(type) ? "wrong_type" : size > maxBytes ? "too_large" : "";

/** Sends like fetch, and tells how far the file is. */
const sendFile = (file: File, key: string, progress: (percent: number) => void): Send => (address, { headers }) => new Promise((done, broke) => {
  const request = new XMLHttpRequest();
  request.open("POST", address);
  request.timeout = 5 * 60_000;
  for (const [name, value] of Object.entries({ ...headers as Record<string, string>, "Content-Type": file.type, "X-File-Name": encodeURIComponent(file.name), "X-Upload-Key": key }))
    request.setRequestHeader(name, value);
  request.upload.onprogress = ({ loaded, total }) => progress(total ? Math.floor(loaded / total * 100) : 0);
  request.onload = () => done(new Response(request.responseText, { status: request.status }));
  request.onerror = request.ontimeout = request.onabort = () => broke(new TypeError("network"));
  request.send(file);
});
/** One picture. It belongs to the store only once the page that names it is saved. The same key again never keeps a second one. */
export const uploadPicture = (account: string, store: string, file: File, key: string, progress: (percent: number) => void) =>
  call<Picture>(sendFile(file, key, progress), account, pictureBox(store), "POST");

/** Why the browser cannot show a stored picture. "failed": nobody knows. */
export async function whyHidden(account: string, store: string, id: string, send: Send = fetch): Promise<"waiting" | "refused" | "missing" | "failed"> {
  const answer = await call<never>(send, account, pictureAt(store, id), "GET"), code = answer.ok ? "" : answer.code;
  return code === "waiting" || code === "refused" || code === "missing" ? code : "failed";
}

// ---------------------------------------------------------------- Which notices reach a person, and when

export const channels = ["email", "sms", "push"] as const;
export type Channel = "on" | typeof channels[number];
export type NoticeKind = { kind: string; area: string; topic: string; titleAr: string; titleEn: string; important: boolean; /** What nobody can switch off. */ fixed: Channel[] } & Record<Channel, boolean>;
/** They belong to the person, so they are the same in every store. */
export type Notices = { revision: string; quiet: boolean; quietFrom: string; quietTo: string; kinds: NoticeKind[] };
export type NoticesForm = Pick<Notices, "quiet" | "quietFrom" | "quietTo"> & { choices: Record<string, Record<Channel, boolean>> };

/** The rows of the approved V035, in its order. The server has more kinds, such as low stock: they are not drawn and stay as they are. */
export const drawnNotices = {
  customers: ["vendor.return.new", "vendor.review.new", "vendor.message.new"],
  payments: ["vendor.payment.received", "vendor.payment.failed", "vendor.payout.sent"],
  orders: ["vendor.order.new", "vendor.order.confirmed", "vendor.order.shipped", "vendor.order.delivered"],
} as const;
export const drawnChannels = ["vendor.order.new", "vendor.order.confirmed", "vendor.order.shipped", "vendor.payment.received", "vendor.message.new"] as const;

export const noticesFormOf = ({ quiet, quietFrom, quietTo, kinds }: Notices): NoticesForm => ({
  quiet, quietFrom, quietTo, choices: Object.fromEntries(kinds.map(({ kind, on, email, sms, push }) => [kind, { on, email, sms, push }])),
});

type NoticeChanges = Partial<Pick<Notices, "quiet" | "quietFrom" | "quietTo">> & { choices?: Record<string, Partial<Record<Channel, boolean>>> };
/** Only what the person changed. What is locked is never sent, because the server refuses the whole change for it. */
export function noticeChanges(stored: Notices, form: NoticesForm): NoticeChanges {
  const choices = Object.fromEntries(stored.kinds.flatMap(row => {
    const now = form.choices[row.kind], changed = now ? (["on", ...channels] as const).filter(name => !row.fixed.includes(name) && now[name] !== row[name]) : [];
    return changed.length ? [[row.kind, Object.fromEntries(changed.map(name => [name, now![name]]))]] : [];
  }));
  return {
    ...(form.quiet !== stored.quiet && { quiet: form.quiet }), ...(form.quietFrom !== stored.quietFrom && { quietFrom: form.quietFrom }),
    ...(form.quietTo !== stored.quietTo && { quietTo: form.quietTo }), ...(Object.keys(choices).length && { choices }),
  };
}
/** The box with the mistake: both times are needed, and they are different. */
export const quietError = ({ quietFrom, quietTo }: NoticesForm): "" | "from" | "to" | "same" => !quietFrom ? "from" : !quietTo ? "to" : quietFrom === quietTo ? "same" : "";

export async function saveNotices(account: string, stored: Notices, form: NoticesForm, send: Send = fetch): Promise<Answer<Notices>> {
  const address = "/api/notifications/settings";
  return settle(await call<Notices>(send, account, address, "POST", { revision: stored.revision, ...noticeChanges(stored, form) }),
    () => call<Notices>(send, account, address, "GET"), stored.revision, now => !Object.keys(noticeChanges(now, form)).length);
}

// ---------------------------------------------------------------- The security of a person's account

export type Session = { id: string; /** Such as chrome/windows. */ device: string | null; current: boolean; startedAt: string; usedAt: string };
export type Security = {
  passwordChangedAt: string | null; twoStep: { on: boolean; since: string | null; recoveryCodesLeft: number; available: boolean };
  sessions: Session[]; history: { id: string; event: string; detail: string | null; device: string | null; at: string }[];
};
export type SecurityStep = "password" | "sessions" | "two-step" | "two-step/confirm" | "two-step/off" | "two-step/recovery-codes";
/** `secret` and `recoveryCodes` are answered once. They are shown and kept nowhere. */
export type SecurityDone = { next: "done" | "sign-in"; secret?: string; link?: string; recoveryCodes?: string[] };

/** The server names the wrong box, and how long to wait, beside its code. Here both are among the fields: `{ code: "wrong" }`, `{ minutes: "5" }`. */
async function askSecurity<T>(send: Send, account: string, step: SecurityStep | "", body?: Record<string, string>): Promise<Answer<T>> {
  let more: { field?: string; retryAfterMs?: number } = {};
  const answer = await call<T>(async (address, init) => {
    const response = await send(address, init);
    more = await response.clone().json().catch(() => null) ?? {};
    return response;
  }, account, "/api/account/security" + (step && "/" + step), body ? "POST" : "GET", body);
  return answer.ok ? answer : { ...answer, fields: { ...answer.fields, ...(more.field && { [more.field]: answer.code }), ...(more.retryAfterMs && { minutes: String(Math.ceil(more.retryAfterMs / 60_000)) }) } };
}
export const readSecurity = (account: string, send: Send = fetch) => askSecurity<Security>(send, account, "");

/** After a lost answer the page is read again, so that nobody hears "done" or "not done" by guessing. */
export async function changeSecurity(account: string, step: SecurityStep, body: Record<string, string>, before: Security, send: Send = fetch): Promise<Answer<SecurityDone>> {
  const sent = await askSecurity<SecurityDone>(send, account, step, body);
  if (sent.ok || sent.code !== "unconfirmed") return sent;
  const read = await readSecurity(account, send);
  // Both end the session that this page still holds. The new one was in the lost answer.
  if (!read.ok) return read.code === "signed_out" && (step === "password" || body.end === "all") ? { ok: true, value: { next: "sign-in" } } : sent;
  const { passwordChangedAt, twoStep, sessions } = read.value;
  // Nobody can see whether the recovery codes were renewed, so that stays open.
  if (step === "two-step/recovery-codes") return sent;
  const done = step === "password" ? passwordChangedAt !== before.passwordChangedAt : step === "two-step/confirm" ? twoStep.on : step === "two-step/off" ? !twoStep.on
    : step === "sessions" && (body.end === "others" ? sessions.every(({ current }) => current) : !sessions.some(({ id }) => id === body.end));
  return done ? { ok: true, value: { next: "done" } } : { ok: false, code: "unsaved", fields: {} };
}
