import { createHash, randomBytes } from "node:crypto";
import type { createCatalogReader } from "./server/catalog-connection.ts";
import { priceRange } from "./filters.ts";
import type { Entry } from "./catalog.ts";
import { publicSelection } from "./server/spec-search.ts";
import type { Selection } from "./spec-filters.ts";
import { entries } from "./data.ts";
import { queryCatalog } from "./public-catalog.ts";
import { investorWatchlist } from "./demo-investor.ts";
import {
  comparisonMetrics, comparisonReportFilename, comparisonReportRevisionHeader,
  type StoreComparison,
} from "./demo-discovery-contract.ts";
import { readJson } from "./server/route.ts";
import {
  createDashboardFixture,
  dashboardAction,
  dashboardProducts,
  type DashboardFixture,
} from "./dashboard-policy.ts";

import {
  readLocalConversationSelection,
  selectLocalConversationScope,
  type LocalConversationAssignment,
} from "./server/local-conversations-authority.ts";
import { localConversationRepliesEnabled, trustedLocalConversationPost } from "./server/local-conversations.ts";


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
type RecordState = {
  fixture: DashboardFixture;
  expires: number;
  origin: string;
  instance: string;
  scope: ReturnType<typeof selectionScope>;
};
const runtime = globalThis as typeof globalThis & {
  souqakLocalDashboards?: Map<string, RecordState>;
  // Set by the authenticated launcher only. Never read this from a request.
  readonly souqakGatedOrigin?: string;
  readonly souqakCatalogRead?: ReturnType<typeof createCatalogReader>["read"];
};
const records = (runtime.souqakLocalDashboards ??= new Map<
  string,
  RecordState
>());

function selectionScope(fixture: DashboardFixture) {
  const { userId, merchantId, membership } = fixture.selection();
  return { membership, values: JSON.stringify([userId, merchantId, membership?.active, membership?.permissions]) };
}

function sessionInstance(record: RecordState) {
  const scope = selectionScope(record.fixture);
  if (scope.membership !== record.scope.membership || scope.values !== record.scope.values) {
    record.scope = scope;
    record.instance = randomBytes(16).toString("hex");
    selectLocalConversationScope(record, record.instance, null);
  }
  return record.instance;
}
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

function localInvestorWatchlist() {
  if (process.env.SOUQAK_LOCAL_INVESTOR_WATCHLIST === "1" && trustedOrigin() &&
      !Object.hasOwn(runtime, "souqakGatedOrigin") && !databaseMode() &&
      process.env.RENDER === undefined && process.env.VERCEL === undefined &&
      process.env.SOUQAK_PREVIEW_MODE === undefined) return investorWatchlist;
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

export function localAppearanceEnabled() {
  return process.env.SOUQAK_LOCAL_APPEARANCE === "1" &&
    !runtime.souqakGatedOrigin && !databaseMode() && !!trustedOrigin();
}

export function localAppearanceSession(input: RequestHeaders) {
  if (!localAppearanceEnabled()) return null;
  const record = lookup(input);
  return record ? { fixture: record.fixture, instance: sessionInstance(record) } : null;
}

export function localAppearanceWriteSession(request: Request) {
  if (request.method !== "POST" || !trustedRequest(request)) return null;
  const session = localAppearanceSession(request.headers);
  return session && request.headers.get("X-Session-Instance") === session.instance ? session : null;
}

function localInvestorDemoRecord(input: RequestHeaders) {
  const origin = process.env.SOUQAK_DASHBOARD_ORIGIN;
  const port = /^http:\/\/127\.0\.0\.1:([1-9]\d{3,4})$/.exec(origin ?? "")?.[1];
  if (!port || Number(port) < 1024 || Number(port) > 65535 ||
      process.env.SOUQAK_LOCAL_INVESTOR_DEMO !== "1" ||
      process.env.RENDER !== undefined || process.env.VERCEL !== undefined ||
      process.env.SOUQAK_PREVIEW_MODE !== undefined ||
      Object.hasOwn(runtime, "souqakGatedOrigin") || databaseMode() ||
      input.get("forwarded") !== null) return null;

  const host = `127.0.0.1:${port}`;
  const expected = {
    origin, "x-forwarded-host": host, "x-forwarded-port": port,
    "x-forwarded-proto": "http", "x-forwarded-for": "127.0.0.1",
  };
  if (input.get("host") !== host || Object.entries(expected).some(([name, value]) => {
    const header = input.get(name);
    return header !== null && header !== value;
    })) return null;

  return lookup(input);
}

export function canViewLocalInvestorDemo(input: RequestHeaders, needsComparison: boolean) {
  const fixture = localInvestorDemoRecord(input)?.fixture;
  return !!fixture?.action({ action: "investor.home.read" }) &&
    (!needsComparison || !!fixture.action({ action: "investor.compare.read" }));
}

export function localInvestorDemoChatSession(input: RequestHeaders) {
  const record = localInvestorDemoRecord(input);
  return record?.fixture.action({ action: "investor.home.read" }) ? record : null;
}

export function checkLocalInvestorDemoChatSession(request: Request) {
  if (request.method !== "GET" || new URL(request.url).search) return denied(404);
  return lifetimeResponse(localInvestorDemoChatSession(request.headers));
}

export function localInvestorDemoWatchlistEnabled() {
  return !!localInvestorWatchlist();
}

function investorComparison(fixture: DashboardFixture, period: string) {
  const data = fixture.action({ action: "investor.compare.read", period });
  return data && "source" in data && data.source === "synthetic-order-samples" ? data : null;
}

function mayExportInvestorComparison(record: RecordState) {
  const membership = record.fixture.selection().membership;
  return process.env.SOUQAK_LOCAL_INVESTOR_COMPARISON_EXPORT === "1" &&
    !process.env.SOUQAK_DATABASE_URL && membership?.active === true &&
    membership.permissions.includes("demo.investor.compare.export");
}

function comparisonRevision(record: RecordState, data: StoreComparison) {
  return createHash("sha256").update(JSON.stringify([sessionInstance(record), data])).digest("hex");
}

export function readLocalInvestorDemoWatchlist(request: Request) {
  if (request.method !== "GET" || !localInvestorDemoWatchlistEnabled()) return denied(404);
  const record = localInvestorDemoRecord(request.headers);
  if (!record) return denied(404);
  const { fixture } = record;
  const query = new URL(request.url).searchParams;
  const period = query.get("period");
  if (query.size !== Number(period !== null)) return denied(404);
  const home = fixture.action({ action: "investor.home.read", period: "all" });
  if (!home || !("tabs" in home)) return denied(404);
  if (period === null) return Response.json(home, { headers });
  const data = investorComparison(fixture, period);
  if (!data) return denied(404);
  const responseHeaders = new Headers(headers);
  if (mayExportInvestorComparison(record)) {
    responseHeaders.set(comparisonReportRevisionHeader, comparisonRevision(record, data));
  }
  return Response.json(data, { headers: responseHeaders });
}

export async function exportLocalInvestorComparison(request: Request) {
  if (request.method !== "POST" || !trustedRequest(request) ||
      !localInvestorDemoRecord(request.headers)) return denied(404);
  const input = await readJson(request, 512);
  if (input instanceof Response) return input;
  const { period, storeIds, revision } = input;
  if (Object.keys(input).length !== 3 || typeof period !== "string" ||
      !Array.isArray(storeIds) || storeIds.length !== 2 ||
      !storeIds.every(id => typeof id === "string" && /^store-[a-z-]+$/.test(id)) ||
      storeIds[0] === storeIds[1] || typeof revision !== "string" || !/^[a-f0-9]{64}$/.test(revision)) {
    return denied(400);
  }

  // Resolve the session and grants after reading the body, since they can change while it arrives.
  const record = localInvestorDemoRecord(request.headers);
  const watchlist = localInvestorWatchlist();
  if (!record || !watchlist || !mayExportInvestorComparison(record)) return denied(404);
  const home = record.fixture.action({ action: "investor.home.read", period: "all" });
  const data = investorComparison(record.fixture, period);
  if (!home || !("tabs" in home) || !data) return denied(404);

  const items = [];
  for (const id of storeIds) {
    const listings = watchlist.listings.filter(listing => listing.id === id);
    const listing = listings[0];
    const store = data.items.find(item => item.id === id);
    if (!store || listings.length !== 1 || listing.visible !== true || listing.consented !== true ||
        !comparisonMetrics.every(metric => listing.reportMetrics?.includes(metric))) return denied(404);
    const { name, available, orderCount, totalHalalas, averageOrderHalalas, activeDays } = store;
    items.push({ id: store.id, name, available, orderCount, totalHalalas, averageOrderHalalas, activeDays });
  }
  if (revision !== comparisonRevision(record, data)) return denied(409);

  const { illustrative, source, from, asOf } = data;
  return Response.json({ illustrative, source, period: data.period, from, asOf, items }, { headers: {
    ...headers,
    "Content-Disposition": `attachment; filename="${comparisonReportFilename}"`,
    "X-Content-Type-Options": "nosniff",
  } });
}

/** Read the current synthetic supplier selection without creating or extending a session. */
export function localSupplierPreviewSession(request: Request) {
  if (process.env.SOUQAK_LOCAL_SUPPLIER_QUOTE_PREVIEW !== "1" ||
      runtime.souqakGatedOrigin || databaseMode() ||
      request.method !== "POST" || !trustedRequest(request)) return null;
  const record = lookup(request.headers);
  if (!record) return null;
  const identity = record.fixture.supplierPreviewIdentity();
  return identity ? Object.freeze({ ...identity, instance: sessionInstance(record), expires: record.expires }) : null;
}

function lifetimeResponse(record: RecordState | null, setCookie?: string) {
  if (!record) return denied();
  const remaining = record.expires - Date.now();
  if (remaining <= 0) return denied();
  const response = new Headers(headers);
  response.set("X-Session-Remaining-Ms", String(Math.min(remaining, ttl * 1000)));
  response.set("X-Session-Instance", sessionInstance(record));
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
  const fixture = createDashboardFixture(draft, localInvestorWatchlist);
  const record = {
    origin,
    fixture,
    scope: selectionScope(fixture),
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
  // With the accounts' database nobody gets samples. Every command here works on invented records only. The local
  // catalogue (databaseMode) is another switch: with it alone the sample dashboards are still drawn.
  if (process.env.SOUQAK_DATABASE_URL) return denied(404);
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
  // cookie before this request began. Bind scoped actions to the confirmed selection.
  const current = lookup(request.headers);
  if (!current || current.fixture !== fixture) return denied();
  if (input && typeof input === "object" && "action" in input) {
    const { action } = input;
    if (action === "vendor.catalog.publish" && databaseMode()) return denied();
    if ((action === "vendor.catalog.publish" || action === "supplier.factories.read") &&
        request.headers.get("X-Session-Instance") !== sessionInstance(current)) return denied();
  }
  const result = dashboardAction(fixture, input);
  if (!result) return denied(404);
  if (!runtime.souqakGatedOrigin && !databaseMode() &&
      "area" in result && result.area === "supplier" && "tabs" in result) {
    const ordersPreview = process.env.SOUQAK_LOCAL_SUPPLIER_ORDERS_PREVIEW === "1";
    const supplierUi = process.env.SOUQAK_LOCAL_SUPPLIER_UI === "1";
    const quoteJourney = supplierUi && process.env.SOUQAK_LOCAL_SUPPLIER_QUOTE_PREVIEW === "1";
    return Response.json({
      ...result,
      ...(ordersPreview && { supplierOrdersPreview: true }),
      ...(quoteJourney && { supplierQuoteJourney: true }),
      ...(supplierUi && { supplierUiDemo: true }),
    }, { headers });
  }
  return Response.json(result, { headers });
}

// Build a request-local source. Both rendering and GET run the same
// duplicate, visibility and field checks before any filtering or counting.
export function catalogSnapshot(input: RequestHeaders) {
  if (databaseMode()) throw new Error("Catalog unavailable");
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

// The marker also reaches workers. A missing capability there must never select demo.
function databaseMode() {
  return process.env.SOUQAK_LOCAL_CATALOG !== undefined || Object.hasOwn(runtime, "souqakCatalogRead");
}

type Snapshot = ReturnType<typeof catalogSnapshot>;

export async function publicSnapshot(input: RequestHeaders): Promise<Snapshot> {
  if (!databaseMode()) return catalogSnapshot(input);
  if (process.env.SOUQAK_LOCAL_CATALOG !== "local" || runtime.souqakGatedOrigin ||
      !trustedHost(input) || !runtime.souqakCatalogRead)
    throw new Error("Catalog unavailable");
  return { ...await runtime.souqakCatalogRead(), expires: undefined };
}

export async function publicPermalinkCatalog(
  input: RequestHeaders,
  storefront?: Snapshot,
) {
  const origin = trustedOrigin();
  // A gated preview cannot be opened in a fresh guest browser.
  if (!origin || runtime.souqakGatedOrigin || !trustedHost(input)) return null;
  const guest = {
    get: (name: string) => name === "host" ? input.get("host") : null,
  };
  const snapshot = storefront && storefront.expires === undefined
    ? storefront
    : await publicSnapshot(guest);
  return { origin, snapshot };
}

function catalogInput(request: Request) {
  if (!trustedRequest(request) || request.method !== "GET") return denied();
  const params = new URL(request.url).searchParams;
  if (params.getAll("q").length > 1) return denied(400);
  if (priceRange(params).invalid)
    return Response.json({ error: "invalid-price" }, { status: 400, headers });
  return params;
}

function catalogResponse(
  snapshot: Snapshot,
  params: URLSearchParams,
  selection: Selection = snapshot.query(params),
) {
  const missing = params.has("product") && selection.count === 0;
  return Response.json(selection, {
    status: missing ? 404 : 200,
    headers: { ...headers, "X-Catalog-Revision": snapshot.revision },
  });
}

export function catalog(request: Request) {
  const params = catalogInput(request);
  if (params instanceof Response) return params;
  if (databaseMode()) return denied(503);
  return catalogResponse(catalogSnapshot(request.headers), params);
}

export async function catalogGet(request: Request) {
  const params = catalogInput(request);
  if (params instanceof Response) return params;
  try {
    const snapshot = await publicSnapshot(request.headers);
    return catalogResponse(snapshot, params, await publicSelection(snapshot, params));
  } catch {
    return denied(503);
  }
}

function confirmedLocalConversationRecord(request: Request) {
  if (!trustedLocalConversationPost(request)) return null;
  const instance = request.headers.get("X-Session-Instance");
  if (!instance || !/^[a-f0-9]{32}$/.test(instance)) return null;
  const record = lookup(request.headers);
  return record && sessionInstance(record) === instance ? record : null;
}

export function readLocalConversationAuthority(request: Request) {
  const record = confirmedLocalConversationRecord(request);
  return record ? readLocalConversationSelection(record) : null;
}

export function usesLocalInvestorConversations(headers: RequestHeaders): boolean {
  if (!localConversationRepliesEnabled()) return false;
  const record = lookup(headers);
  if (!record) return false;
  const instance = sessionInstance(record);
  const selection = readLocalConversationSelection(record);
  return selection?.instance === instance && selection.role === "investor";
}

// The isolated synthetic launcher selects or revokes a scope on an already
// confirmed dashboard session. No route accepts this assignment from a client.
export function selectLocalConversationAuthority(
  request: Request,
  assignment: LocalConversationAssignment | null,
): boolean {
  const record = confirmedLocalConversationRecord(request);
  return record ? selectLocalConversationScope(record, record.instance, assignment) : false;
}
