import type { Membership } from "../membership.ts";
import type { createActorResolver } from "./actor.ts";

type Authority = Pick<ReturnType<typeof createActorResolver>, "resolveSelection">;
type Query = (sql: string, params: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;
type Lease = { query: Query; release(discard: boolean): void | Promise<void> };
type Capability = "inventory.read" | "inventory.adjust";
type Stock = { onHand: number | null; revision: string };

class InventoryError extends Error {}

function revision(value: unknown): value is string {
  return typeof value === "string" && /^(0|[1-9][0-9]{0,18})$/.test(value)
    && (value.length < 19 || value <= "9223372036854775807");
}

/** Connect as the resolved account on an exclusive idle lease. Use a fresh
 * durable team read on a separate connection. The SQL gate binds the current
 * version and independent inventory entitlement to the selected merchant.
 * A lost commit response can be ambiguous. Reload before attempting a new write. */
export function createInventory(actor: Authority, connect: (accountId: string) => Promise<Lease>,
  readTeam: (merchantId: string) => Promise<{ memberships: readonly (Membership & { membershipVersion?: string })[] }>) {
  async function run<T>(session: string, generation: unknown, productId: unknown, capability: Capability,
    work: (query: Query, scope: string[]) => Promise<T>): Promise<T> {
    if (typeof productId !== "string" || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(productId)) throw Error("Invalid");
    try {
      const selected = actor.resolveSelection(session, generation);
      if (!selected?.membershipVersion) throw new InventoryError("Denied");
      const { accountId, merchantId, membershipVersion } = selected;
      const scope = [accountId, merchantId, membershipVersion];
      function checkSelection() {
        const live = actor.resolveSelection(session, generation);
        if (live?.accountId !== accountId || live.merchantId !== merchantId
          || live.membershipVersion !== membershipVersion) throw new InventoryError("Denied");
      }

      async function checkTeam() {
        const { memberships } = await readTeam(merchantId);
        const matched = memberships.filter(member => member.userId === accountId && member.merchantId === merchantId);
        if (matched.length !== 1 || matched[0]?.active !== true || matched[0].membershipVersion !== membershipVersion)
          throw new InventoryError("Denied");
        checkSelection();
      }

      await checkTeam();
      const db = await connect(accountId);
      let discard = true;
      let committing = false;
      let result: T;
      try {
        await db.query(capability === "inventory.read"
          ? "BEGIN ISOLATION LEVEL READ COMMITTED READ ONLY" : "BEGIN ISOLATION LEVEL READ COMMITTED", []);
        try {
          checkSelection();
          await db.query("SELECT set_config('souqak.merchant_id',$1,true)", [merchantId]);
          async function checkCapability() {
            const { rows } = await db.query(
              "SELECT current_user = session_user AND inventory.authorized($1,$2,$3,$4) AS allowed",
              [...scope, capability]);
            if (rows.length !== 1 || rows[0]?.allowed !== true) throw new InventoryError("Denied");
            checkSelection();
          }
          await checkCapability();
          result = await work(db.query.bind(db), [...scope, productId]);
          await checkCapability();
          committing = true;
          await db.query("COMMIT", []);
          discard = false;
        } catch (error) {
          await db.query("ROLLBACK", []);
          discard = committing;
          throw error;
        }
      } finally {
        await db.release(discard);
      }
      await checkTeam();
      return result;
    } catch (error) {
      if (error instanceof InventoryError) throw Error(error.message);
      throw Error("Inventory unavailable");
    }
  }

  function read(session: string, generation: unknown, productId: unknown): Promise<Stock> {
    return run(session, generation, productId, "inventory.read", async (query, scope) => {
      const { rows } = await query("SELECT * FROM inventory.read_stock($1,$2,$3,$4)", scope);
      const row = rows[0];
      if (!row) throw new InventoryError("Unavailable");
      if (rows.length !== 1 || !revision(row.revision)) throw Error();
      if (row.on_hand === null && row.revision === "0") return { onHand: null, revision: row.revision };
      if (row.revision === "0" || typeof row.on_hand !== "string" || !/^(0|[1-9][0-9]{0,15})$/.test(row.on_hand))
        throw Error();
      const onHand = Number(row.on_hand);
      if (!Number.isSafeInteger(onHand)) throw Error();
      return { onHand, revision: row.revision };
    });
  }

  async function adjust(session: string, generation: unknown, productId: unknown,
    expected: unknown, onHand: unknown): Promise<string> {
    if (!revision(expected) || typeof onHand !== "number" || !Number.isSafeInteger(onHand) || onHand < 0)
      throw Error("Invalid");
    return run(session, generation, productId, "inventory.adjust", async (query, scope) => {
      const { rows } = await query("SELECT * FROM inventory.adjust_stock($1,$2,$3,$4,$5,$6::jsonb)",
        [...scope, expected, JSON.stringify(onHand)]);
      const row = rows[0];
      if (rows.length !== 1 || !row) throw Error();
      switch (row.outcome) {
        case "denied": throw new InventoryError("Denied");
        case "unavailable": throw new InventoryError("Unavailable");
        case "stale": throw new InventoryError("Stale");
        case "ok":
          if (revision(row.revision) && row.revision !== "0") return row.revision;
      }
      throw Error();
    });
  }

  return { read, adjust };
}
