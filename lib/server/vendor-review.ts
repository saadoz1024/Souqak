import type { Database } from "./db.ts";
import { directEmbeddedVendorRequest } from "./local-product-review.ts";
import { accountHeader, accounts } from "./request.ts";
import {
  customerHistoryAction, customerListAction, readCustomers, type VendorReviewResult, type VendorReviewScope,
} from "./vendor-review-customers.ts";
import { readDigital } from "./vendor-review-digital.ts";
import { readShipping } from "./vendor-review-shipping.ts";
import { readTracking } from "./vendor-review-tracking.ts";
import { answer, readJson, refuse, stop } from "./route.ts";

type Selection = Readonly<{ accountId: string; merchantId: string; version: string; generation: string }>;
type Registration = Readonly<{ parent: Readonly<{ kind: string; id: string }>; source: unknown }>;
type Binding = Readonly<{
  database: Promise<Database>;
  selected(session: string): Selection | undefined;
  registration(accountId: string, merchantId: string, action: string, parentId: string): Registration | undefined;
}>;
const runtime = globalThis as typeof globalThis & {
  souqakDatabase?: Promise<Database>;
  souqakVendorReview?: Binding;
};

function reviewAction<Source>(kind: string,
  read: (scope: VendorReviewScope, input: Record<string, unknown>, source: Source) => Promise<VendorReviewResult<unknown>>,
) {
  return { kind, read: (scope: VendorReviewScope, input: Record<string, unknown>, source: unknown) =>
    read(scope, input, source as Source) };
}

const actions = new Map([
  [customerListAction, reviewAction("store", readCustomers)],
  [customerHistoryAction, reviewAction("customer", readCustomers)],
  ["vendor.shipping.eligibility.read", reviewAction("shipping-service", readShipping)],
  ["vendor.shipping.estimate.read", reviewAction("shipping-service", readShipping)],
  ["vendor.shipping.tracking.list", reviewAction("shipment_collection", readTracking)],
  ["vendor.shipping.tracking.read", reviewAction("shipment", readTracking)],
  ["vendor.digital.orders.read", reviewAction("digital", readDigital)],
  ["vendor.digital.ranking.read", reviewAction("digital", readDigital)],
  ["vendor.provider.observation.read", reviewAction("provider", readDigital)],
]);

export async function vendorReviewMembership(database: Database, accountId: string, merchantId: string) {
  const { rows } = await database.query({ personId: accountId, businessId: merchantId },
    `SELECT souqak.my_team_place($1)->'membershipVersion' AS version
       FROM souqak.my_memberships() membership
       WHERE merchant_id = $1 AND store_active
         AND EXISTS (SELECT FROM unnest(membership.permissions) AS right_name WHERE right_name LIKE 'vendor.%')`,
    [merchantId], { readOnly: true });
  const version = rows[0]?.version;
  return rows.length === 1 && typeof version === "string" && version ? version : null;
}

export async function postVendorReview(request: Request) {
  const headers = request.headers;
  const binding = runtime.souqakVendorReview;
  const enabled = () => process.env.SOUQAK_LOCAL_VENDOR_REVIEW === "1"
    && binding !== undefined && runtime.souqakVendorReview === binding && runtime.souqakDatabase === binding.database
    && directEmbeddedVendorRequest(headers) && !headers.has("via") && !headers.has("x-real-ip");
  if (!binding || !enabled()) return refuse(404, "closed");
  try {
    const running = await accounts();
    if (!running) return refuse(404, "closed");
    const stopped = stop(request, running.origin, ["POST"]);
    if (stopped) return stopped;
    const session = running.cookie.read(headers);
    const accountId = headers.get(accountHeader);
    if (!session || !accountId) return refuse(403, "denied");
    const selected = binding.selected(session);
    if (!selected || selected.accountId !== accountId) return refuse(403, "denied");
    const principal = await running.authFor(headers).resolve(session);
    if (principal?.accountId !== accountId) return refuse(403, "denied");

    const body = await readJson(request);
    if (body instanceof Response) return body;
    const { action, parentId, input } = body;
    if (Object.keys(body).length !== 3 || typeof action !== "string" || typeof parentId !== "string"
      || !parentId || parentId.length > 128 || /[^a-z0-9-]/.test(parentId)
      || !input || typeof input !== "object" || Array.isArray(input)) return refuse(400, "invalid");
    const reader = actions.get(action);
    const { merchantId, version, generation } = selected;
    const registration = binding.registration(accountId, merchantId, action, parentId);
    if (!reader || registration?.parent.kind !== reader.kind || registration.parent.id !== parentId)
      return refuse(403, "denied");
    const database = await binding.database;

    function sameSelection() {
      const current = binding!.selected(session!);
      return enabled() && current?.accountId === accountId && current.merchantId === merchantId
        && current.version === version && current.generation === generation
        && binding!.registration(accountId!, merchantId, action as string, parentId as string) === registration
        && principal!.expiresAt > Date.now();
    }
    async function current() {
      if (!sameSelection()) return false;
      const memberVersion = await vendorReviewMembership(database, accountId!, merchantId);
      const live = await running!.authFor(headers).resolve(session!);
      return memberVersion === version && live?.accountId === accountId && live.expiresAt === principal!.expiresAt
        && sameSelection();
    }
    if (!await current() || !sameSelection()) return refuse(403, "denied");
    const scope = { merchantId, action, parentId };
    const result = await reader.read(scope, input as Record<string, unknown>, registration.source);
    if (!await current() || !sameSelection()) return refuse(403, "denied");
    if (result.kind === "ok") return answer(result.data);
    return refuse({ denied: 403, invalid: 400, unavailable: 503 }[result.kind], result.kind);
  } catch {
    return refuse(503, "unavailable");
  }
}
