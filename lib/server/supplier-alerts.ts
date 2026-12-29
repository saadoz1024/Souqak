// What the supplier's alerts need besides lib/server/notifications.ts. Server only. Nothing here marks an alert as read.
import type { Text } from "../catalog.ts";
import { readSellerOrder } from "./fulfilment.ts";
import { listNotices, openNotice, type CanSee, type Notice } from "./notifications.ts";
import { readQuote } from "./quotes.ts";
import { app, type Business, type Member } from "./request.ts";

export type AlertsDoor =
  | { kind: "closed" | "failed" | "signed_out" | "denied" }
  | { kind: "choose"; stores: { id: string; name: Text }[] }
  | { kind: "open"; member: Member; business: Business };

/** Whether this is a supplier's store. The app is not told the kind of a store, so the names of the rights that the person
 * holds there say it. This only identifies the kind of store and grants nothing: which alerts a person sees, counts and opens
 * is decided by the notification service, for each alert by its own right. */
export const isSupplier = ({ active, permissions }: Business) => active && permissions.some(name => name.startsWith("supplier."));

/** Who is here, and for which of their supplier stores. openSupplier() asks for one right, and the alerts have none of their own. */
export async function openAlerts(headers: Headers, asked: string): Promise<AlertsDoor> {
  try {
    const running = await app();
    if (!running) return { kind: "closed" };
    const businesses = await running.who.businesses(headers);
    if (!businesses) return { kind: "signed_out" };
    const mine = businesses.filter(isSupplier);
    if (!asked && mine.length > 1) return { kind: "choose", stores: mine.map(({ id, name }) => ({ id, name })) };
    const business = asked ? mine.find(({ id }) => id === asked) : mine[0];
    if (!business) return { kind: "denied" };
    const member = await running.who.member(headers, business.id);
    return member ? { kind: "open", member, business } : { kind: "signed_out" };
  } catch (error) {
    console.error("The supplier's alerts could not be opened:", (error as { code?: unknown } | null)?.code ?? "without a code");
    return { kind: "failed" };
  }
}

/** An alert of this bell that is not on the page that is shown, or null. The same as findNotice() of the vendor's page,
 * which that page keeps to itself. */
export async function findAlert(member: Member, id: string): Promise<Notice | null | "failed"> {
  // Answers `missing` for an alert of somebody else, so only an own one is looked for.
  const own = await listNotices(member, { before: id, size: "1" });
  if (!own.ok) return own.code === "missing" ? null : "failed";
  let before: string | null = null;
  do {
    const found = await listNotices(member, { size: "50", ...(before && { before }) });
    if (!found.ok) return "failed";
    const alert = found.value.items.find(item => item.id === id);
    if (alert) return alert;
    before = found.value.next;
  } while (before);
  return null;
}

function seen(result: { ok: boolean; code?: string }) {
  if (!result.ok && (result.code === "unavailable" || result.code === "unconfirmed")) throw Error("A subject could not be checked");
  return result.ok;
}
/** Only what has a page of the supplier to open. The checks of notifications.ts read a vendor's order, not a supplier's. */
const canSee = (member: Member): CanSee => ({
  order: async (_, id) => seen(await readSellerOrder(member, "supplier", id)),
  async quote(_, id) {
    const found = await readQuote(member, "supplier", id);
    return seen(found) && found.ok && found.value.quote !== null;
  },
});

/** Where an alert leads: null when that has no page here or is gone, "failed" when nobody could tell. */
export async function subjectOf(member: Member, id: string): Promise<{ type: "order" | "quote"; id: string } | null | "failed"> {
  try {
    const found = await openNotice(member, id, canSee(member));
    if (found.ok) return found.value as { type: "order" | "quote"; id: string };
    return found.code === "unavailable" || found.code === "unconfirmed" ? "failed" : null;
  } catch {
    return "failed";
  }
}
