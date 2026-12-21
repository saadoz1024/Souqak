import "server-only";
import {
  appearances,
  includes,
  sections,
  themes,
  type AppearanceState,
  type Layout,
  type Store,
  type Storefront,
} from "../appearance";
import { publicCatalog } from "../catalog";
import { entries } from "../data";
import {
  localAppearanceSession,
  localAppearanceWriteSession,
} from "../dashboard-server";

const products = publicCatalog(entries);
const shops: Record<Store, Storefront> = {
  living: {
    id: "living",
    name: { ar: "ركن المفروشات", en: "Living Corner" },
    about: {
      ar: "اختيارات يومية لبيت مريح، من زاوية القراءة إلى أساسيات العناية بالمنزل.",
      en: "Everyday finds for a comfortable home, from the reading corner to home care.",
    },
    products: products.filter(
      (item) =>
        item.store === "living" && ["chair", "vacuum"].includes(item.slug),
    ),
  },
  market: {
    id: "market",
    name: { ar: "سوق واو", en: "Wow Market" },
    about: {
      ar: "منتجات مختارة للمطبخ والمائدة.",
      en: "A selection of staples for the kitchen and table.",
    },
    products: products.filter(
      (item) =>
        item.store === "market" &&
        ["produce", "dairy", "frozen"].includes(item.slug),
    ),
  },
};

const headings: Record<Store, Layout["heading"]> = {
  living: { ar: "تفاصيل تجعل البيت أريح", en: "Make yourself at home" },
  market: { ar: "اختيارات طازجة كل يوم", en: "Fresh finds for every day" },
};

export function appearanceSource(store: Store): Storefront {
  return shops[store];
}

type Permission = "read" | "save" | "publish" | "restore";
type Version = { number: number; layout: Layout };
type RecordState = {
  owner: symbol;
  revision: number;
  draft: Layout;
  published: Version;
  previous: Version | null;
  nextVersion: number;
};
type Demo = {
  actor: symbol;
  grants: Record<Store, ReadonlySet<Permission>>;
  stores: Record<Store, RecordState>;
};
type Session = NonNullable<ReturnType<typeof localAppearanceSession>>;
const runtime = globalThis as typeof globalThis & {
  souqakLocalAppearances?: WeakMap<Session["fixture"], Demo>;
};
// The dashboard registry owns expiry and eviction. Weak keys keep appearance
// state bounded by the lifetime of the server-issued dashboard session.
const demos = (runtime.souqakLocalAppearances ??= new WeakMap());

function initialStore(id: Store, owner: symbol): RecordState {
  const layout: Layout = {
    heading: headings[id],
    theme: id === "living" ? "signature" : "grove",
    sections: sections.map((section) => ({ id: section, visible: true })),
    products: shops[id].products.map((item) => item.slug),
  };
  return {
    owner,
    revision: 0,
    draft: layout,
    published: { number: 1, layout },
    previous: null,
    nextVersion: 2,
  };
}

function demo(session: Session) {
  const existing = demos.get(session.fixture);
  if (existing) return existing;
  const actor = Symbol();
  const created: Demo = {
    actor,
    grants: {
      living: new Set(["read", "save", "publish", "restore"]),
      market: new Set(["read", "save"]),
    },
    stores: {
      living: initialStore("living", actor),
      market: initialStore("market", actor),
    },
  };
  demos.set(session.fixture, created);
  return created;
}

function authorized(current: Demo, store: Store, permission: Permission) {
  const state = current.stores[store];
  return state.owner === current.actor && current.grants[store].has(permission);
}

function editorState(current: Demo, store: Store): AppearanceState {
  const { revision, draft, published, previous } = current.stores[store];
  return {
    revision,
    draft,
    published: published.layout,
    publishedVersion: published.number,
    previousVersion: previous?.number ?? null,
    canPublish: authorized(current, store, "publish"),
  };
}

export function readAppearance(headers: Pick<Headers, "get">, store: Store) {
  const session = localAppearanceSession(headers);
  if (!session) return null;
  const current = demo(session);
  if (!authorized(current, store, "read")) return null;
  return {
    state: editorState(current, store),
    instance: session.instance,
    shop: shops[store],
    stores: appearances
      .filter((id) => authorized(current, id, "read"))
      .map((id) => ({ id, name: shops[id].name })),
  };
}

export function readPublishedAppearance(
  headers: Pick<Headers, "get">,
  store: Store,
) {
  const session = localAppearanceSession(headers);
  if (!session) return null;
  const current = demo(session);
  if (!authorized(current, store, "read")) return null;
  const { published } = current.stores[store];
  return {
    shop: shops[store],
    layout: published.layout,
    version: published.number,
  };
}

function object(value: unknown): value is Record<string, unknown> {
  return (
    value !== null &&
    typeof value === "object" &&
    Object.getPrototypeOf(value) === Object.prototype
  );
}

export function shape(
  value: unknown,
  keys: readonly string[],
): value is Record<string, unknown> {
  return (
    object(value) &&
    Object.keys(value).length === keys.length &&
    keys.every((key) => Object.hasOwn(value, key))
  );
}

function heading(value: unknown) {
  if (
    typeof value !== "string" ||
    value.length > 80 ||
    /[<>\p{Cc}\p{Bidi_Control}]/u.test(value)
  )
    return null;
  return value.trim() || null;
}

export function validateLayout(value: unknown, store: Store): Layout | null {
  if (
    !shape(value, ["theme", "heading", "sections", "products"]) ||
    !includes(themes, value.theme) ||
    !shape(value.heading, ["ar", "en"]) ||
    !Array.isArray(value.sections) ||
    value.sections.length !== sections.length ||
    !Array.isArray(value.products) ||
    value.products.length > shops[store].products.length
  )
    return null;
  const ar = heading(value.heading.ar);
  const en = heading(value.heading.en);
  if (!ar || !en) return null;
  const order: Layout["sections"] = [];
  for (const item of value.sections) {
    if (
      !shape(item, ["id", "visible"]) ||
      !includes(sections, item.id) ||
      typeof item.visible !== "boolean" ||
      order.some((section) => section.id === item.id)
    )
      return null;
    order.push({ id: item.id, visible: item.visible });
  }
  const selection: string[] = [];
  for (const slug of value.products) {
    if (
      typeof slug !== "string" ||
      selection.includes(slug) ||
      !shops[store].products.some((item) => item.slug === slug)
    )
      return null;
    selection.push(slug);
  }
  return {
    theme: value.theme,
    heading: { ar, en },
    sections: order,
    products: selection,
  };
}

export async function readCommand(request: Request): Promise<unknown> {
  const reader = request.body?.getReader();
  if (!reader) return null;
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let raw = "";
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 4096) {
        void reader.cancel().catch(() => {});
        return null;
      }
      raw += decoder.decode(value, { stream: true });
    }
    return JSON.parse(raw + decoder.decode());
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

const headers = { "Cache-Control": "no-store" };
const refused = (status: number) =>
  Response.json({ error: "unavailable" }, { status, headers });

export async function commandAppearance(request: Request, id: string) {
  const session = localAppearanceWriteSession(request);
  if (!session) return refused(403);
  if (!includes(appearances, id)) return refused(404);
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json")
    return refused(415);

  const input = await readCommand(request);
  if (
    !object(input) ||
    !includes(["save", "publish", "restore"] as const, input.action) ||
    !shape(
      input,
      input.action === "save"
        ? ["action", "revision", "draft"]
        : ["action", "revision"],
    ) ||
    !Number.isSafeInteger(input.revision)
  )
    return refused(400);

  if (localAppearanceWriteSession(request)?.fixture !== session.fixture)
    return refused(403);
  const current = demo(session);
  if (!authorized(current, id, input.action)) return refused(403);
  const state = current.stores[id];
  if (input.revision !== state.revision) return refused(409);

  if (input.action === "save") {
    const layout = validateLayout(input.draft, id);
    if (!layout) return refused(400);
    state.draft = layout;
  } else if (input.action === "publish") {
    if (JSON.stringify(state.draft) === JSON.stringify(state.published.layout))
      return refused(409);
    state.previous = state.published;
    state.published = { number: state.nextVersion++, layout: state.draft };
  } else {
    if (!state.previous) return refused(409);
    state.published = state.previous;
    state.previous = null;
  }
  state.revision++;
  return Response.json(editorState(current, id), { headers });
}

export function getAppearance(request: Request, id: string) {
  const origin = request.headers.get("origin");
  if (
    request.method !== "GET" ||
    new URL(request.url).search ||
    (origin !== null && origin !== process.env.SOUQAK_DASHBOARD_ORIGIN)
  )
    return refused(403);
  if (!includes(appearances, id)) return refused(404);
  const result = readAppearance(request.headers, id);
  return result ? Response.json(result.state, { headers }) : refused(403);
}
