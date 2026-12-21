import {
  authorizeLocalShopper, isLocalShopperId, localShopperDenied, localShopperResponse, sameLocalShopperAuthorization,
} from "./local-shopper-authority.ts";
import type { LocalShopperDependencies } from "./local-shopper-contract.ts";

type Client = {
  query(sql: string, values?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
  release(destroy?: boolean): void;
};
type Pool = { connect(): Promise<Client> };

type CancellationInput = Readonly<{ orderRef: string; expectedRevision: number; attemptRef: string }>;
type CancellationResult =
  | Readonly<{ status: "cancelled"; orderRef: string; revision: number }>
  | Readonly<{ status: "denied" | "conflict" | "invalid" | "unavailable" }>;

export const cancellationHost = "127.0.0.1:4372";
export const cancellationOrigin = "http://" + cancellationHost;
export const cancellationPath = "/api/local-shopper/aftercare/cancel";

export function exactCancellationPath(request: Request) {
  const page = cancellationOrigin + "/local-shopper/aftercare/cancel";
  const referer = request.headers.get("referer");
  const { pathname, search, hash, href } = new URL(request.url);
  return pathname === cancellationPath && !search && !hash && href.endsWith(cancellationPath)
    && (referer === page || referer === page + "?lang=ar" || referer === page + "?lang=en");
}

export async function readLocalShopperCancellationOrders(pool: Pool, deps: LocalShopperDependencies, request: Request) {
  if (request.method !== "GET" || !exactCancellationPath(request)) return localShopperDenied();
  const authorize = () => authorizeLocalShopper(request, deps, identity => ({
    action: "shopper.aftercare.cancel.read", parent: { kind: "account", id: identity.accountId },
  }));
  const access = authorize();
  if (!access) return localShopperDenied();
  const current = () => {
    const next = authorize();
    return next !== null && sameLocalShopperAuthorization(access, next);
  };

  let client: Client | undefined;
  let discard = false;
  try {
    client = await pool.connect();
    if (!current()) return localShopperDenied();
    const { rows } = await client.query(
      `SELECT order_ref AS "orderRef", revision::text FROM aftercare_private.orders
        WHERE tenant_id = $1 AND buyer_id = $2 AND status = 'pending' ORDER BY order_ref`,
      [access.membership.tenantId, access.identity.accountId],
    );
    const items = rows.map(({ orderRef, revision }) => ({ orderRef, revision: Number(revision) }));
    return current() ? localShopperResponse(200, { items }) : localShopperDenied();
  } catch {
    discard = true;
    return current() ? localShopperResponse(503, { error: "unavailable" }) : localShopperDenied();
  } finally {
    client?.release(discard);
  }
}

// Supply the trusted loopback fixture's dependencies and an isolated owner pool.
export function createLocalShopperCancellationRepository(pool: Pool, deps: LocalShopperDependencies) {
  return async function cancel(request: Request, input: CancellationInput): Promise<CancellationResult> {
    if (request.method !== "POST" || !exactCancellationPath(request)) return { status: "denied" };

    const { orderRef, expectedRevision, attemptRef } = input;
    const authorize = () => authorizeLocalShopper(request, deps, () => ({
      action: "shopper.aftercare.cancel.submit", parent: { kind: "order", id: orderRef },
    }));
    const access = authorize();
    if (!access) return { status: "denied" };
    const current = () => {
      const next = authorize();
      return next !== null && sameLocalShopperAuthorization(access, next);
    };
    if (!isLocalShopperId(attemptRef) || !Number.isSafeInteger(expectedRevision) || expectedRevision <= 0) {
      return { status: current() ? "invalid" : "denied" };
    }

    let client: Client | undefined;
    let discard = false;
    try {
      client = await pool.connect();
      await client.query("BEGIN ISOLATION LEVEL READ COMMITTED");
      if (!current()) {
        await client.query("ROLLBACK");
        return { status: "denied" };
      }
      const { rows } = await client.query(
        "SELECT aftercare_private.cancel_order($1, $2, $3, $4, $5) AS status",
        [access.membership.tenantId, access.identity.accountId, orderRef, expectedRevision, attemptRef],
      );
      const status = rows[0]?.status;
      if (!current()) {
        await client.query("ROLLBACK");
        return { status: "denied" };
      }
      if (status === "denied" || status === "conflict" || status === "invalid") {
        await client.query("ROLLBACK");
        return { status };
      }
      if (status !== "cancelled") throw Error("Unexpected cancellation result");

      await client.query("COMMIT");
      return { status, orderRef, revision: expectedRevision + 1 };
    } catch {
      discard = true;
      try { await client?.query("ROLLBACK"); } catch { /* Discard the connection. */ }
      return { status: current() ? "unavailable" : "denied" };
    } finally {
      client?.release(discard);
    }
  };
}
