import {
  authorizeLocalShopper, isLocalShopperId, sameLocalShopperAuthorization,
} from "./local-shopper-authority.ts";
import type { LocalShopperDependencies } from "./local-shopper-contract.ts";

type Client = {
  query(sql: string, values?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
  release(destroy?: boolean): void;
};
type Pool = { connect(): Promise<Client> };

export type ReturnInput = Readonly<{ orderRef: string; lineRef: string; quantity: number; attemptRef: string }>;
export type ReturnResult =
  | Readonly<{
    status: "requested"; returnRef: string; orderRef: string;
    requestedUnits: number; unitLabel: string; recordedAt: string;
  }>
  | Readonly<{ status: "denied" | "conflict" | "invalid" | "unavailable" }>;

const path = "/api/local-shopper/aftercare/returns";
const page = "http://127.0.0.1:4372/local-shopper/aftercare/returns";

// The trusted loopback fixture supplies the dependencies and disposable owner pool.
export function createLocalShopperReturnRepository(pool: Pool, deps: LocalShopperDependencies) {
  return async function requestReturn(request: Request, input: ReturnInput): Promise<ReturnResult> {
    const referer = request.headers.get("referer");
    const { pathname, search, hash, href } = new URL(request.url);
    if (request.method !== "POST" || pathname !== path || search || hash || !href.endsWith(path)
      || (referer !== page && referer !== page + "?lang=ar" && referer !== page + "?lang=en")) {
      return { status: "denied" };
    }

    const { orderRef, lineRef, quantity, attemptRef } = input;
    const authorize = () => authorizeLocalShopper(request, deps, () => ({
      action: "shopper.aftercare.returns.submit", parent: { kind: "order", id: orderRef },
    }));
    const access = authorize();
    if (!access) return { status: "denied" };
    const current = () => {
      const next = authorize();
      return next !== null && sameLocalShopperAuthorization(access, next);
    };
    if (!isLocalShopperId(lineRef) || !isLocalShopperId(attemptRef)
      || !Number.isSafeInteger(quantity) || quantity <= 0) {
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
        "SELECT aftercare_private.request_return($1, $2, $3, $4, $5, $6) AS result",
        [access.membership.tenantId, access.identity.accountId, orderRef, lineRef, quantity, attemptRef],
      );
      const result = rows[0]?.result as ReturnResult | undefined;
      if (!current()) {
        await client.query("ROLLBACK");
        return { status: "denied" };
      }
      if (result?.status === "denied" || result?.status === "conflict" || result?.status === "invalid") {
        await client.query("ROLLBACK");
        return { status: result.status };
      }
      if (result?.status !== "requested") throw Error("Unexpected return request result");

      await client.query("COMMIT");
      return result;
    } catch {
      discard = true;
      try { await client?.query("ROLLBACK"); } catch { /* Discard the connection. */ }
      return { status: current() ? "unavailable" : "denied" };
    } finally {
      client?.release(discard);
    }
  };
}
