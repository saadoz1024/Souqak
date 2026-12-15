import type { SessionResolver } from "./auth.ts";

type Query = (sql: string, params: unknown[]) => Promise<readonly unknown[]>;
type Transaction = <T>(account: string, work: (query: Query) => Promise<T>) => Promise<T>;
type Capability = "shopper.stock.reserve" | "shopper.stock.release";
type Permit = (account: string, permission: Capability, merchantId: string) => boolean;
type ReleaseRequest = { merchantId: string; requestKey: string };
type ReserveRequest = ReleaseRequest & {
  productId: string;
  slug: string;
  revision: string;
  quantity: number;
};
type ReleaseOutcome = "released" | "denied" | "unavailable";
type ReserveOutcome = ReleaseOutcome | "reserved" | "stale" | "conflict";

class StockReservationError extends Error {}

const identifier = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const requestId = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

function validIdentifier(value: unknown): value is string {
  return typeof value === "string" && identifier.test(value);
}

function validRevision(value: unknown): value is string {
  return typeof value === "string" && /^(0|[1-9][0-9]{0,18})$/.test(value)
    && (value.length < 19 || value <= "9223372036854775807");
}

function releaseRequest(input: ReleaseRequest): ReleaseRequest {
  const { merchantId, requestKey } = input ?? {};
  if (!validIdentifier(merchantId) || typeof requestKey !== "string" || !requestId.test(requestKey)) {
    throw new StockReservationError("Invalid");
  }
  return { merchantId, requestKey };
}

function reserveRequest(input: ReserveRequest): ReserveRequest {
  const release = releaseRequest(input);
  const { productId, slug, revision, quantity } = input;
  if (!validIdentifier(productId) || !validIdentifier(slug) || !validRevision(revision)
    || !Number.isInteger(quantity) || quantity < 1 || quantity > 99) {
    throw new StockReservationError("Invalid");
  }
  return { ...release, productId, slug, revision, quantity };
}

function outcome(rows: readonly unknown[]): unknown {
  const row = rows[0];
  return rows.length === 1 && row !== null && typeof row === "object" && "outcome" in row
    ? row.outcome : undefined;
}

function releaseOutcome(value: unknown): value is ReleaseOutcome {
  return value === "released" || value === "denied" || value === "unavailable";
}

// Use a READ COMMITTED transaction on the resolved account's bound session_user.
// The adapter rolls back on callback failure and resolves only after COMMIT.
export function createStockReservation(auth: SessionResolver, permits: Permit, transaction: Transaction) {
  async function run<T>(session: string, capability: Capability, merchant: string,
    work: (query: Query, account: string) => Promise<T>): Promise<T> {
    try {
      const principal = auth.resolve(session);
      if (!principal?.accountId) throw new StockReservationError("Denied");
      const { accountId, expiresAt } = principal;
      function authorize() {
        const current = auth.resolve(session);
        if (current?.accountId !== accountId || current.expiresAt !== expiresAt
          || permits(accountId, capability, merchant) !== true) throw new StockReservationError("Denied");
      }
      authorize();
      const result = await transaction(accountId, async query => {
        authorize();
        const result = await work(query, accountId);
        authorize();
        return result;
      });
      authorize();
      return result;
    } catch (error) {
      if (error instanceof StockReservationError) throw error;
      throw new StockReservationError("Stock reservation unavailable");
    }
  }

  async function reserve(session: string, input: ReserveRequest): Promise<ReserveOutcome> {
    const { merchantId, productId, slug, revision, quantity, requestKey } = reserveRequest(input);
    return run(session, "shopper.stock.reserve", merchantId, async (query, accountId) => {
      const value = outcome(await query("SELECT souqak.reserve_basket_stock($1,$2,$3,$4,$5,$6,$7) AS outcome",
        [accountId, merchantId, productId, slug, revision, quantity, requestKey]));
      if (releaseOutcome(value) || value === "reserved" || value === "conflict" || value === "stale") return value;
      throw new StockReservationError("Stock reservation unavailable");
    });
  }

  async function release(session: string, input: ReleaseRequest): Promise<ReleaseOutcome> {
    const { merchantId, requestKey } = releaseRequest(input);
    return run(session, "shopper.stock.release", merchantId, async (query, accountId) => {
      const value = outcome(await query("SELECT souqak.release_basket_stock($1,$2,$3) AS outcome",
        [accountId, merchantId, requestKey]));
      if (releaseOutcome(value)) return value;
      throw new StockReservationError("Stock reservation unavailable");
    });
  }

  return { reserve, release };
}
