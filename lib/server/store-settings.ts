// The settings of a store and its public page. Server only.
// Tables and database checks: db/migrations/2026-12-24-22-store-settings.sql.
import { sections } from "../appearance.ts";
import { permits } from "../membership.ts";
import { closed } from "./access-switches.ts";
import type { Query } from "./db.ts";
import type { Member, Who } from "./request.ts";
import { refuse as refuseRequest, send } from "./route.ts";
import {
  also, between, call, check, country, eitherLanguage, email, fromColumns, invalid, isId, isKey, isRevision,
  lines, list, matching, oneOf, optional, phone, productCards, receive, refuse, required, searchOf, shape, shown,
  slug, text, toColumns, unexpected, utc, whole, yesNo, type Errors, type Fields, type Result, type Rule,
} from "./settings-shared.ts";

/** A product counts as new for this long. Starting value, for the owner to decide. */
const newForDays = 30;
const pageSize = 24;

function may(member: Member, permission: string) {
  return permits({ userId: member.accountId, merchantId: member.merchantId },
    member.memberships, permission, member.merchantId);
}

// ---------------------------------------------------------------- Opening hours

const weekdays = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;
type Period = { from: string; to: string };
export type Hours = Partial<Record<typeof weekdays[number], Period[]>>;

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const overnight = ({ from, to }: Period) => minutes(to) <= minutes(from);
const clock = matching(/^(?:[01]\d|2[0-3]):[0-5]\d$/);

const hours: Rule = also(shape(Object.fromEntries(weekdays.map(day =>
  [day, optional(list(shape({ from: required(clock), to: required(clock) }), 4), [])]))), value =>
  // In order and without overlap. Only the last period may run past midnight.
  Object.fromEntries(Object.entries(value as Hours).filter(([, periods]) => periods.some((period, place) =>
    place > 0 && (overnight(periods[place - 1]!) || minutes(period.from) < minutes(periods[place - 1]!.to))))
    .map(([day]) => [day, "invalid" as const])));

/** Today's periods and whether the door is open now, in Asia/Riyadh, which has no summer time.
 * Closing at or before opening means the next day. Null when no hours are known. */
export function openingToday(given: Hours | null, now: number) {
  if (!given || !weekdays.some(day => given[day]?.length)) return null;
  const local = new Date(now + 3 * 3_600_000);
  const minute = local.getUTCHours() * 60 + local.getUTCMinutes();
  const of = (day: number) => given[weekdays[day % 7]!] ?? [];
  const today = of(local.getUTCDay());
  const open = today.some(p => minute >= minutes(p.from) && (overnight(p) || minute < minutes(p.to)))
    || of(local.getUTCDay() + 6).some(p => overnight(p) && minute < minutes(p.to));
  return { today, open };
}

// ---------------------------------------------------------------- The store page

const fileId = optional(slug);
const policies = ["returns", "shipping", "privacy"] as const;
const profile = shape({
  handle: required(matching(/^(?=.{3,40}$)[a-z0-9]+(?:-[a-z0-9]+)*$/)),
  name: required(eitherLanguage(80)),
  description: optional(eitherLanguage(1000, true)),
  logoFileId: fileId,
  coverFileId: fileId,
  contact: optional(shape({ phone: optional(phone), email: optional(email) })),
  hours: optional(hours),
  policies: optional(shape(Object.fromEntries(policies.map(name => [name, optional(eitherLanguage(5000, true))])))),
}, true);

// A kind and an id, never a free address, so a menu cannot lead to a foreign site.
const target: Rule = raw => {
  const kind = (raw as Fields | null)?.kind;
  const id = kind === "section" ? oneOf(...sections) : kind === "policy" ? oneOf(...policies)
    : kind === "category" || kind === "product" ? slug : null;
  return shape({ kind: required(oneOf("home", "section", "category", "product", "branches", "policy")),
    ...(id && { id: required(id) }) })(raw);
};
const page = shape({
  theme: oneOf("default", "blue", "green", "yellow"),
  heading: optional(eitherLanguage(80)),
  sections: list(shape({ id: required(oneOf(...sections)), visible: yesNo }), sections.length),
  products: list(slug, 24),
  fonts: shape({ ar: oneOf("alexandria", "readex-pro"), en: oneOf("inter", "inter-tight") }),
  menu: list(shape({ label: required(eitherLanguage(40)), to: required(target) }), 12),
  header: shape({ follow: yesNo, chat: yesNo, branches: yesNo, share: yesNo }),
  profile,
}, true);

const linkField = "profile.handle";
const savedPage = (answer: Fields) => ({ revision: answer.revision as string, page: answer.page as Fields | null });

export async function readPage(member: Member): Promise<Result<Fields>> {
  if (!may(member, "vendor.store.read")) return refuse("denied");
  return call(member.query, "SELECT souqak.read_store_page($1) AS answer", [member.merchantId], answer => ({
    ...savedPage(answer), live: answer.live, history: lines(answer.history),
    versions: (answer.versions as Fields[]).map(version => ({ ...version, at: utc(version.at) })),
  }));
}

/** Saves only the parts it is given. Nothing here is public before it is published. */
export async function savePage(member: Member, revision: unknown, input: unknown): Promise<Result<Fields>> {
  if (!may(member, "vendor.store.write")) return refuse("denied");
  if (!isRevision(revision)) return invalid({ revision: revision === undefined ? "required" : "invalid" });
  const checked = check(page, input, "page");
  if ("errors" in checked) return invalid(checked.errors);
  if (!Object.keys(checked.value).length) return invalid({ page: "required" });
  return call(member.query, "SELECT souqak.save_store_page($1,$2::bigint,$3::jsonb) AS answer",
    [member.merchantId, revision, JSON.stringify(checked.value)], savedPage, linkField);
}

export async function publishPage(member: Member, revision: unknown): Promise<Result<Fields>> {
  if (!may(member, "vendor.store.publish")) return refuse("denied");
  if (!isRevision(revision)) return invalid({ revision: revision === undefined ? "required" : "invalid" });
  return call(member.query, "SELECT souqak.publish_store_page($1,$2::bigint) AS answer",
    [member.merchantId, revision], answer => ({ live: answer.revision }), linkField);
}

/** `revision` is the live version the person was looking at, `version` the one to show again. */
export async function restorePage(member: Member, revision: unknown, version: unknown): Promise<Result<Fields>> {
  if (!may(member, "vendor.store.publish")) return refuse("denied");
  if (!isRevision(revision)) return invalid({ revision: revision === undefined ? "required" : "invalid" });
  if (!isRevision(version)) return invalid({ version: version === undefined ? "required" : "invalid" });
  return call(member.query, "SELECT souqak.restore_store_page($1,$2::bigint,$3::bigint) AS answer",
    [member.merchantId, version, revision], answer => ({ live: answer.revision }), linkField);
}

// ---------------------------------------------------------------- Branches, shipping, tax, investment

const money = whole(0);
const flag = (start: boolean): Rule => optional(yesNo, start);
const bothOrNone = (value: Fields, a: string, b: string): Errors =>
  value[a] === null && value[b] !== null ? { [a]: "required" } : value[b] === null && value[a] !== null ? { [b]: "required" } : {};
const oneName = (value: Fields): Errors => value.nameAr || value.nameEn ? {} : { nameAr: "required" };

const companies: Record<string, { nameAr: string; nameEn: string }> = {
  smsa: { nameAr: "سمسا", nameEn: "SMSA" },
  dhl: { nameAr: "دي إتش إل", nameEn: "DHL" },
  aramex: { nameAr: "أرامكس", nameEn: "Aramex" },
  "saudi-post": { nameAr: "البريد السعودي", nameEn: "Saudi Post" },
};
const carrierStart = {
  company: required(oneOf(...Object.keys(companies), "custom")),
  active: flag(false), tracking: flag(false), automaticCost: flag(false), barcode: flag(false),
  chosenBy: optional(oneOf("customer", "merchant"), "customer"),
};
// API and secret keys are not in the list, so they are refused as not supported and never kept.
const knownCarrier = shape({
  ...carrierStart, accountNumber: optional(text(60)), accountName: optional(text(120)),
});
const customCarrier = also(shape({
  ...carrierStart, nameAr: optional(text(120), ""), nameEn: optional(text(120), ""),
  phone: optional(phone), email: optional(email), notes: optional(text(1000, true)),
  pricing: optional(oneOf("flat", "zone", "free-from"), "zone"), flatMinor: optional(money), freeFromMinor: optional(money),
}), value => ({
  ...oneName(value),
  ...(value.pricing === "flat" && value.flatMinor === null && { flatMinor: "required" as const }),
  ...(value.pricing === "free-from" && value.freeFromMinor === null && { freeFromMinor: "required" as const }),
}));

const rules = {
  location: also(shape({
    nameAr: optional(text(120), ""), nameEn: optional(text(120), ""),
    country: required(country), city: required(text(100)), address: required(text(500)),
    postalCode: optional(text(20)), buildingType: optional(oneOf("house", "apartment", "office")),
    buildingNumber: optional(text(40)), phone: optional(phone), pictureFileId: fileId,
    latitude: optional(between(-90, 90)), longitude: optional(between(-180, 180)), hours: optional(hours, {}),
  }), value => ({ ...oneName(value), ...bothOrNone(value, "latitude", "longitude") })),
  shipping: also(shape({
    freeFromMinor: optional(money), maxGrams: optional(whole(1, 10_000_000)),
    daysFrom: optional(whole(0, 90)), daysTo: optional(whole(0, 90)),
    confirmFirst: flag(false), notifyCustomer: flag(true),
  }), value => {
    const missing = bothOrNone(value, "daysFrom", "daysTo");
    return (value.daysTo as number) < (value.daysFrom as number) ? { ...missing, daysTo: "invalid" } : missing;
  }),
  zone: shape({ country: required(country), city: optional(text(100)), priceMinor: required(money), active: flag(true) }),
  carrier: (raw => {
    const company = (raw as Fields | null)?.company;
    const checked = (company === "custom" ? customCarrier : knownCarrier)(raw);
    return "value" in checked ? { value: { ...checked.value as Fields, ...companies[company as string] } } : checked;
  }) as Rule,
  tax: shape({ taxNumber: optional(matching(/^3[0-9]{13}3$/)) }),
  investment: shape({
    sharePercent: required(whole(1, 49)), goal: required(text(500, true)),
    targetMinor: optional(whole(1)), takesOffers: flag(false),
  }),
} satisfies Record<string, Rule>;

export type Kind = keyof typeof rules;
/** Who changes it, who reads it, the first letter of a new id, and where "exists already" is shown. */
const kinds: Record<Kind, { write: string; read: string; letter?: string; twice?: string }> = {
  location: { write: "vendor.locations.write", read: "vendor.store.read", letter: "l" },
  zone: { write: "vendor.shipping.write", read: "vendor.store.read", letter: "z", twice: "city" },
  carrier: { write: "vendor.shipping.write", read: "vendor.store.read", letter: "c", twice: "company" },
  shipping: { write: "vendor.shipping.write", read: "vendor.store.read" },
  tax: { write: "vendor.tax.write", read: "vendor.tax.write" },
  investment: { write: "vendor.investment.write", read: "vendor.investment.write" },
};
const steps = ["delete", "publish", "unpublish", "main", "dispatch"] as const;

function view(kind: Kind, row: unknown): Fields {
  const fields = fromColumns(row as Fields);
  if (kind !== "carrier") return fields;
  // The tested number is only for the database: the screen shows the state and the time.
  const { ready, testedAccount: _, ...carrier } = fields;
  return { ...carrier, status: !ready ? "setup" : fields.active ? "active" : "inactive" };
}

export async function readSettings(member: Member, kind: Kind): Promise<Result<{ rows: Fields[]; history: unknown[] }>> {
  if (!may(member, kinds[kind].read)) return refuse("denied");
  return call(member.query, "SELECT souqak.read_settings($1,$2) AS answer", [member.merchantId, kind],
    answer => ({ rows: (answer.rows as Fields[]).map(row => view(kind, row)), history: lines(answer.history) }));
}

/** The whole form. `revision` "0" makes a new row under `id`. */
export async function saveSetting(member: Member, kind: Kind, id: unknown, revision: unknown, input: unknown):
  Promise<Result<Fields>> {
  if (!may(member, kinds[kind].write)) return refuse("denied");
  if (!isId(id)) return refuse("missing");
  if (!isRevision(revision)) return invalid({ revision: revision === undefined ? "required" : "invalid" });
  const checked = check(rules[kind], input, kind);
  if ("errors" in checked) return invalid(checked.errors);
  return call(member.query, "SELECT souqak.save_setting($1,$2,$3,$4::bigint,$5::jsonb) AS answer",
    [member.merchantId, kind, id, revision, JSON.stringify(toColumns(checked.value))],
    answer => view(kind, answer.row), kinds[kind].twice);
}

/** `key` comes from the browser, one per form: a double click makes one row. */
export async function addSetting(member: Member, kind: Kind, key: unknown, input: unknown): Promise<Result<Fields>> {
  if (!may(member, kinds[kind].write)) return refuse("denied");
  if (!isKey(key)) return invalid({ key: key === undefined ? "required" : "invalid" });
  return saveSetting(member, kind, `${kinds[kind].letter}-${key}`, "0", input);
}

/** Publish and unpublish a branch, make it the main address or the place orders leave from, or delete. */
export async function stepSetting(member: Member, kind: Kind, id: unknown, step: unknown, revision: unknown):
  Promise<Result<Fields | null>> {
  if (!steps.some(name => name === step) || (kind !== "location" && step !== "delete")) return invalid({ action: "invalid" });
  if (!may(member, step === "publish" || step === "unpublish" ? "vendor.store.publish" : kinds[kind].write))
    return refuse("denied");
  if (!isId(id)) return refuse("missing");
  if (!isRevision(revision)) return invalid({ revision: revision === undefined ? "required" : "invalid" });
  return call(member.query, "SELECT souqak.step_setting($1,$2,$3,$4::bigint,$5) AS answer",
    [member.merchantId, kind, id, revision, step], answer => answer.row ? view(kind, answer.row) : null);
}

/** Asks a delivery company whether an account works. No company is connected yet. */
export type CarrierCheck = Readonly<{ simulated: boolean; test(company: string, account: string): Promise<boolean> }>;
/** Looks only at the form of the number. It sends nothing, so it never proves that the account exists. */
export const simulatedCarrierCheck: CarrierCheck = {
  simulated: true,
  test: async (_, account) => /^[A-Za-z0-9-]{4,60}$/.test(account),
};

export async function testCarrier(member: Member, id: unknown, revision: unknown, carriers: CarrierCheck):
  Promise<Result<Fields>> {
  if (!may(member, "vendor.shipping.write")) return refuse("denied");
  if (!isRevision(revision)) return invalid({ revision: revision === undefined ? "required" : "invalid" });
  const found = await readSettings(member, "carrier");
  if (!found.ok) return found;
  const carrier = found.value.rows.find(row => row.id === id);
  if (!carrier || carrier.company === "custom") return refuse("missing");
  if (typeof carrier.accountNumber !== "string") return invalid({ accountNumber: "required" });
  // The company is asked outside any transaction. The database then checks that nothing changed meanwhile.
  const passed = await carriers.test(carrier.company as string, carrier.accountNumber).catch(() => false);
  return call(member.query, "SELECT souqak.record_carrier_test($1,$2,$3::bigint,$4,$5) AS answer",
    [member.merchantId, id, revision, carrier.accountNumber, passed],
    answer => ({ ...view("carrier", answer.row), simulated: carriers.simulated }));
}

const look = shape({
  colour: required(raw => matching(/^#[0-9a-f]{6}$/)(typeof raw === "string" ? raw.toLowerCase() : raw)),
  font: required(oneOf("alexandria", "readex-pro", "inter", "inter-tight")),
  size: required(oneOf("small", "medium", "large")),
});

/** How this person sees the workspace of this store. Null until they choose something. */
export async function workspaceLook(member: Member, input?: unknown): Promise<Result<Fields | null>> {
  if (!may(member, "vendor.workspace.look")) return refuse("denied");
  let wanted: string | null = null;
  if (input !== undefined) {
    const checked = check(look, input, "look");
    if ("errors" in checked) return invalid(checked.errors);
    wanted = JSON.stringify(checked.value);
  }
  return call(member.query, "SELECT souqak.workspace_look($1,$2::jsonb) AS answer", [member.merchantId, wanted],
    answer => answer.look as Fields | null);
}

// ---------------------------------------------------------------- What everybody may see, once SOUQAK_PUBLIC_STORES is on

const card = (store: Fields) => ({ ...store, name: shown(store.name), description: shown(store.description) });

export async function publicStores(guest: Query, after: string | null): Promise<Result<Fields>> {
  const off = closed("stores");
  if (off) return off;
  return call(guest, "SELECT souqak.public_stores($1,$2) AS answer", [after, pageSize],
    answer => ({ stores: (answer.stores as Fields[]).map(card), next: answer.next }));
}

export async function publicStore(guest: Query, handle: string, now = Date.now()): Promise<Result<Fields>> {
  const off = closed("stores");
  if (off) return off;
  const found = await call(guest, "SELECT souqak.public_store($1) AS answer", [handle], answer => answer.store as Fields);
  if (!found.ok) return found;
  const store = found.value;
  return { ok: true, value: {
    ...card(store), heading: shown(store.heading), opening: openingToday(store.hours as Hours | null, now),
    policies: Object.fromEntries(Object.entries(store.policies ?? {}).map(([name, value]) => [name, shown(value)])),
    menu: (store.menu as Fields[]).map(entry => ({ ...entry, label: shown(entry.label) })),
    products: await productCards(guest, store.products as string[]),
  } };
}

export async function publicBranches(guest: Query, handle: string, now = Date.now()): Promise<Result<unknown[]>> {
  const off = closed("stores");
  if (off) return off;
  return call(guest, "SELECT souqak.public_branches($1) AS answer", [handle],
    answer => (answer.branches as Fields[]).map(branch =>
      ({ ...branch, name: shown(branch.name), opening: openingToday(branch.hours as Hours, now) })));
}

export async function publicArrivals(guest: Query, handle: string, category: string | null, place: number):
  Promise<Result<Fields>> {
  const off = closed("stores");
  if (off) return off;
  const found = await call(guest, "SELECT souqak.public_arrivals($1,$2,$3,$4,$5) AS answer",
    [handle, category, newForDays, pageSize, (place - 1) * pageSize], answer => answer);
  if (!found.ok) return found;
  const { total, products } = found.value;
  const since = new Map((products as { slug: string; since: string }[]).map(one => [one.slug, utc(one.since)]));
  const cards = await productCards(guest, [...since.keys()]);
  return { ok: true, value: { total, pageSize, products: cards.map(one => ({ ...one, since: since.get(one.slug) })) } };
}

// ---------------------------------------------------------------- Requests

const lists: Record<string, Kind> = { locations: "location", zones: "zone", carriers: "carrier" };
const single: Record<string, Kind> = { shipping: "shipping", tax: "tax", investment: "investment" };
const of = (names: Record<string, Kind>, name: string) => Object.hasOwn(names, name) ? names[name] : undefined;

async function changePage(member: Member, input: Fields) {
  if (input.action === "save")
    return refused(input, "action", "revision", "page") ?? send(await savePage(member, input.revision, input.page));
  if (input.action === "publish")
    return refused(input, "action", "revision") ?? send(await publishPage(member, input.revision));
  if (input.action === "restore")
    return refused(input, "action", "revision", "version")
      ?? send(await restorePage(member, input.revision, input.version));
  return send(invalid({ action: input.action === undefined ? "required" : "invalid" }));
}

function refused(input: Fields, ...known: string[]) {
  const errors = unexpected(input, ...known);
  return errors && send(invalid(errors));
}

/** /api/vendor/store/{store} is the page. Below it: locations, zones and carriers, each with /{id};
 * shipping, tax and investment, one of each; and look, the person's own view of the workspace. */
export function createStoreSettings(resolve: Who["member"], origin: string,
  carriers: CarrierCheck = simulatedCarrierCheck) {
  return (request: Request, store: string, path: readonly string[] = []): Promise<Response> => {
    const [area = "", id, ...rest] = path;
    const kind = of(lists, area);
    const one = of(single, area);
    if (rest.length || (id !== undefined && !kind) || (area && !kind && !one && area !== "look"))
      return Promise.resolve(refuseRequest(404, "missing"));
    return receive(request, origin, id === undefined ? ["GET", "POST"] : ["POST"],
      async () => isId(store) ? resolve(request.headers, store) : null, async (member, input) => {
        if (member.merchantId !== store) return refuseRequest(403, "denied");
        if (!input) {
          if (new URL(request.url).search) return refuseRequest(400, "invalid");
          if (kind) return send(await readSettings(member, kind));
          if (area === "look") return send(await workspaceLook(member));
          if (!one) return send(await readPage(member));
          const found = await readSettings(member, one);
          return send(found.ok
            ? { ok: true, value: { [one]: found.value.rows[0] ?? null, history: found.value.history } } : found);
        }
        if (!area) return changePage(member, input);
        if (area === "look") return refused(input, "look") ?? send(await workspaceLook(member, input.look ?? null));
        if (one)
          return refused(input, "revision", one) ?? send(await saveSetting(member, one, store, input.revision, input[one]));
        if (!kind) return refuseRequest(404, "missing");
        if (id === undefined)
          return refused(input, "key", kind) ?? send(await addSetting(member, kind, input.key, input[kind]), 201);
        if (input.action === "edit")
          return refused(input, "action", "revision", kind)
            ?? send(await saveSetting(member, kind, id, input.revision, input[kind]));
        return refused(input, "action", "revision") ?? send(input.action === "test" && kind === "carrier"
          ? await testCarrier(member, id, input.revision, carriers)
          : await stepSetting(member, kind, id, input.action, input.revision));
      });
  };
}

/** /api/stores lists the open stores. /{link} is one page, with /branches and /arrivals below it. */
export function createPublicStores(guest: Query, origin: string) {
  return (request: Request, path: readonly string[] = []): Promise<Response> => receive(request, origin, ["GET"],
    async () => guest, async () => {
      const [handle, part, ...rest] = path;
      const search = searchOf(request, ...(handle === undefined ? ["after"] : part === "arrivals" ? ["category", "page"] : []));
      if (!search) return refuseRequest(400, "invalid");
      if (handle === undefined)
        return search.after === undefined || isId(search.after) ? send(await publicStores(guest, search.after ?? null)) : refuseRequest(400, "invalid");
      if (rest.length || !isId(handle)) return refuseRequest(404, "missing");
      if (part === undefined) return send(await publicStore(guest, handle));
      if (part === "branches") return send(await publicBranches(guest, handle));
      if (part !== "arrivals") return refuseRequest(404, "missing");
      const { category = null, page: place = "1" } = search;
      return (category === null || isId(category)) && /^[1-9][0-9]{0,3}$/.test(place)
        ? send(await publicArrivals(guest, handle, category, Number(place))) : refuseRequest(400, "invalid");
    });
}
