import type { Command, Result } from "./contract";
let opening: Promise<void> | undefined;

async function open() {
  const response = await fetch("/api/dashboard/session", {
    method: "POST",
    cache: "no-store",
  });
  if (!response.ok) throw new Error("Session unavailable");
}

// Serialize first visits from tabs sharing the same browser cookie jar.
async function start() {
  if (navigator.locks) await navigator.locks.request("souqak-dashboard-start", open);
  else await open();
}
export function ready() {
  opening ??= start().catch((error) => {
    opening = undefined;
    throw error;
  });
  return opening;
}
export async function run(command: Command): Promise<Result | null> {
  await ready();
  const response = await fetch("/api/dashboard", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(command),
    cache: "no-store",
  });
  if (response.status === 403 || response.status === 404) return null;
  if (!response.ok) throw new Error("Dashboard unavailable");
  const result: Result = await response.json();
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
