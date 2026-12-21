import type { SessionResolver } from "./auth.ts";
import { createShopperBasket } from "./shopper-basket.ts";

type ShopperPool = {
  connect(): Promise<{
    query(sql: string, params?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
    release(destroy?: boolean): void;
  }>;
};

// Compose on the server with the session resolver, permission authority, and
// dedicated login pools. Identity provisioning belongs to those authorities.
export function createShopperBasketReader(
  auth: SessionResolver,
  permits: (account: string, permission: "shopper.basket.own") => boolean,
  poolForAccount: (account: string) => ShopperPool | undefined,
) {
  const basket = createShopperBasket(auth, permits, async (account, work) => {
    const pool = poolForAccount(account);
    if (!pool) throw Error("Denied");
    const client = await pool.connect();
    let destroy = true;
    try {
      await client.query("BEGIN READ ONLY");
      try {
        const result = await work(async (sql, params) => (await client.query(sql, params)).rows);
        await client.query("COMMIT");
        destroy = false;
        return result;
      } catch (error) {
        try {
          await client.query("ROLLBACK");
          destroy = false;
        } catch {
          // A connection with unconfirmed transaction state cannot be reused.
        }
        throw error;
      }
    } finally {
      client.release(destroy);
    }
  });

  return (session: string) => basket.read(session, { includeSelection: true });
}
