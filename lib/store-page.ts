// What the public pages of one store show and do: W033 the store, W034 its products, W035 its branches.
// The server answers with lib/server/store-settings.ts. A value that nobody gave is null here and is left out
// on the page: never a star, a number or a "verified" mark that nobody entered.
import type { Locale } from "./catalog.ts";
import { forAccount } from "./for-account.ts";
import { visibleLabels } from "./labels.ts";
import type { Query } from "./server/db.ts";

export type Words = { ar: string; en: string };
export type Period = { from: string; to: string };
/** Today's hours in Riyadh and whether the door is open now. Null: the store gave no hours. */
export type Opening = { today: Period[]; open: boolean } | null;

export type StoreCategory = {
  id: string;
  productCount: number;
  /** The picture of the store's newest product in it. Undefined until the migration of T3.7 is in. */
  image?: string | null;
};

export type Store = {
  handle: string;
  /** Needed to follow the store and to list its products. Undefined until the migration of T3.7 is in. */
  id?: string | null;
  name: Words;
  description: Words | null;
  logoFileId: string | null;
  coverFileId: string | null;
  /** `average` is null while nobody has rated. */
  rating: { average: number | null; ratings: number } | null;
  productCount: number;
  branchCount: number;
  categories: StoreCategory[];
  /** Whether the reader follows it. Null for a guest, undefined until the migration of T3.7 is in. */
  followed?: boolean | null;
};

export type Branch = {
  id: string;
  name: Words;
  country: string | null;
  city: string | null;
  address: string | null;
  postalCode: string | null;
  buildingNumber: string | null;
  phone: string | null;
  pictureFileId: string | null;
  latitude: number | string | null;
  longitude: number | string | null;
  opening: Opening;
};

/** The words in the language of the page, or in the only language that the store wrote. */
export const inWords = (text: { ar: string | null; en: string | null } | null | undefined, lang: Locale) =>
  (lang === "ar" ? text?.ar || text?.en : text?.en || text?.ar) ?? "";

/** The word that the category cards and the search use. A word that has no name yet is shown as it is. */
export function categoryName(id: string, lang: Locale): string {
  return inWords(visibleLabels([{ category: id, store: "" } as Parameters<typeof visibleLabels>[0][number]]).categories[0], lang) || id;
}

export const pictureAddress = (fileId: string | null | undefined) => fileId ? "/api/files/" + encodeURIComponent(fileId) : null;

/** The pictures of a product, the main one first: the database names only those that a shopper can open. None, also when it does
 * not answer: then the page keeps the one picture it has. */
export async function productPictures(guest: Query, slug: string): Promise<string[]> {
  const { rows } = await guest("SELECT souqak.product_pictures($1) AS pictures", [slug]).catch(() => ({ rows: [] as Record<string, unknown>[] }));
  return ((rows[0]?.pictures ?? []) as { id: string }[]).map(({ id }) => pictureAddress(id)!);
}

/** The same records without the pictures that a shopper cannot open. A store and its branches go out while a picture is still
 * in the virus scan: the answer names the file, but its address opens for nobody except the store. */
export async function withOpenPictures<Name extends string, Shown extends Record<Name, string | null>>(
  guest: Query, records: Shown[], names: readonly Name[]): Promise<Shown[]> {
  const ids = [...new Set(records.flatMap(record => names.map(name => record[name])).filter(id => id))];
  if (!ids.length) return records;
  // Without an answer the page shows no pictures. It is still worth showing.
  const { rows } = await guest("SELECT id FROM unnest($1::text[]) AS asked(id) WHERE (souqak.open_file(id) ->> 'public')::boolean", [ids])
    .catch(() => ({ rows: [] as Record<string, unknown>[] }));
  const open = new Set(rows.map(({ id }) => id));
  return records.map(record => ({ ...record, ...Object.fromEntries(names.map(name => [name, open.has(record[name]) ? record[name] : null])) }));
}

// ---------------------------------------------------------------- The address of the page

/** The products part of a store page, W034. `category` null: all its products. */
export type Wanted = { category: string | null; q: string; sort: string; page: number };

export const sorts = ["", "price-asc", "price-desc", "rating"] as const;

/** Null: the page shows the store itself. Its products show as soon as the address names a category, or "all". */
export function wantedProducts(params: URLSearchParams): Wanted | null {
  const category = params.get("category");
  if (!category) return null;
  const sort = params.get("sort") ?? "", page = params.get("page") ?? "";
  return {
    category: category === "all" ? null : category.slice(0, 200),
    q: (params.get("q") ?? "").trim().slice(0, 200),
    sort: (sorts as readonly string[]).includes(sort) ? sort : "",
    page: /^[1-9]\d{0,3}$/.test(page) ? Number(page) : 1,
  };
}

export function storeAddress(handle: string, wanted?: Partial<Wanted> | null): string {
  const base = "/stores/" + encodeURIComponent(handle);
  if (!wanted) return base;
  const query = new URLSearchParams({ category: wanted.category ?? "all" });
  if (wanted.q) query.set("q", wanted.q);
  if (wanted.sort) query.set("sort", wanted.sort);
  if (wanted.page && wanted.page > 1) query.set("page", String(wanted.page));
  return `${base}?${query}`;
}

export const branchesAddress = (handle: string) => storeAddress(handle) + "/branches";

/** The question to searchCatalog of lib/server/catalog-search.ts. */
export function productsQuestion(storeId: string, { category, q, sort, page }: Wanted): URLSearchParams {
  const query = new URLSearchParams({ store: storeId, page: String(page) });
  if (category) query.set("category", category);
  if (q) query.set("q", q);
  if (sort) query.set("sort", sort);
  return query;
}

// ---------------------------------------------------------------- Hours and place of a branch

function clock(time: string, lang: Locale): string {
  const hour = Number(time.slice(0, 2));
  const part = lang === "ar" ? hour < 12 ? "صباحًا" : "مساءً" : hour < 12 ? "AM" : "PM";
  return `${hour % 12 || 12}:${time.slice(3, 5)} ${part}`;
}

/** "Open 10:00 AM to 8:00 PM". Null when the store gave no hours at all. */
export function hoursWords(opening: Opening, lang: Locale): string | null {
  if (!opening) return null;
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  if (!opening.today.length) return t("مغلق اليوم", "Closed today");
  const periods = opening.today.map(({ from, to }) => from === to
    ? t("على مدار 24 ساعة", "24 hours")
    : t(`من ${clock(from, lang)} إلى ${clock(to, lang)}`, `${clock(from, lang)} to ${clock(to, lang)}`)
      // At or before the opening time means the next day.
      + (to < from ? t(" في اليوم التالي", " the next day") : ""));
  return t("مفتوح ", "Open ") + periods.join(t("، ثم ", ", then "));
}

/** The label beside the hours. Null when they say it all: the store gave none, or today it is closed. */
export function doorWords(opening: Opening, lang: Locale): string | null {
  if (!opening || !opening.open && !opening.today.length) return null;
  return opening.open ? lang === "ar" ? "مفتوح الآن" : "Open now" : lang === "ar" ? "مغلق الآن" : "Closed now";
}

/** One line of address, as the store wrote it. Another country than Saudi Arabia is named. */
export function placeWords(branch: Pick<Branch, "country" | "city" | "address" | "postalCode" | "buildingNumber">, lang: Locale): string {
  const country = branch.country && branch.country !== "SA"
    ? new Intl.DisplayNames([lang], { type: "region", fallback: "code" }).of(branch.country) : null;
  return [[branch.buildingNumber, branch.address].filter(Boolean).join(" "), branch.city, branch.postalCode, country]
    .filter(Boolean).join(lang === "ar" ? "، " : ", ");
}

/** What a map needs to show the way, in the words of `MapLink`: the exact point, or the address. Null: neither is known. */
export function mapPlace(branch: Branch): { lat: number; lng: number } | { address: string } | null {
  const lat = branch.latitude === null ? NaN : Number(branch.latitude);
  const lng = branch.longitude === null ? NaN : Number(branch.longitude);
  if (Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) return { lat, lng };
  const address = placeWords({ ...branch, buildingNumber: null }, "ar");
  return branch.address && address ? { address } : null;
}

// ---------------------------------------------------------------- Following a store

type Send = typeof fetch;
const problems = ["signed_out", "other_account", "denied", "missing", "full"] as const;
export type FollowProblem = typeof problems[number] | "failed" | "unconfirmed";

/** One question to our server. Null: no answer came back. */
export async function ask(send: Send, address: string, init: RequestInit): Promise<{ status: number; result?: unknown; error?: string } | null> {
  try {
    const response = await send(address, { cache: "no-store", ...init });
    const body = await response.json() as { result?: unknown; error?: string };
    return { status: response.status, result: body?.result, error: body?.error };
  } catch {
    return null;
  }
}

/** The person's list, newest first, read to its end only when it is long. */
async function follows(account: string, storeId: string, send: Send): Promise<boolean | FollowProblem> {
  for (let page = 1; page <= 25; page++) {
    const answer = await ask(send, `/api/account/followed?page=${page}&size=20`, { headers: forAccount(account) });
    const part = answer?.result as { items?: { store: string }[]; total?: number } | undefined;
    if (answer?.status !== 200 || !Array.isArray(part?.items)) return problems.find(code => code === answer?.error) ?? "unconfirmed";
    if (part.items.some(({ store }) => store === storeId)) return true;
    if (page * 20 >= (part.total ?? 0)) return false;
  }
  return false;
}

/** Follows the store for the account that the page was drawn for, or stops. It answers how it is now, and only after
 * the server said so: a lost answer is read again, never shown as done. */
export async function setFollow(account: string, storeId: string, followed: boolean, send: Send = fetch):
  Promise<{ followed: boolean } | { problem: FollowProblem }> {
  const answer = await ask(send, "/api/account/followed", {
    method: "POST", headers: { "Content-Type": "application/json", ...forAccount(account) },
    body: JSON.stringify({ store: storeId, followed }),
  });
  if (answer?.status === 200) return { followed };
  const known = problems.find(code => code === answer?.error);
  if (known) return { problem: known };
  const now = await follows(account, storeId, send);
  if (typeof now === "string") return { problem: now };
  return now === followed ? { followed } : { problem: "failed" };
}

export function followWords(problem: FollowProblem, lang: Locale): string {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  switch (problem) {
    case "signed_out": return t("انتهت جلستك. سجّل الدخول ثم حاول مرة أخرى.", "Your session has ended. Sign in, then try again.");
    case "other_account": return t("سُجّل الدخول الآن بحساب آخر في هذا المتصفح. لم يتغير شيء.", "Another account is signed in on this browser now. Nothing was changed.");
    case "denied": return t("لا يمكن لهذا الحساب متابعة المتاجر.", "This account cannot follow stores.");
    case "missing": return t("لم يعد هذا المتجر متاحًا.", "This store is no longer available.");
    case "full": return t("تتابع 500 متجر، وهذا هو الحد الأقصى.", "You follow 500 stores, which is the most.");
    case "failed": return t("لم تتغير المتابعة. حاول مرة أخرى.", "Following did not change. Try again.");
    case "unconfirmed": return t("انقطع الاتصال، ولا نعرف إن حُفظ التغيير. حاول مرة أخرى.",
      "The connection broke, so we do not know whether the change was saved. Try again.");
  }
}
