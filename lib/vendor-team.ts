// The people of a store (staff and users): the shape that the server answers, the address of the list, the calls
// that change a person, and what the reader sees.
import type { Locale } from "./catalog.ts";
import { forAccount } from "./for-account.ts";

export const roles = ["manager", "orders", "products", "support", "accountant", "assistant"] as const;
export type Role = typeof roles[number];
export const states = ["active", "inactive", "invited"] as const;
export type State = typeof states[number];

export type TeamPerson = {
  /** Of the place in the team, never of the account. */
  id: string;
  /** Name, email and phone are what the store typed, not the person's own profile. The name is empty and the email
   *  null for members from before this page. The owner's email is always null. */
  name: string;
  email: string | null;
  phone: string | null;
  /** `owner` is given to nobody and has no actions. */
  role: Role | "owner";
  permissions: string[];
  /** The permissions differ from those of the role. */
  custom: boolean;
  status: State;
  lastSignInAt: string | null;
  /** Only while invited. */
  expiresAt?: string;
  expired?: boolean;
  owner: boolean;
  /** The person who is looking. */
  me: boolean;
  revision: string;
};
export type TeamList = {
  people: TeamPerson[];
  total: number;
  page: number;
  size: number;
  counts: { all: number; active: number; inactive: number; invited: number; custom: number };
  roles: { key: Role; permissions: string[] }[];
  /** Rights that only the owner holds. Nobody can give them, and a person who has one from before cannot use it. */
  ownerOnly: string[];
  /** What the person who is looking may do. The server checks again. */
  may: { invite: boolean; manage: boolean };
};
export type NewPerson = { key: string; name: string; email: string; phone?: string; role: Role; status: "active" | "inactive" };
export type PersonChange =
  | { action: "edit"; name: string; phone?: string; role: Role }
  | { action: "rights"; permissions: string[] }
  | { action: "start" | "stop" | "renew" | "remove" };

export type TeamAddress = { view: string; search: string; role: string; status: string; page: string; size: string };
export const teamSizes = ["6", "10", "20"];
const names = ["view", "search", "role", "status", "page", "size"] as const;

/** Reads the address. A value that the list does not know counts as not chosen, so an old link still opens. */
export function readTeamAddress(params: URLSearchParams): TeamAddress {
  const given = (name: string) => params.get(name)?.trim() ?? "";
  const one = (name: string, known: readonly string[]) => known.includes(given(name)) ? given(name) : "";
  return {
    view: one("view", ["permissions"]),
    search: given("search").replace(/[\p{Cc}\p{Cs}\uFFFD]/gu, "").slice(0, 100),
    role: one("role", roles),
    status: one("status", states),
    page: /^[1-9][0-9]{0,4}$/.test(given("page")) ? given("page") : "1",
    size: one("size", teamSizes) || teamSizes[0]!,
  };
}

/** The address after a change. Every change but a page number starts again at page 1. */
export function teamAddress(store: string, now: TeamAddress, change: Partial<TeamAddress>): string {
  const next = { ...now, page: "1", ...change }, params = new URLSearchParams({ store });
  for (const name of names)
    if (next[name] && !(name === "page" && next.page === "1") && !(name === "size" && next.size === teamSizes[0])) params.set(name, next[name]);
  return "/vendor/staff?" + params;
}

export const roleWords: Record<Role | "owner", readonly [ar: string, en: string]> = {
  owner: ["مالك المتجر", "Store owner"],
  manager: ["مدير عام", "General manager"],
  orders: ["مدير الطلبات", "Orders manager"],
  products: ["مدير المنتجات", "Products manager"],
  support: ["خدمة العملاء", "Customer service"],
  accountant: ["محاسب", "Accountant"],
  assistant: ["مساعد إداري", "Office assistant"],
};
export const stateWords: Record<State, readonly [ar: string, en: string]> = {
  active: ["نشط", "Active"],
  inactive: ["غير نشط", "Not active"],
  invited: ["بانتظار الانضمام", "Invited"],
};

/** Permissions in groups that a store owner knows. `change` always comes together with `see`. */
export const areas: readonly { key: string; ar: string; en: string; see: readonly string[]; change: readonly string[] }[] = [
  { key: "products", ar: "المنتجات والمخزون", en: "Products and stock", see: ["vendor.catalog.read", "vendor.taxonomy.read"],
    change: ["vendor.catalog.write", "vendor.catalog.publish", "vendor.catalog.archive", "vendor.stock.write", "vendor.taxonomy.write", "vendor.taxonomy.publish", "vendor.taxonomy.delete"] },
  { key: "orders", ar: "الطلبات والمرتجعات", en: "Orders and returns", see: ["vendor.order.read", "vendor.return.read"],
    change: ["vendor.order.accept", "vendor.order.ship", "vendor.return.decide", "vendor.return.receive"] },
  { key: "customers", ar: "العملاء", en: "Customers", see: ["vendor.customer.read"], change: ["vendor.customer.block"] },
  { key: "messages", ar: "الرسائل", en: "Messages", see: ["business.message.read"], change: ["business.message.send"] },
  { key: "coupons", ar: "أكواد الخصم", en: "Discount codes", see: ["vendor.coupon.read"], change: ["vendor.coupon.write", "vendor.coupon.publish"] },
  { key: "reports", ar: "التقارير", en: "Reports", see: ["vendor.report.read"], change: [] },
  { key: "money", ar: "المحفظة", en: "Wallet", see: ["vendor.money.read"], change: ["vendor.money.withdraw"] },
  { key: "settings", ar: "إعدادات المتجر", en: "Store settings", see: ["vendor.store.read"],
    change: ["vendor.store.write", "vendor.store.publish", "vendor.locations.write", "vendor.shipping.write", "vendor.tax.write"] },
  { key: "staff", ar: "الموظفين واليوزرات", en: "Staff and users", see: ["vendor.team.read"], change: ["vendor.team.invite", "vendor.team.manage"] },
];
export type Level = "none" | "see" | "change";
export const levelWords: Record<Level, readonly [ar: string, en: string]> = {
  none: ["لا يرى", "Hidden"], see: ["يرى فقط", "Can see"], change: ["يرى ويعدّل", "Can change"],
};
/** The right behind "Only the store's owner can withdraw money" (Souqak Head, 23 December 2026, until Saad decides
 *  otherwise). Which rights are the owner's alone is said by `team_private.owner_only` in the database. */
export const withdraw = "vendor.money.withdraw";
/** Without the rights of the owner alone. The window starts like this too, so saving does not keep one from before. */
export const givable = (permissions: readonly string[], ownerOnly: readonly string[]) => permissions.filter(name => !ownerOnly.includes(name));
/** What the permissions window offers. */
export const levelsFor = (area: typeof areas[number], ownerOnly: readonly string[]): Level[] =>
  ["none", "see", ...(givable(area.change, ownerOnly).length ? ["change" as const] : [])];

export function levelOf(area: typeof areas[number], permissions: readonly string[]): Level {
  return area.change.some(name => permissions.includes(name)) ? "change" : area.see.some(name => permissions.includes(name)) ? "see" : "none";
}
/** The names after one group changed. Names of the other groups, and names that no group knows, stay as they are. */
export function withLevel(area: typeof areas[number], permissions: readonly string[], level: Level, ownerOnly: readonly string[]): string[] {
  const own = [...area.see, ...area.change];
  return [...permissions.filter(name => !own.includes(name)), ...(level === "none" ? [] : area.see), ...(level === "change" ? givable(area.change, ownerOnly) : [])];
}

/** 05 and eight digits, as people here write it. Also accepts +966 and Arabic digits. Null when it is no mobile number. */
export function readPhone(typed: string): string | null {
  const digits = typed.replace(/[٠-٩]/g, digit => String(digit.charCodeAt(0) - 0x660)).replace(/[\s()-]/g, "");
  const found = /^(?:\+966|00966|0)(5\d{8})$/.exec(digits);
  return found ? "+966" + found[1] : null;
}
export const showPhone = (phone: string) => phone.replace(/^\+966/, "0");

export type TeamRefusal = "denied" | "own" | "beyond" | "owner_only" | "last_owner" | "missing" | "stale" | "taken" | "expired" | "reused" | "invalid" | "unconfirmed" | "signed_out" | "other_account" | "failed";
const refusals: ReadonlySet<string> = new Set(["denied", "own", "beyond", "last_owner", "missing", "stale", "taken", "expired", "reused", "invalid", "unconfirmed", "signed_out", "other_account"]);
type Send = (address: string, init: RequestInit) => Promise<Response>;
export type Saved = { person: TeamPerson | null; refusal?: undefined } | { refusal: TeamRefusal; fields?: Record<string, string> };

/** The key of a new person belongs to these words: the same words again keep it, so that a second press adds nobody
 *  twice. Any other word makes a new one, or the answer to the first try would be shown for somebody else. */
export function keyFor(last: { key: string; words: string } | null, person: Omit<NewPerson, "key">): { key: string; words: string } {
  const words = JSON.stringify(person);
  return last?.words === words ? last : { key: crypto.randomUUID(), words };
}

/** One person as they are now, or null when they are gone. "unknown" when the list could not be read. */
export async function readPerson(account: string, store: string, person: string, send: Send = fetch): Promise<TeamPerson | null | "unknown"> {
  try {
    for (let page = 1; ; page++) {
      const response = await send(`/api/vendor/team/${store}?size=50&page=${page}`, { credentials: "same-origin", headers: forAccount(account), signal: AbortSignal.timeout(10_000) });
      const list = response.ok ? (await response.json() as { result?: TeamList }).result : undefined;
      if (!list) return "unknown";
      const found = list.people.find(({ id }) => id === person);
      if (found) return found;
      if (page * list.size >= list.total) return null;
    }
  } catch {
    return "unknown";
  }
}

/** What is different between two readings of one person, in words. */
export function differences(before: TeamPerson, after: TeamPerson, lang: Locale): string[] {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en, one = (name: string, value: string) => name + ": " + value;
  return [
    ...(before.name !== after.name ? [one(t("الاسم", "Name"), after.name)] : []),
    ...(before.phone !== after.phone ? [one(t("الهاتف", "Phone"), after.phone ? showPhone(after.phone) : t("لا يوجد", "None"))] : []),
    ...(before.role !== after.role ? [one(t("الدور", "Role"), t(...roleWords[after.role]))] : []),
    ...(before.status !== after.status ? [one(t("الحالة", "Status"), t(...stateWords[after.status]))] : []),
    ...areas.filter(area => levelOf(area, before.permissions) !== levelOf(area, after.permissions))
      .map(area => one(area[lang], levelWords[levelOf(area, after.permissions)][lang === "ar" ? 0 : 1])),
  ];
}
/** The groups that were changed here stay as chosen, all others are as they are now. */
export function mergeRights(before: readonly string[], chosen: readonly string[], now: readonly string[], ownerOnly: readonly string[]): string[] {
  return areas.reduce<string[]>((all, area) => {
    const level = levelOf(area, chosen);
    return level === levelOf(area, before) ? all : withLevel(area, all, level, ownerOnly);
  }, [...now]);
}

/** Adds a person, or with `person` changes one, for the account that the page was opened for. */
export async function saveTeam(account: string, store: string, change: NewPerson | (PersonChange & { revision: string }), person?: string, send: Send = fetch): Promise<Saved> {
  let response: Response;
  try {
    response = await send(`/api/vendor/team/${store}${person ? "/" + person : ""}`, {
      method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json", ...forAccount(account) },
      body: JSON.stringify(change), signal: AbortSignal.timeout(20_000),
    });
  } catch {
    // The connection broke or nothing came for too long: the server may have saved it.
    return { refusal: "unconfirmed" };
  }
  const body = await response.json().catch(() => null) as { result?: { person?: TeamPerson | null }; error?: string; fields?: Record<string, string> } | null;
  // Anything else than our own answer, as from the sign-in page of a hotel, does not say that it is saved.
  if (response.ok) return body?.result && "person" in body.result ? { person: body.result.person ?? null } : { refusal: "unconfirmed" };
  // It marks no field of a form: the person holds such a right from before.
  if (body?.error === "invalid" && Object.values(body.fields ?? {}).includes("owner_only")) return { refusal: "owner_only" };
  if (body?.error && refusals.has(body.error)) return { refusal: body.error as TeamRefusal, ...(body.fields && { fields: body.fields }) };
  return { refusal: response.status >= 500 && !body?.error ? "unconfirmed" : "failed" };
}

export function teamRefusalWords(refusal: TeamRefusal, lang: Locale): string {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  switch (refusal) {
    case "denied": return t("ليست لديك صلاحية لهذا التغيير.", "You do not have the right to do this.");
    case "own": return t("لا يمكنك تغيير صلاحياتك أو إيقاف حسابك بنفسك.", "You cannot change your own permissions or stop your own account.");
    case "beyond": return t("لا يمكنك منح صلاحية لا تملكها، ولا تغيير شخص صلاحياته أكثر من صلاحياتك.", "You cannot give a permission that you do not have, or change a person who has more permissions than you.");
    case "owner_only": return t("لدى هذا الشخص صلاحية لمالك المتجر وحده، مثل سحب الأموال. افتح صلاحياته واحفظها، ثم حاول مرة أخرى.", "This person has a right that only the store's owner may hold, such as withdrawing money. Open their permissions and save them, then try again.");
    case "last_owner": return t("يجب أن يبقى للمتجر مالك واحد على الأقل.", "The store needs at least one owner.");
    case "missing": return t("لم يعد هذا الشخص في المتجر.", "This person is no longer in the store.");
    case "stale": return t("غيّره شخص آخر قبلك. راجع البيانات ثم حاول مرة أخرى.", "Somebody else changed this first. Look at it again, then try once more.");
    case "taken": return t("هذا البريد مضاف إلى المتجر من قبل.", "This email is already in the store.");
    case "expired": return t("انتهت مدة هذه الدعوة. جدّدها أولًا.", "This invitation has expired. Renew it first.");
    case "reused": return t("لم يُحفظ هذا الشخص. راجع القائمة ثم حاول مرة أخرى.", "This person was not saved. Look at the list, then try again.");
    case "invalid": return t("راجع الحقول المشار إليها.", "Check the marked fields.");
    case "unconfirmed": return t("انقطع الاتصال، وقد يكون التغيير حُفظ. راجع القائمة قبل المحاولة مرة أخرى.", "The connection broke, so the change may have been saved. Look at the list before you try again.");
    case "signed_out": return t("انتهت جلستك. سجّل الدخول ثم حاول مرة أخرى.", "Your session has ended. Sign in, then try again.");
    case "other_account": return t("سُجّل الدخول الآن بحساب آخر في هذا المتصفح. حمّل الصفحة من جديد.", "Another account is signed in on this browser now. Load the page again.");
    case "failed": return t("تعذّر الحفظ الآن، ولم يتغير شيء. حاول مرة أخرى.", "This could not be saved just now. Nothing changed. Try again.");
  }
}
