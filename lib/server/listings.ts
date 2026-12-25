// Souqak's approval of products before they are published: the staff side. The switch starts off,
// and the database functions are in the listing review migration. Server only.
import { staffPermits } from "../membership.ts";
import type { App, Staff } from "./request.ts";
import { ask, invalid, isId, isRevision, oneOf, refuse, serve, words, type Result } from "./service.ts";

/** A product as its vendor wrote it, with its store. `own`: the person asking works for that store. */
export type WaitingListing = Record<string, unknown> &
  { id: string; revision: string; storeId: string; storeAr: string; storeEn: string; sentAt: string; own: boolean;
    /** In the store's order. Each opens at /api/files/<id> for as long as the product waits. */
    pictures: { id: string; width: number; height: number }[] };

/** The longest waiting first, 50 at a time. `after` is the last product of the page before. */
export async function listWaiting(staff: Staff, after?: unknown):
  Promise<Result<{ isOn: boolean; products: WaitingListing[] }>> {
  if (!staffPermits(staff.granted, "staff.listing.review")) return refuse("denied");
  if (after !== undefined && !isId(after)) return invalid({ after: "invalid" });
  return ask(staff.query, "souqak.waiting_listings($1,50)", [after ?? null],
    answer => ({ isOn: answer.isOn as boolean, products: answer.products as WaitingListing[] }));
}

/** "approve" publishes. "refuse" needs a reason, which the vendor reads. */
export async function decideListing(staff: Staff, id: unknown, revision: unknown, action: unknown,
  reason?: unknown): Promise<Result<Record<string, unknown>>> {
  if (!staffPermits(staff.granted, "staff.listing.review")) return refuse("denied");
  if (!isId(id)) return refuse("missing");
  if (!isRevision(revision)) return invalid({ revision: revision === undefined ? "required" : "invalid" });
  const step = oneOf(["approve", "refuse"])(action);
  if ("error" in step) return invalid({ action: step.error });
  let why: unknown = null;
  // Checked here: without a reason the database raises an error instead of answering.
  if (action === "refuse") {
    const checked = words(1000, true)(reason);
    if ("error" in checked) return invalid({ reason: checked.error });
    why = checked.value;
  } else if (reason !== undefined) return invalid({ reason: "not_supported" });
  return ask(staff.query, "souqak.decide_listing($1,$2::bigint,$3,$4)", [id, revision, action === "approve", why],
    answer => answer.product as Record<string, unknown>);
}

/** Whether products wait for approval now. For who turns it, and for who decides. */
export async function readListingReview(staff: Staff): Promise<Result<{ isOn: boolean }>> {
  if (!["staff.listing.manage", "staff.listing.review"].some(right => staffPermits(staff.granted, right))) return refuse("denied");
  return ask(staff.query, "souqak.read_listing_review()", [], answer => ({ isOn: answer.isOn as boolean }));
}

/** Turns the approval on or off for everybody. */
export async function setListingReview(staff: Staff, on: unknown): Promise<Result<{ isOn: boolean }>> {
  if (!staffPermits(staff.granted, "staff.listing.manage")) return refuse("denied");
  if (typeof on !== "boolean") return invalid({ on: on === undefined ? "required" : "invalid" });
  return ask(staff.query, "souqak.set_listing_review($1)", [on], answer => ({ isOn: answer.isOn as boolean }));
}

/** Without `id`: the waiting products. With it: the decision. */
export function staffListings(app: App | null, request: Request, id?: string) {
  return serve(app, request, found => found.who.staff(request.headers), id === undefined ? {
    GET: { takes: ["after"], run: (staff, input) => listWaiting(staff, input.after) },
  } : {
    POST: {
      takes: ["action", "revision", "reason"],
      run: (staff, input) => decideListing(staff, id, input.revision, input.action, input.reason),
    },
  });
}

export function listingReviewSwitch(app: App | null, request: Request) {
  return serve(app, request, found => found.who.staff(request.headers), {
    GET: { run: readListingReview },
    POST: { takes: ["on"], run: (staff, input) => setListingReview(staff, input.on) },
  });
}
