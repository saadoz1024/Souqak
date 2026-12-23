// A vendor opens their store for shoppers. Until then they can do everything and shoppers see nothing of it.
// The rules are in db/migrations/2026-12-31-store-opening.sql. Server only.
import { permits } from "../membership.ts";
import type { App, Member } from "./request.ts";
import { ask, invalid, refuse, serve, type Result } from "./service.ts";

export type Opening = {
  /** False too while Souqak has stopped the store. */
  open: boolean;
  /** Null before the opening, and for a store from before openings were kept. */
  openedAt: string | null;
  /** What the store still needs, in the order a page shows it. Empty once it was opened. */
  missing: ("application" | "website" | "product" | "shipping" | "plan")[];
};

const may = (member: Member, permission: string) =>
  permits({ userId: member.accountId, merchantId: member.merchantId }, member.memberships, permission, member.merchantId);
const picked = (answer: Record<string, unknown>) => answer.opening as Opening;

export async function readOpening(member: Member): Promise<Result<Opening>> {
  if (!may(member, "vendor.setup.read")) return refuse("denied");
  return ask(member.query, "service_private.read_opening($1)", [member.merchantId], picked);
}

/** `not_ready` names what is missing. Opening an open store changes nothing. */
export async function openStore(member: Member): Promise<Result<Opening>> {
  if (!may(member, "vendor.store.open")) return refuse("denied");
  return ask(member.query, "service_private.open_store($1)", [member.merchantId], picked);
}

/** Under /api/vendor/opening/{store}. */
export function opening(app: App | null, request: Request, store: string) {
  return serve(app, request, found => found.who.member(request.headers, store), {
    GET: { run: readOpening },
    POST: {
      takes: ["action"],
      run: async (member, input) => input.action === "open" ? openStore(member)
        : invalid({ action: input.action === undefined ? "required" : "invalid" }),
    },
  });
}
