type OrderReadAuthority = Readonly<{
  identity: Readonly<{ accountId: string }>;
  membership: Readonly<{ accountId: string; tenantId: string }>;
  grant: Readonly<{
    accountId: string;
    tenantId: string;
    source: "fixture";
    action: string;
    parent: Readonly<{ kind: string; id: string }>;
  }>;
}>;

type ShopperOrderPool = {
  connect(): Promise<{
    query(sql: string, params: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
    release(destroy?: boolean): void;
  }>;
};

// The protected handler supplies the resolved authority and rechecks it after the read.
export function createShopperOrderReader(
  poolForShopper: (accountId: string, tenantId: string) => ShopperOrderPool | undefined,
) {
  return async ({ identity, membership, grant }: OrderReadAuthority) => {
    const { accountId } = identity;
    const { tenantId } = membership;
    const { action, parent } = grant;
    const list = action === "orders.list" && parent.kind === "account" && parent.id === accountId;
    const detail = action === "orders.detail" && parent.kind === "order"
      && typeof parent.id === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(parent.id);
    if (grant.source !== "fixture" || membership.accountId !== accountId || grant.accountId !== accountId
      || grant.tenantId !== tenantId || (!list && !detail)) throw new Error("Denied");

    const pool = poolForShopper(accountId, tenantId);
    if (!pool) throw new Error("Shopper order reader unavailable");

    const client = await pool.connect();
    let destroy = true;
    try {
      const { rows } = await client.query(
        'SELECT * FROM souqak.read_synthetic_shopper_orders($1, $2, $3) ORDER BY id COLLATE "C"',
        [accountId, tenantId, detail ? parent.id : null],
      );
      const records = rows.map(row => ({ ...row, source: "fixture" as const }));
      destroy = false;
      return detail ? records[0] ?? null : records;
    } finally {
      client.release(destroy);
    }
  };
}
