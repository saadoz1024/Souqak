// The bell of each person: list, unread count, mark, open and settings. Server only. Who is told what
// is decided in db/migrations/2026-12-24-04-shared-notifications.sql, by souqak.notify().
import { shopperPermits } from "../membership.ts";
import { readApplication } from "./applications.ts";
import { readEnquiry } from "./investor.ts";
import { isCommitUnknown } from "./db.ts";
import { readConversation } from "./messages.ts";
import { readOrder, readStoreOrder } from "./orders.ts";
import { readProduct } from "./products.ts";
import type { Member, Person, Who } from "./request.ts";
import { readReturn, readStoreReturn } from "./returns.ts";
import { failed, readJson, refuse as refuseRequest, send, stop, type Result } from "./route.ts";
import { ask as askService } from "./service.ts";

/** The person, or with `?business=` the person as a member of that business. */
export type Actor = Person | Member;

export type Notice = {
  id: string;
  kind: string;
  topic: string;
  important: boolean;
  titleAr: string;
  titleEn: string;
  textAr: string;
  textEn: string;
  at: string;
  read: boolean;
};
/** Newest first. `next` is given back as `before` for the next page. `unread` counts the whole bell. */
export type NoticeList = { items: Notice[]; next: string | null; unread: number };

export type Channel = "on" | "email" | "sms" | "push";
export type Settings = {
  revision: string;
  quiet: boolean;
  quietFrom: string;
  quietTo: string;
  kinds: ({ kind: string; area: string; topic: string; titleAr: string; titleEn: string; important: boolean;
    /** What nobody can switch off. */
    fixed: Channel[] } & Record<Channel, boolean>)[];
};

export type Subject = { type: string; id: string };

/** May this person see this thing now? One for each type of subject whose piece is built. It throws
 * when nobody could tell. */
export type CanSee = Readonly<Record<string, (actor: Actor, id: string) => Promise<boolean>>>;

function seen(result: { ok: boolean; code?: string }) {
  if (result.ok) return true;
  if (result.code === "unavailable" || result.code === "unconfirmed") throw Error("A subject could not be checked");
  return false;
}

const member = (actor: Actor): actor is Member => "merchantId" in actor;

// A type that is missing here opens as `missing`: its piece is not built yet.
export const subjectChecks: CanSee = {
  account: async (actor, id) => id === actor.accountId,
  async application(actor, id) {
    const found = await readApplication(actor);
    return seen(found) && found.ok && found.value?.id === id;
  },
  // Only the store's and the customer's own orders. Orders of a supplier are not built.
  order: async (actor, id) => seen(member(actor) ? await readStoreOrder(actor, id) : await readOrder(actor, id)),
  async product(actor, id) {
    if (!member(actor)) return false;
    const found = await readProduct(actor, id);
    return seen(found) && found.ok && found.value.product !== null;
  },
  conversation: async (actor, id) => seen(await readConversation(actor, id)),
  investment: async (actor, id) => member(actor) && seen(await readEnquiry(actor, id)),
  return: async (actor, id) => seen(member(actor) ? await readStoreReturn(actor, id) : await readReturn(actor, id)),
  review: async (actor, id) =>
    (await actor.query("SELECT souqak.may_open_review($1) AS yes", [id])).rows[0]?.yes === true,
  async "support-request"(actor, id) {
    if (!shopperPermits(actor.accountId, "shopper.support.own")) return false;
    const read = async (store: string | null) =>
      seen(await askService(actor.query, "service_private.read_case($1,$2,$3)", ["support", store, id], () => null));
    return await read(null) || (member(actor) && await read(actor.merchantId));
  },
};

type Failure = "denied" | "missing" | "stale" | "unavailable" | "unconfirmed";
type Answered<T> = Result<T, Failure>;

const refuse = (code: Failure) => ({ ok: false, code }) as const;
const invalid = (errors: Record<string, string>) => ({ ok: false, code: "invalid", errors }) as const;

async function call<T>(actor: Actor, sql: string, values: unknown[],
  pick: (answer: Record<string, unknown>) => T): Promise<Answered<T>> {
  try {
    const answer = (await actor.query(sql, values)).rows[0]?.answer as Record<string, unknown> | undefined;
    const outcome = answer?.outcome;
    if (answer && outcome === "ok") return { ok: true, value: pick(answer) };
    if (answer && outcome === "invalid") return invalid(answer.errors as Record<string, string>);
    if (answer && outcome === "stale") return { ok: false, code: "stale", revision: String(answer.revision) };
    return refuse(outcome === "denied" || outcome === "missing" ? outcome : "unavailable");
  } catch (error) {
    // The text of a database error can quote what a person typed, so only its code is logged.
    console.error("Notifications: database error", (error as { code?: unknown } | null)?.code ?? "without a code");
    return refuse(isCommitUnknown(error) ? "unconfirmed" : "unavailable");
  }
}

const reading = "shopper.notification.read";
const writing = "shopper.notification.write";
const allowed = (actor: Actor, name: string) => shopperPermits(actor.accountId, name);
const business = (actor: Actor) => member(actor) ? actor.merchantId : null;

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const isUuid = (value: unknown): value is string => typeof value === "string" && uuid.test(value);
const topics: ReadonlySet<unknown> = new Set(["orders", "payments", "customers", "messages", "quotes",
  "production", "stock", "offers", "stores", "reports", "team", "security"]);
const moment = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2}))?$/;
// Date.parse alone would move 30 February to March.
const isMoment = (value: string) => moment.test(value) && !Number.isNaN(Date.parse(value))
  && new Date(value.slice(0, 10) + "T00:00:00Z").toISOString().startsWith(value.slice(0, 10));

function checked(input: Record<string, unknown>, rules: Readonly<Record<string, (value: unknown) => boolean>>) {
  const errors: [string, string][] = [];
  for (const [key, value] of Object.entries(input)) {
    if (!Object.hasOwn(rules, key)) errors.push([key, "not_supported"]);
    else if (value !== undefined && !rules[key]!(value)) errors.push([key, "invalid"]);
  }
  return errors.length ? Object.fromEntries(errors) : null;
}

const listRules = {
  topic: (value: unknown) => topics.has(value),
  state: (value: unknown) => value === "unread" || value === "read",
  since: (value: unknown) => typeof value === "string" && isMoment(value),
  before: isUuid,
  size: (value: unknown) => typeof value === "string" && /^(?:[1-9]|[1-4][0-9]|50)$/.test(value),
};

export async function listNotices(actor: Actor, input: Record<string, unknown> = {}): Promise<Answered<NoticeList>> {
  if (!allowed(actor, reading)) return refuse("denied");
  const errors = checked(input, listRules);
  if (errors) return invalid(errors);
  const { topic = null, state = null, since = null, before = null, size = "20" } = input;
  return call(actor, "SELECT souqak.list_notifications($1,$2,$3,$4::timestamptz,$5::uuid,$6::integer) AS answer",
    [business(actor), topic, state, since, before, size],
    ({ items, next, unread }) => ({ items, next, unread }) as NoticeList);
}

export async function countNotices(actor: Actor): Promise<Answered<{ unread: number }>> {
  if (!allowed(actor, reading)) return refuse("denied");
  return call(actor, "SELECT souqak.count_notifications($1) AS answer", [business(actor)],
    ({ unread }) => ({ unread: unread as number }));
}

/** `{ ids }` marks those. `{ through, topic }` marks everything up to the newest one on the screen. */
export async function markNotices(actor: Actor, input: Record<string, unknown>):
  Promise<Answered<{ marked: number; unread: number }>> {
  if (!allowed(actor, writing)) return refuse("denied");
  const { ids, through, topic } = input;
  const errors = checked(input, {
    ids: value => Array.isArray(value) && value.length > 0 && value.length <= 100 && value.every(isUuid),
    through: isUuid,
    topic: value => through !== undefined && topics.has(value),
  });
  if (errors) return invalid(errors);
  if ((ids === undefined) === (through === undefined))
    return invalid({ ids: ids === undefined ? "required" : "not_supported" });
  return call(actor, "SELECT souqak.mark_notifications($1,$2::uuid[],$3::uuid,$4) AS answer",
    [business(actor), ids ?? null, through ?? null, topic ?? null],
    ({ marked, unread }) => ({ marked, unread }) as { marked: number; unread: number });
}

/** Where a notice leads. Another person's notice, a withdrawn right, a thing that is gone and a type
 * that nothing can check yet all answer `missing`. */
export async function openNotice(actor: Actor, id: unknown, canSee: CanSee = subjectChecks):
  Promise<Answered<Subject>> {
  if (!allowed(actor, reading)) return refuse("denied");
  if (!isUuid(id)) return refuse("missing");
  const found = await call(actor, "SELECT souqak.open_notification($1::uuid,$2) AS answer", [id, business(actor)],
    ({ subject }) => subject as Subject);
  if (!found.ok) return found;
  const { type, id: subject } = found.value;
  const check = Object.hasOwn(canSee, type) ? canSee[type] : undefined;
  return check && await check(actor, subject) ? found : refuse("missing");
}

export async function readSettings(actor: Actor): Promise<Answered<Settings>> {
  if (!allowed(actor, reading)) return refuse("denied");
  return call(actor, "SELECT souqak.read_notification_settings() AS answer", [],
    ({ settings }) => settings as Settings);
}

const plain = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const clock = (value: unknown) => typeof value === "string" && /^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/.test(value);

/** Any of `quiet`, `quietFrom`, `quietTo` and `choices: { "<kind>": { on, email, sms, push } }`.
 * `revision` is the version the person was looking at. The database refuses what is fixed. */
export async function changeSettings(actor: Actor, revision: unknown, input: Record<string, unknown>):
  Promise<Answered<Settings>> {
  if (!allowed(actor, writing)) return refuse("denied");
  const errors: Record<string, string> = checked(input, {
    quiet: value => typeof value === "boolean",
    quietFrom: clock,
    quietTo: clock,
    choices: value => plain(value) && Object.keys(value).length <= 200 && Object.values(value).every(plain),
  }) ?? {};
  if (typeof revision !== "string" || !/^(?:0|[1-9][0-9]{0,17})$/.test(revision))
    errors.revision = revision === undefined ? "required" : "invalid";
  if (Object.keys(errors).length) return invalid(errors);
  return call(actor, "SELECT souqak.change_notification_settings($1::bigint,$2::jsonb) AS answer",
    [revision, JSON.stringify(input)],
    ({ settings }) => settings as Settings);
}

export type Route = "list" | "unread" | "read" | "settings" | "open";

const methods: Readonly<Record<Route, readonly string[]>> =
  { list: ["GET"], unread: ["GET"], read: ["POST"], settings: ["GET", "POST"], open: ["GET"] };

/** `who` and `origin` come from lib/server/request.ts. `id` is the notice to open. */
export function createNotifications(who: Pick<Who, "person" | "member">, origin: string,
  canSee: CanSee = subjectChecks) {
  return async function notifications(request: Request, route: Route, id?: string): Promise<Response> {
    const stopped = stop(request, origin, methods[route]);
    if (stopped) return stopped;
    try {
      // The body can arrive slowly, so who is asking is looked up after it.
      const body = request.method === "POST" ? await readJson(request) : null;
      const params = new URL(request.url).searchParams;
      const search: Record<string, unknown> = Object.fromEntries([...new Set(params.keys())].map(key => {
        const values = params.getAll(key);
        return [key, values.length === 1 ? values[0] : values];
      }));
      const { business: store, ...rest } = search;
      if (store !== undefined && (typeof store !== "string" || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(store)
        || store.length > 128)) return send(invalid({ business: "invalid" }));
      const actor = store === undefined
        ? await who.person(request.headers) : await who.member(request.headers, store);
      if (!actor) return refuseRequest(401, "signed_out");
      if (body instanceof Response) return body;

      // Only the list has something to choose besides the bell.
      if (route !== "list" && Object.keys(rest).length)
        return send(invalid(Object.fromEntries(Object.keys(rest).map(key => [key, "not_supported"]))));
      if (route === "list") return send(await listNotices(actor, rest));
      if (route === "unread") return send(await countNotices(actor));
      if (route === "open") return send(await openNotice(actor, id, canSee));
      if (route === "read") return send(await markNotices(actor, body!));
      // Settings belong to the person, whichever bell they were opened from.
      if (!body) return send(await readSettings(actor));
      const { revision, ...changes } = body;
      return send(await changeSettings(actor, revision, changes));
    } catch (error) {
      return failed(error);
    }
  };
}
