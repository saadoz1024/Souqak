import type { Command, Result } from "./contract";
import type {
  DiscoveryRead,
  FactoryDirectory,
  StoreComparison,
} from "../../lib/demo-discovery-contract";
import type {
  DemoArea,
  DemoHome,
  DemoPeriod,
  DemoRead,
  FactorySpecificationRead,
  SupplierDirectory,
} from "../../lib/demo-contract";
let opening: Promise<void> | undefined;
let deadline = 0;
let generation = 0;
let blocked = false;
let instance: string | undefined;
let returning = false;
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | undefined;

export const sessionState = () =>
  blocked ? "blocked" : returning ? "checking" : "active";

function invalidate() {
  if (blocked) return;
  blocked = true;
  instance = undefined;
  returning = false;
  generation++;
  clearTimeout(timer);
  opening = undefined;
  deadline = 0;
  listeners.forEach((notify) => notify());
}

// Only the recovery button may leave the blocked state. Remounting the
// screen starts its normal read. No prior command is retained or replayed.
export function restartSession() {
  if (!blocked) return;
  blocked = false;
  listeners.forEach((notify) => notify());
}

function schedule() {
  clearTimeout(timer);
  if (deadline && listeners.size) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) invalidate();
    else timer = setTimeout(invalidate, remaining);
  }
}

function lifetime(response: Response, started: number) {
  const remaining = Number(response.headers.get("X-Session-Remaining-Ms"));
  const current = response.headers.get("X-Session-Instance");
  if (
    response.status !== 204 ||
    !current ||
    !/^[a-f0-9]{32}$/.test(current) ||
    (instance !== undefined && instance !== current) ||
    !Number.isSafeInteger(remaining) ||
    remaining <= 0 ||
    remaining > 4 * 60 * 60 * 1000
  ) {
    invalidate();
    return;
  }
  // Include network time in the budget. Passive checks never extend it.
  instance = current;
  deadline = Math.min(deadline || Infinity, started + remaining);
  schedule();
}

let checking: AbortController | undefined;
async function recheck(onReturn = false) {
  if (!deadline || blocked) return;
  if (checking && !onReturn) return;
  const started = Date.now();
  if (started >= deadline) return invalidate();
  checking?.abort();
  const request = new AbortController();
  checking = request;
  if (onReturn) {
    returning = true;
    listeners.forEach((notify) => notify());
  }
  const issued = generation;
  try {
    const response = await fetch("/api/dashboard/session", {
      cache: "no-store",
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(8000)]),
    });
    if (issued === generation && checking === request) {
      lifetime(response, started);
      if (!blocked && onReturn)
        window.dispatchEvent(new Event("souqak-session-returned"));
    }
  } catch {
    if (issued === generation && checking === request) invalidate();
  } finally {
    if (checking === request) {
      checking = undefined;
      if (returning) {
        returning = false;
        listeners.forEach((notify) => notify());
      }
    }
  }
}

export function watchSession(notify: () => void) {
  listeners.add(notify);
  schedule();
  const returned = () => {
    if (!document.hidden) void recheck(true);
  };
  const restored = (event: PageTransitionEvent) => {
    if (event.persisted) void recheck(true);
  };
  const poll = window.setInterval(() => {
    if (!document.hidden) void recheck();
  }, 60_000);
  document.addEventListener("visibilitychange", returned);
  window.addEventListener("pageshow", restored);
  window.addEventListener("focus", returned);
  return () => {
    listeners.delete(notify);
    if (!listeners.size) clearTimeout(timer);
    window.clearInterval(poll);
    document.removeEventListener("visibilitychange", returned);
    window.removeEventListener("pageshow", restored);
    window.removeEventListener("focus", returned);
  };
}

async function open() {
  const started = Date.now();
  const response = await fetch("/api/dashboard/session", {
    method: "POST",
    cache: "no-store",
  });
  lifetime(response, started);
}

// Serialize first visits from tabs sharing the same browser cookie jar.
async function start() {
  if (navigator.locks)
    await navigator.locks.request("souqak-dashboard-start", open);
  else await open();
}
function ready() {
  opening ??= start().catch((error) => {
    opening = undefined;
    throw error;
  });
  return opening;
}
function send(command: Command, signal?: AbortSignal) {
  const headers = new Headers({ "Content-Type": "application/json" });
  if (
    instance &&
    (command.action === "vendor.catalog.publish" ||
      command.action === "supplier.factories.read")
  )
    headers.set("X-Session-Instance", instance);
  return fetch("/api/dashboard", {
    method: "POST",
    headers,
    body: JSON.stringify(command),
    cache: "no-store",
    signal,
  });
}

async function request(
  command: Command | DemoRead,
  signal?: AbortSignal,
): Promise<unknown> {
  if (blocked) return null;
  const issued = generation;
  const valid = () => {
    if (issued !== generation || blocked) return false;
    if (Date.now() < deadline) return true;
    invalidate();
    return false;
  };
  if (signal?.aborted) {
    // An abandoned read need not open a session, but an existing one can expire.
    if (deadline) valid();
    return null;
  }
  let result: Result;
  try {
    await ready();
    if (!valid() || signal?.aborted) return null;
    const response = await send(command, signal);
    const active = valid();
    if (signal?.aborted) {
      // Fetch can deliver a reply despite abort. Discard it before it can
      // affect the session or expose the payload.
      void response.body?.cancel().catch(() => {});
      return null;
    }
    if (!active) {
      // Finish the prior request without interpreting a late reply.
      await response.arrayBuffer().catch(() => {});
      return null;
    }
    if (response.status === 403) {
      invalidate();
      // Preserve the parent permission check for a refused child. Once the
      // session is lost, even a late successful parent reply must be discarded.
      const parent =
        command.action === "factory.attachment.read"
          ? "factory.request.read"
          : command.action === "supplier.document.read"
            ? "supplier.order.read"
            : null;
      if (parent && "parentId" in command && command.parentId)
        await send({ action: parent, id: command.parentId }).catch(() => null);
      return null;
    }
    if (response.status === 404) return null;
    if (!response.ok) throw new Error("Dashboard unavailable");
    result = await response.json();
    if (!valid() || signal?.aborted) return null;
  } catch (error) {
    if (!signal?.aborted) throw error;
    if (deadline) valid();
    return null;
  }
  if (
    command.action === "vendor.catalog.publish" &&
    "id" in command &&
    command.id &&
    result?.id === command.id &&
    result.published === true
  ) {
    // Announce invalidation only. Each tab refetches its own authorized view.
    if (typeof BroadcastChannel !== "undefined") {
      const channel = new BroadcastChannel("souqak-catalog");
      channel.postMessage("refresh");
      channel.close();
    }
  }
  return result;
}

export function run(
  command: Command,
  signal?: AbortSignal,
): Promise<Result | null> {
  // Cancellation is opt-in for the two Factory reads. Writes must still
  // report the outcome of a command the server may already have processed.
  const cancellable =
    command.action === "factory.request.read" ||
    command.action === "factory.attachment.read";
  return request(command, cancellable ? signal : undefined) as Promise<
    Result | null
  >;
}

function canonicalDay(date: unknown): date is string {
  return (
    typeof date === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    Number.isFinite(Date.parse(date)) &&
    new Date(date).toISOString().slice(0, 10) === date
  );
}

export async function readFactorySpecifications(id: string, signal: AbortSignal) {
  const data = (await request({ action: "factory.request.specifications.read", id }, signal)) as FactorySpecificationRead | null;
  return data?.requestId === id && canonicalDay(data.date) ? data : null;
}

const day = 86_400_000;

function homeDates({ asOf, series, tabs, period }: DemoHome) {
  if (
    !canonicalDay(asOf) ||
    !series.length ||
    (period !== "all" && series.length !== Number(period.slice(0, -1)))
  )
    return false;
  const start = Date.parse(asOf) - (series.length - 1) * day;
  return (
    series.every(
      (point, i) =>
        canonicalDay(point?.date) &&
        Date.parse(point.date) === start + i * day &&
        Number.isSafeInteger(point.value) &&
        point.value >= 0,
    ) &&
    tabs.every((tab) =>
      tab.items.every(
        (item) =>
          canonicalDay(item?.date) &&
          item.date >= series[0].date &&
          item.date <= asOf,
      ),
    )
  );
}

export async function readHome(area: DemoArea, period: DemoPeriod) {
  const command: DemoRead = { action: `${area}.home.read`, period };
  const data = (await request(command)) as DemoHome | null;
  if (data === null) return null;
  if (
    data?.illustrative !== true ||
    data.area !== area ||
    data.period !== period ||
    !Array.isArray(data.kpis) ||
    !Array.isArray(data.series) ||
    !Array.isArray(data.tabs) ||
    !data.tabs.every(
      (t) => t && Array.isArray(t.items) && t.label?.ar && t.label.en,
    ) ||
    !homeDates(data) ||
    !data.kpis.every(
      (k) => k?.label?.ar && k.label.en && Number.isFinite(k.value),
    )
  ) {
    throw new Error("Dashboard response unavailable");
  }
  return data;
}

export async function readSuppliers(): Promise<SupplierDirectory | null> {
  const data = (await request({
    action: "vendor.suppliers.read",
  })) as SupplierDirectory | null;
  if (data === null) return null;
  if (
    data?.illustrative !== true ||
    !Array.isArray(data.items) ||
    !data.items.every(
      (p) => p?.name?.ar && p.name.en && Array.isArray(p.products),
    )
  ) {
    throw new Error("Supplier directory unavailable");
  }
  return data;
}

export async function readFactories(): Promise<FactoryDirectory | null> {
  const command: DiscoveryRead = { action: "supplier.factories.read" };
  const data = (await request(command)) as FactoryDirectory | null;
  if (data === null) return null;
  if (
    data?.illustrative !== true ||
    !Array.isArray(data.items) ||
    !data.items.every(
      (p) =>
        p?.name?.ar &&
        p.name.en &&
        p.city?.ar &&
        p.city.en &&
        Array.isArray(p.products) &&
        Array.isArray(p.capabilities) &&
        Number.isFinite(p.minimumUnits) &&
        Number.isFinite(p.leadDays),
    )
  ) {
    throw new Error("Factory directory unavailable");
  }
  return data;
}

function comparisonWindow({ from, asOf, period }: StoreComparison) {
  if (!canonicalDay(from) || !canonicalDay(asOf) || from > asOf) return false;
  if (period === "all") return from === "2026-08-15";
  return (
    Date.parse(asOf) - Date.parse(from) ===
    (Number(period.slice(0, -1)) - 1) * day
  );
}

export async function readComparison(
  period: DemoPeriod,
  expectedDay: string,
): Promise<StoreComparison | null> {
  const command: DiscoveryRead = { action: "investor.compare.read", period };
  const data = (await request(command)) as StoreComparison | null;
  if (data === null) return null;
  if (
    data?.illustrative !== true ||
    data.period !== period ||
    data.source !== "synthetic-order-samples" ||
    data.asOf !== expectedDay ||
    !comparisonWindow(data) ||
    !Array.isArray(data.items) ||
    new Set(data.items.map((store) => store?.id)).size !== data.items.length ||
    !data.items.every(
      (store) =>
        typeof store?.id === "string" &&
        store.id.length > 0 &&
        store?.name?.ar &&
        store.name.en &&
        typeof store.available === "boolean" &&
        [
          store.orderCount,
          store.totalHalalas,
          store.averageOrderHalalas,
          store.activeDays,
        ].every(
          (n) =>
            n === null ||
            (store.available && Number.isSafeInteger(n) && n >= 0),
        ),
    )
  ) {
    throw new Error("Comparison unavailable");
  }
  return data;
}
