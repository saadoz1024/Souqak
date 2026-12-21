import {
  authorizeLocalShopper, isLocalShopperId, sameLocalShopperAuthorization,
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

const origin = "http://127.0.0.1:4372";
const path = "/api/local-shopper/aftercare/cancel";
const page = origin + "/local-shopper/aftercare/cancel";

// Supply the trusted loopback fixture's dependencies and an isolated owner pool.
export function createLocalShopperCancellationRepository(pool: Pool, deps: LocalShopperDependencies) {
  return async function cancel(request: Request, input: CancellationInput): Promise<CancellationResult> {
    const referer = request.headers.get("referer");
    const { pathname, search, hash, href } = new URL(request.url);
    if (request.method !== "POST" || pathname !== path || search || hash || !href.endsWith(path)
      || (referer !== page && referer !== page + "?lang=ar" && referer !== page + "?lang=en")) {
      return { status: "denied" };
    }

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
