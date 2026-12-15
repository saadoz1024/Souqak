import type { SupplierDirectory } from "../demo-contract.ts";
import type { FactoryDirectory } from "../demo-discovery-contract.ts";
import type { createActorResolver } from "./actor.ts";

type Authority = Pick<ReturnType<typeof createActorResolver>, "resolveSelection">;
type Connection = {
  query(sql: string, values: string[]): Promise<{ rows: { snapshot?: string | null }[] }>;
  release(discard: boolean): void | Promise<void>;
};
type Directory = SupplierDirectory | FactoryDirectory;

const sql = "SELECT directory.snapshot($1,$2,$3)::text AS snapshot";

// Inject the shared actor and a trusted idle exclusive non-owner, non-BYPASSRLS
// login for this account. Destroy the lease on discard.
export function createDirectoryService(actor: Authority, connect: (accountId: string) => Promise<Connection>) {
  return async function read(session: string, generation: unknown, input: unknown): Promise<Directory | null> {
    try {
      if (!input || typeof input !== "object" || Array.isArray(input) || Reflect.ownKeys(input).length !== 1)
        return null;
      const action = Object.getOwnPropertyDescriptor(input, "action")?.value;
      if (action !== "vendor.suppliers.read" && action !== "supplier.factories.read") return null;
      const selected = actor.resolveSelection(session, generation);
      if (!selected?.membershipVersion) return null;
      const { accountId, merchantId, membershipVersion } = selected;
      function current() {
        const live = actor.resolveSelection(session, generation);
        return live?.accountId === accountId && live.merchantId === merchantId
          && live.membershipVersion === membershipVersion;
      }

      const db = await connect(accountId);
      let discard = true;
      let result: Directory;
      try {
        await db.query("BEGIN ISOLATION LEVEL READ COMMITTED READ ONLY", []);
        try {
          await db.query("SELECT set_config('souqak.merchant_id',$1,true)", [merchantId]);
          if (!current()) return null;
          const args = [accountId, merchantId, action];
          const first = await db.query(sql, args);
          const raw = first.rows[0]?.snapshot;
          if (first.rows.length !== 1 || !raw || !current()) return null;
          // The migration builds only contract fields, including nested labels.
          const { entries } = JSON.parse(raw);
          result = { illustrative: true, items: entries.map((entry: { item: unknown }) => entry.item) };
          const last = await db.query(sql, args);
          if (last.rows.length !== 1 || last.rows[0]?.snapshot !== raw) return null;
        } finally {
          await db.query("ROLLBACK", []);
          discard = false;
        }
      } finally {
        await db.release(discard);
      }
      return current() ? result : null;
    } catch {
      throw new Error("Directory unavailable");
    }
  };
}
