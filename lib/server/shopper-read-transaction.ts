type ShopperPool = {
  connect(): Promise<{
    query(sql: string, params?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
    release(destroy?: boolean): void;
  }>;
};

export type ShopperPoolResolver = (account: string) => ShopperPool | undefined;

type Query = (sql: string, params: unknown[]) => Promise<Record<string, unknown>[]>;

// The resolver supplies a dedicated login pool for each shopper.
export function createShopperReadTransaction(poolForAccount: ShopperPoolResolver) {
  return async function transaction<T>(account: string, work: (query: Query) => Promise<T>): Promise<T> {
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
  };
}
