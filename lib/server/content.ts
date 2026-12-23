// Souqak's own content: the home page, the help topics and how to reach Souqak. Server only.
// Tables and database checks: db/migrations/2026-12-24-22-store-settings.sql.
import { staffPermits } from "../membership.ts";
import { isOpen } from "./access-switches.ts";
import type { Query } from "./db.ts";
import type { Staff, Who } from "./request.ts";
import { refuse as refuseRequest, send } from "./route.ts";
import {
  also, bothLanguages, call, check, fromColumns, invalid, isId, isKey, isRevision, lines, list, matching, oneOf,
  optional, productCards, receive, refuse, required, searchOf, shape, shown, slug, text, toColumns, unexpected, utc,
  whole, type Fields, type Result, type Rule,
} from "./settings-shared.ts";

const slots = ["hero", "categories", "pictures", "stores", "today", "feature", "tiles", "month", "exclusive",
  "more", "help-email", "help-phone"] as const;

/** A moment with its time zone, kept as UTC. */
const moment: Rule = raw => {
  const checked = matching(/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)$/)(raw);
  if (!("value" in checked) || Number.isNaN(Date.parse(checked.value as string))) return { errors: { "": "invalid" } };
  return { value: new Date(checked.value as string).toISOString() };
};
const position = optional(whole(0, 1000), 0);
const none = { ar: "", en: "" };
const pair = (limit: number, lines = false) => optional(bothLanguages(limit, lines), none);

/** `{ar, en}` of a form field is two columns. */
const split = (value: Fields, ...names: string[]) => Object.fromEntries(Object.entries(value).flatMap(([key, one]) => {
  if (!names.includes(key)) return [[key, one]];
  const { ar, en } = one as { ar: string; en: string };
  return [[`${key}Ar`, ar], [`${key}En`, en]];
}));

const rules = {
  content: also(shape({
    slot: required(oneOf(...slots)), position,
    eyebrow: pair(80), title: required(bothLanguages(120)), text: pair(500, true), button: pair(40),
    pictureFileId: optional(slug), targetKind: optional(oneOf("category", "product", "store")), targetId: optional(slug),
    products: optional(list(slug, 24), []), startsAt: optional(moment), endsAt: optional(moment), contact: optional(text(254)),
  }), value => ({
    ...(value.targetKind === null && value.targetId !== null && { targetKind: "required" as const }),
    ...(value.targetId === null && value.targetKind !== null && { targetId: "required" as const }),
    ...(value.startsAt !== null && value.endsAt !== null && Date.parse(value.endsAt as string) <= Date.parse(value.startsAt as string)
      && { endsAt: "invalid" as const }),
    ...(String(value.slot).startsWith("help-") && value.contact === null && { contact: "required" as const }),
  })),
  topic: shape({
    position, icon: required(matching(/^(?=.{1,40}$)[a-z]+(?:-[a-z]+)*$/)),
    title: required(bothLanguages(120)), text: pair(500),
  }),
  article: shape({
    topicId: required(slug), position, title: required(bothLanguages(160)), body: required(bothLanguages(8000, true)),
  }),
} satisfies Record<string, Rule>;

export type ContentKind = keyof typeof rules;
const letters: Record<ContentKind, string> = { content: "n", topic: "h", article: "a" };
const words = ["eyebrow", "title", "text", "button", "body"];
const may = (staff: Staff) => staffPermits(staff.granted, "staff.content.write");

export async function readContent(staff: Staff, kind: ContentKind): Promise<Result<{ rows: Fields[]; history: unknown[] }>> {
  if (!may(staff)) return refuse("denied");
  return call(staff.query, "SELECT souqak.read_content($1) AS answer", [kind],
    answer => ({ rows: (answer.rows as Fields[]).map(fromColumns), history: lines(answer.history) }));
}

/** The whole form. `revision` "0" makes a new row under `id`. It stays hidden until it is published. */
export async function saveContent(staff: Staff, kind: ContentKind, id: unknown, revision: unknown, input: unknown):
  Promise<Result<Fields>> {
  if (!may(staff)) return refuse("denied");
  if (!isId(id)) return refuse("missing");
  if (!isRevision(revision)) return invalid({ revision: revision === undefined ? "required" : "invalid" });
  const checked = check(rules[kind], input, kind);
  if ("errors" in checked) return invalid(checked.errors);
  return call(staff.query, "SELECT souqak.save_content($1,$2,$3::bigint,$4::jsonb) AS answer",
    [kind, id, revision, JSON.stringify(toColumns(split(checked.value, ...words)))],
    answer => fromColumns(answer.row as Fields));
}

export async function addContent(staff: Staff, kind: ContentKind, key: unknown, input: unknown): Promise<Result<Fields>> {
  if (!may(staff)) return refuse("denied");
  if (!isKey(key)) return invalid({ key: key === undefined ? "required" : "invalid" });
  return saveContent(staff, kind, `${letters[kind]}-${key}`, "0", input);
}

export async function stepContent(staff: Staff, kind: ContentKind, id: unknown, step: unknown, revision: unknown):
  Promise<Result<Fields | null>> {
  if (step !== "publish" && step !== "unpublish" && step !== "delete") return invalid({ action: "invalid" });
  if (!may(staff)) return refuse("denied");
  if (!isId(id)) return refuse("missing");
  if (!isRevision(revision)) return invalid({ revision: revision === undefined ? "required" : "invalid" });
  return call(staff.query, "SELECT souqak.step_content($1,$2,$3::bigint,$4) AS answer", [kind, id, revision, step],
    answer => answer.row ? fromColumns(answer.row as Fields) : null);
}

// ---------------------------------------------------------------- What everybody may see

/** The items by slot, in order. Product cards are the public ones of this moment. An item that shows a store
 * is left out until store pages are open. */
export async function publicHome(guest: Query): Promise<Result<Fields>> {
  const found = await call(guest, "SELECT souqak.public_home() AS answer", [], answer => answer.items as Fields[]);
  if (!found.ok) return found;
  const items = found.value.filter(item => item.store === null || isOpen("stores"));
  const cards = await productCards(guest, [...new Set(items.flatMap(item => item.products as string[]))]);
  const bySlug = new Map(cards.map(card => [card.slug, card]));
  const slotted: Record<string, Fields[]> = {};
  for (const { slot, ...item } of items) {
    const store = item.store as Fields | null;
    (slotted[slot as string] ??= []).push({
      ...item, eyebrow: shown(item.eyebrow), title: shown(item.title), text: shown(item.text), button: shown(item.button),
      endsAt: utc(item.endsAt), store: store && { ...store, name: shown(store.name), description: shown(store.description) },
      products: (item.products as string[]).flatMap(slug => bySlug.get(slug) ?? []),
    });
  }
  return { ok: true, value: { slots: slotted } };
}

export function publicHelp(guest: Query): Promise<Result<Fields>> {
  return call(guest, "SELECT souqak.public_help() AS answer", [], ({ topics, contacts }) => ({
    topics: (topics as Fields[]).map(topic => ({ ...topic, text: shown(topic.text) })),
    contacts: (contacts as Fields[]).map(contact => ({ ...contact, hours: shown(contact.hours) })),
  }));
}

/** The articles of one topic, or a search through all of them. */
export function publicArticles(guest: Query, topic: string | null, searched: string | null): Promise<Result<unknown>> {
  return call(guest, "SELECT souqak.public_articles($1,$2) AS answer", [topic, searched], answer => answer.articles);
}

// ---------------------------------------------------------------- Requests

const lists: Record<string, ContentKind> = { items: "content", topics: "topic", articles: "article" };

/** /api/staff/content/items, /topics and /articles, each with /{id}. */
export function createStaffContent(resolve: Who["staff"], origin: string) {
  return (request: Request, path: readonly string[] = []): Promise<Response> => {
    const [area = "", id, ...rest] = path;
    const kind = Object.hasOwn(lists, area) ? lists[area] : undefined;
    if (!kind || rest.length) return Promise.resolve(refuseRequest(404, "missing"));
    const refused = (input: Fields, ...known: string[]) => {
      const errors = unexpected(input, ...known);
      return errors && send(invalid(errors));
    };
    return receive(request, origin, id === undefined ? ["GET", "POST"] : ["POST"],
      () => resolve(request.headers), async (staff, input) => {
        if (!input) return new URL(request.url).search ? refuseRequest(400, "invalid") : send(await readContent(staff, kind));
        if (id === undefined)
          return refused(input, "key", kind) ?? send(await addContent(staff, kind, input.key, input[kind]), 201);
        if (input.action === "edit")
          return refused(input, "action", "revision", kind)
            ?? send(await saveContent(staff, kind, id, input.revision, input[kind]));
        return refused(input, "action", "revision") ?? send(await stepContent(staff, kind, id, input.action, input.revision));
      });
  };
}

/** /api/content/home, /help (topics and contacts), /help/{topic} and /search?q=. */
export function createPublicContent(guest: Query, origin: string) {
  return (request: Request, path: readonly string[] = []): Promise<Response> => receive(request, origin, ["GET"],
    async () => guest, async () => {
      const [area, id, ...rest] = path;
      const search = searchOf(request, ...(area === "search" ? ["q"] : []));
      if (!search) return refuseRequest(400, "invalid");
      if (rest.length || (id !== undefined && (area !== "help" || !isId(id)))) return refuseRequest(404, "missing");
      if (area === "home") return send(await publicHome(guest));
      if (area === "help") return send(id === undefined ? await publicHelp(guest) : await publicArticles(guest, id, null));
      if (area !== "search") return refuseRequest(404, "missing");
      const searched = search.q?.trim() ?? "";
      return searched && searched.length <= 100 ? send(await publicArticles(guest, null, searched))
        : send(invalid({ q: searched ? "too_long" : "required" }));
    });
}
