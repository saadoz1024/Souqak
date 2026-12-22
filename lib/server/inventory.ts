import type { Membership } from "../membership.ts";
import { inAccountScope, type AccountSource } from "./account-scope.ts";
import type { createActorResolver } from "./actor.ts";
import { isCommitUnknown } from "./db.ts";

type Authority = Pick<ReturnType<typeof createActorResolver>, "resolveSelection">;
type Query = (sql: string, params: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;
type Capability = "inventory.read" | "inventory.adjust";
type Stock = { onHand: number | null; revision: string };

class InventoryError extends Error {}

function revision(value: unknown): value is string {
  return typeof value === "string" && /^(0|[1-9][0-9]{0,18})$/.test(value)
    && (value.length < 19 || value <= "9223372036854775807");
}

/** connect is the app's database, or an exclusive idle lease logged in as the resolved account.
 * Use a fresh durable team read on a separate connection. The SQL gate binds the current
 * version and independent inventory entitlement to the selected merchant.
 * A lost commit response can be ambiguous. Reload before attempting a new write. */
export function createInventory(actor: Authority, connect: AccountSource<Query>,
  readTeam: (merchantId: string, accountId: string) => Promise<{ memberships: readonly (Membership & { membershipVersion?: string })[] }>) {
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
        const { memberships } = await readTeam(merchantId, accountId);
        const matched = memberships.filter(member => member.userId === accountId && member.merchantId === merchantId);
        if (matched.length !== 1 || matched[0]?.active !== true || matched[0].membershipVersion !== membershipVersion)
          throw new InventoryError("Denied");
        checkSelection();
      }

      await checkTeam();
      const result = await inAccountScope(connect,
        { accountId, merchantId, readOnly: capability === "inventory.read", end: "COMMIT" },
        async query => {
          checkSelection();
          async function checkCapability() {
            const { rows } = await query(
              "SELECT current_user = session_user AND inventory.authorized($1,$2,$3,$4) AS allowed",
              [...scope, capability]);
            if (rows.length !== 1 || rows[0]?.allowed !== true) throw new InventoryError("Denied");
            checkSelection();
          }
          await checkCapability();
          const value = await work(query, [...scope, productId]);
          await checkCapability();
          return value;
        });
      await checkTeam();
      return result;
    } catch (error) {
      // Saved or not, nobody knows. The caller must see that, never "unavailable".
      if (isCommitUnknown(error)) throw error;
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
