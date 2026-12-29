import type { SupplierDirectory } from "../demo-contract.ts";
import type { FactoryDirectory, FactoryProfile } from "../demo-discovery-contract.ts";
import { inAccountScope, type AccountSource } from "./account-scope.ts";
import type { createActorResolver } from "./actor.ts";
import { appDatabase } from "./db.ts";
import { app } from "./request.ts";

type Authority = Pick<ReturnType<typeof createActorResolver>, "resolveSelection">;
type Query = (sql: string, values: (string | readonly string[])[]) => Promise<{ rows: { snapshot?: string | null; held?: boolean }[] }>;
type Directory = SupplierDirectory | FactoryDirectory;

const sql = "SELECT directory.snapshot($1,$2,$3)::text AS snapshot";
const factories = "supplier.factories.read";

async function readSnapshot<Item>(query: Query, args: string[], {
  current = () => true, requireStable = false,
}: { current?: () => boolean; requireStable?: boolean } = {}) {
  const first = await query(sql, args);
  const raw = first.rows[0]?.snapshot;
  if (first.rows.length !== 1 || !raw || !current()) return null;
  const last = await query(sql, args);
  const confirmed = last.rows[0]?.snapshot;
  if (last.rows.length !== 1 || !confirmed) return null;
  if (confirmed !== raw) {
    if (requireStable) throw new Error("Directory changed during read");
    return null;
  }
  // The database projects the public fields and excludes all unlisted profiles.
  const { entries } = JSON.parse(raw) as { entries: { item: Item }[] };
  return entries.map(({ item }) => item);
}

const listOf = <Item>(items: Item[] | null) => items && { illustrative: true as const, items };

/** The connected page uses the account session and the existing store-bound directory entitlement. */
export async function openSupplierFactories(headers: Headers, asked: string) {
  try {
    const running = await app();
    if (!running) return { kind: "closed" } as const;
    const person = await running.who.person(headers);
    if (!person) return { kind: "signed_out" } as const;
    const businesses = await running.who.businesses(headers);
    const database = await appDatabase();
    if (!businesses || !database) return { kind: "failed" } as const;
    const allowed = [];
    for (const store of businesses) {
      if (!store.active || (asked && store.id !== asked)) continue;
      const items = await inAccountScope(database,
        { accountId: person.accountId, merchantId: store.id, readOnly: true, end: "ROLLBACK" },
        (query: Query) => readSnapshot<FactoryProfile>(query, [person.accountId, store.id, factories], { requireStable: true }));
      if (items) allowed.push({ store, items });
    }
    if (allowed.length > 1) {
      return { kind: "choose", stores: allowed.map(({ store }) => ({ id: store.id, name: store.name })) } as const;
    }
    const selected = allowed[0];
    return selected ? { kind: "open", ...selected } as const : { kind: "denied" } as const;
  } catch (error) {
    console.error("The factory directory could not be opened:", (error as { code?: unknown } | null)?.code ?? "without a code");
    return { kind: "failed" } as const;
  }
}

// Inject the shared actor and the app's database, or a trusted idle exclusive non-owner,
// non-BYPASSRLS login for this account whose lease is destroyed on discard.
// `rights` are store rights the caller's own page asks for as well. The snapshot does not look at them, so they are
// checked after its last read, in the same transaction. Without them nothing more is asked.
export function createDirectoryService(actor: Authority, connect: AccountSource<Query>, rights: readonly string[] = []) {
  return async function read(session: string, generation: unknown, input: unknown): Promise<Directory | null> {
    try {
      if (!input || typeof input !== "object" || Array.isArray(input) || Reflect.ownKeys(input).length !== 1)
        return null;
      const action = Object.getOwnPropertyDescriptor(input, "action")?.value;
      if (action !== "vendor.suppliers.read" && action !== factories) return null;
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
          const directory = action === factories
            ? listOf(await readSnapshot<FactoryProfile>(query, args, { current }))
            : listOf(await readSnapshot<SupplierDirectory["items"][number]>(query, args, { current }));
          if (!directory) return null;
          if (rights.length) {
            // One statement sees one moment. Asked one by one, rights that were never held together could each be found.
            const { rows } = await query(
              "SELECT bool_and(souqak.allowed($1,asked)) AS held FROM unnest($2::text[]) AS asked", [merchantId, rights]);
            if (rows.length !== 1 || rows[0].held !== true) return null;
          }
          return directory;
        });
      return current() ? result : null;
    } catch {
      throw new Error("Directory unavailable");
    }
  };
}
