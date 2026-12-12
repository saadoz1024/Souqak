import { createHash, randomBytes } from "node:crypto";
import type { Entry } from "./catalog.ts";
import { entries } from "./data.ts";
import { queryCatalog } from "./public-catalog.ts";
import {
  createDashboardFixture,
  dashboardAction,
  dashboardProducts,
  type DashboardFixture,
} from "./dashboard-policy.ts";

const draft: Entry = {
  slug: "cup",
  name: { ar: "كوب خزفي أزرق", en: "Blue ceramic mug" },
  description: {
    ar: "خزف مطلي تزيّنه سنابل مرسومة يدويًا.",
    en: "A glazed cup with a hand-painted wheat motif.",
  },
  category: "kitchen",
  brand: "Clay House",
  store: "clay-house",
  priceHalalas: 4500,
  originalHalalas: 4500,
  rating: 0,
  image: "/design/cup.webp",
  activeStore: true,
  published: false,
};

// A single process hosts the isolated demo. Route bundles must share
// this registry, but never a fixture. No session is supplied by a page URL.
type RecordState = { fixture: DashboardFixture; expires: number; origin: string; instance: string };
const runtime = globalThis as typeof globalThis & {
  souqakLocalDashboards?: Map<string, RecordState>;
  // Set by the authenticated launcher only. Never read this from a request.
  readonly souqakGatedOrigin?: string;
};
const records = (runtime.souqakLocalDashboards ??= new Map<
  string,
  RecordState
>());
// Cookies share a host across ports. A second review build needs its own key.
function cookieKey() {
  if (runtime.souqakGatedOrigin) return "__Host-souqak-preview";
  return (
    "souqak-dashboard-preview-" +
    new URL(process.env.SOUQAK_DASHBOARD_ORIGIN!).port
  );
}
const ttl = 4 * 60 * 60;
const headers = { "Cache-Control": "no-store" };
function denied(status = 403) {
  return Response.json({ error: "unavailable" }, { status, headers });
}

type RequestHeaders = Pick<Headers, "get">;
function trustedOrigin() {
  if (runtime.souqakGatedOrigin) return runtime.souqakGatedOrigin;
  const origin = process.env.SOUQAK_DASHBOARD_ORIGIN;
  return origin && /^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(origin) ? origin : null;
}
function trustedHost(input: RequestHeaders) {
  const origin = trustedOrigin();
  return !!origin && input.get("host") === origin.split("://")[1];
}
function trustedRequest(request: Request) {
  if (!trustedHost(request.headers)) return false;
  if (request.method === "GET") return true;
  return (
    request.method === "POST" &&
    request.headers.get("origin") === trustedOrigin() &&
    !new URL(request.url).search
  );
}
function lookup(input: RequestHeaders) {
  if (!trustedHost(input)) return null;
  const key = cookieKey();
  const raw = (input.get("cookie") || "")
    .split(";")
    .map((p) => p.trim())
    .filter((p) => p.startsWith(key + "="));
  if (raw.length !== 1) return null;
  const found = records.get(raw[0].slice(key.length + 1));
  return found && found.origin === trustedOrigin() && found.expires > Date.now() ? found : null;
}

function lifetimeResponse(record: RecordState | null, setCookie?: string) {
  if (!record) return denied();
  const remaining = record.expires - Date.now();
  if (remaining <= 0) return denied();
  const response = new Headers(headers);
  response.set("X-Session-Remaining-Ms", String(Math.min(remaining, ttl * 1000)));
  response.set("X-Session-Instance", record.instance);
  if (setCookie) response.set("Set-Cookie", setCookie);
  return new Response(null, { status: 204, headers: response });
}

export function checkSession(request: Request) {
  const origin = request.headers.get("origin");
  if (request.method !== "GET" || !trustedRequest(request) || new URL(request.url).search ||
      (origin !== null && origin !== trustedOrigin())) return denied();
  return lifetimeResponse(lookup(request.headers));
}

export async function bootstrap(request: Request) {
  const origin = trustedOrigin();
  if (!origin || !trustedRequest(request) || request.method !== "POST") return denied();
  if (request.body !== null && (await request.text()).length > 0)
    return denied(400);
  const existing = lookup(request.headers);
  if (existing) return lifetimeResponse(existing);
  const now = Date.now();
  for (const [id, record] of records)
    if (record.expires <= now) records.delete(id);
  if (records.size >= 256) return denied(503);
  const id = randomBytes(32).toString("hex");
  const record = {
    origin,
    fixture: createDashboardFixture(draft),
    // Correlation only. This value cannot look up or authorize a session.
    instance: randomBytes(16).toString("hex"),
    expires: now + ttl * 1000,
  };
  records.set(id, record);
  return lifetimeResponse(record,
    `${cookieKey()}=${id}; Path=/; Max-Age=${ttl}; HttpOnly; SameSite=Strict` +
    (runtime.souqakGatedOrigin ? "; Secure" : ""));
}

export async function command(request: Request) {
  if (!trustedRequest(request) || request.method !== "POST") return denied();
  const fixture = lookup(request.headers)?.fixture;
  if (!fixture) return denied();
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json")
    return denied(415);
  let input: unknown;
  try {
    input = await request.json();
  } catch {
    return denied(400);
  }
  // Parsing can outlive the session. A second tab may also have replaced the
  // cookie before this request began. Bind publication to the reviewed draft.
  const current = lookup(request.headers);
  if (!current || current.fixture !== fixture) return denied();
  if (input && typeof input === "object" && "action" in input &&
      input.action === "vendor.catalog.publish" &&
      request.headers.get("X-Session-Instance") !== current.instance) return denied();
  const result = dashboardAction(fixture, input);
  return result ? Response.json(result, { headers }) : denied(404);
}

// Build a request-local source. Both rendering and GET run the same
// duplicate, visibility and field checks before any filtering or counting.
export function catalogSnapshot(input: RequestHeaders) {
  const current = lookup(input);
  const additions = dashboardProducts(current?.fixture ?? null).map(
    (product) => ({
      ...product,
      published: true,
      activeStore: true,
    }),
  );
  const records = [...entries, ...additions];
  const all = queryCatalog(records, new URLSearchParams());
  // A revision of public fields only. No session ID, access flags or
  // unpublished rows are sent to coordinate already-open tabs.
  const revision = createHash("sha256")
    .update(JSON.stringify(all.items))
    .digest("hex");
  return {
    revision,
    expires: additions.length ? current?.expires : undefined,
    query: (params: URLSearchParams) =>
      params.size ? queryCatalog(records, params) : all,
  };
}

export function catalog(request: Request) {
  if (!trustedRequest(request) || request.method !== "GET") return denied();
  const params = new URL(request.url).searchParams;
  if (params.getAll("q").length > 1) return denied(400);
  try {
    const snapshot = catalogSnapshot(request.headers);
    const selection = snapshot.query(params);
    const missing = params.has("product") && selection.count === 0;
    return Response.json(selection, {
      status: missing ? 404 : 200,
      headers: { ...headers, "X-Catalog-Revision": snapshot.revision },
    });
  } catch (error) {
    if (error instanceof RangeError)
      return Response.json(
        { error: "invalid-price" },
        { status: 400, headers },
      );
    throw error;
  }
}
