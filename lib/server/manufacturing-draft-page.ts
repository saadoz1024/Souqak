// What the page of the manufacturing draft asks besides the draft itself. Server only.
import { isDraftId, type DraftFactory } from "../supplier-manufacturing-draft.ts";
import { openSupplierFactories } from "./directories.ts";
import type { Business } from "./request.ts";
import { failed, refuse, stop } from "./route.ts";

export { isDraftId };
/** The page saves, so it needs both. The database checks each once more. */
export const draftRights = ["supplier.manufacturing.read", "supplier.manufacturing.write"] as const;
export const mayDraft = (business: Business | undefined) => !!business?.active && draftRights.every(right => business.permissions.includes(right));

/** GET: whether an open page may stay open. It says nothing about any draft. With `?factory=`, for a new draft that began with one,
 * the right to see the factories counts too. "Open" is said only when that right was read: a failed read is 503, which takes nothing
 * away from an open page and confirms nothing for a save. A factory that closed meanwhile leaves the right as it was. */
export function createDraftAccess(businesses: (headers: Headers) => Promise<readonly Business[] | null>, origin: string, find = factoryForDraft) {
  return async function access(request: Request, store: string): Promise<Response> {
    const stopped = stop(request, origin, ["GET"]);
    if (stopped) return stopped;
    try {
      const mine = await businesses(request.headers);
      if (!mine) return refuse(401, "signed_out");
      if (!mayDraft(mine.find(({ id }) => id === store))) return refuse(403, "denied");
      const factory = new URL(request.url).searchParams.get("factory");
      const found = factory && await find(request.headers, store, factory);
      if (found === "denied") return refuse(403, "denied");
      if (found === "failed") return refuse(503, "unavailable");
      return Response.json({ result: { open: true } }, { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
      return failed(error);
    }
  };
}

/** SUP-016 owns this check: the factory in the address, as the directory shows it to this store today. It books and sends nothing.
 * "unavailable" also stands for an id that never existed. */
export async function factoryForDraft(headers: Headers, store: string, id: string): Promise<DraftFactory | "unavailable" | "denied" | "failed"> {
  const door = await openSupplierFactories(headers, store);
  if (door.kind !== "open") return door.kind === "failed" || door.kind === "closed" ? "failed" : "denied";
  // The memberships were read again just now: a right that was withdrawn since the page opened its door counts.
  if (!mayDraft(door.store)) return "denied";
  const found = door.items.find(factory => factory.id === id);
  return found ? { id: found.id, name: found.name, city: found.city, leadDays: found.leadDays, minimumUnits: found.minimumUnits } : "unavailable";
}
