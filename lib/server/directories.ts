import type { SupplierDirectory } from "../demo-contract.ts";
import type { FactoryDirectory } from "../demo-discovery-contract.ts";
import { inAccountScope, type AccountSource } from "./account-scope.ts";
import type { createActorResolver } from "./actor.ts";

type Authority = Pick<ReturnType<typeof createActorResolver>, "resolveSelection">;
type Query = (sql: string, values: string[]) => Promise<{ rows: { snapshot?: string | null }[] }>;
type Directory = SupplierDirectory | FactoryDirectory;

const sql = "SELECT directory.snapshot($1,$2,$3)::text AS snapshot";

// Inject the shared actor and the app's database, or a trusted idle exclusive non-owner,
// non-BYPASSRLS login for this account whose lease is destroyed on discard.
export function createDirectoryService(actor: Authority, connect: AccountSource<Query>) {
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

      const result = await inAccountScope(connect, { accountId, merchantId, readOnly: true, end: "ROLLBACK" },
        async (query): Promise<Directory | null> => {
          if (!current()) return null;
          const args = [accountId, merchantId, action];
          const first = await query(sql, args);
          const raw = first.rows[0]?.snapshot;
          if (first.rows.length !== 1 || !raw || !current()) return null;
          // The migration builds only contract fields, including nested labels.
          const { entries } = JSON.parse(raw);
          const items = entries.map((entry: { item: unknown }) => entry.item);
          const last = await query(sql, args);
          if (last.rows.length !== 1 || last.rows[0]?.snapshot !== raw) return null;
          return { illustrative: true, items };
        });
      return current() ? result : null;
    } catch {
      throw new Error("Directory unavailable");
    }
  };
}
