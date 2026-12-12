import type { Command, Result } from "./contract";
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
    if (issued === generation && checking === request)
      lifetime(response, started);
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
function send(command: Command) {
  const headers = new Headers({ "Content-Type": "application/json" });
  if (command.action === "vendor.catalog.publish" && instance)
    headers.set("X-Session-Instance", instance);
  return fetch("/api/dashboard", {
    method: "POST",
    headers,
    body: JSON.stringify(command),
    cache: "no-store",
  });
}

export async function run(command: Command): Promise<Result | null> {
  if (blocked) return null;
  const issued = generation;
  const valid = () => {
    if (issued !== generation || blocked) return false;
    if (Date.now() < deadline) return true;
    invalidate();
    return false;
  };
  await ready();
  if (!valid()) return null;
  const response = await send(command);
  if (!valid()) {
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
    if (parent && command.parentId)
      await send({ action: parent, id: command.parentId }).catch(() => null);
    return null;
  }
  if (response.status === 404) return null;
  if (!response.ok) throw new Error("Dashboard unavailable");
  const result: Result = await response.json();
  if (!valid()) return null;
  if (
    command.action === "vendor.catalog.publish" &&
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
