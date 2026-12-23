import { permits, type Membership } from "../membership.ts";
import { inAccountScope, type AccountSource } from "./account-scope.ts";
import type { createActorResolver } from "./actor.ts";
import { createDocumentReader, type Transaction } from "./document-repository.ts";
import type { Parent } from "./documents.ts";

type Authority = Pick<ReturnType<typeof createActorResolver>, "resolveSelection">;
type Query = (sql: string, args: (string | number | null | string[])[]) => Promise<{
  rows: Record<string, unknown>[]; rowCount: number | null;
}>;

const denied = Symbol("denied");
// On a login of the person the login's name is the account. On the app's one login the database
// must name the person itself.
const scope = (person: "session_user::text" | "souqak.shopper_id()") => `
  SELECT current_user = session_user AND ${person} = $1
    AND NOT rolsuper AND NOT rolbypassrls
    AND current_setting('transaction_read_only') = 'on'
    AND row_security_active('document_private.metadata')
    AND row_security_active('souqak.documents')
    AND souqak.allowed($2,$3) AND souqak.allowed($2,$4)
    AND (SELECT count(*) FROM document_private.metadata
         WHERE merchant_id=$2 AND document_id=ANY($5::text[])) = cardinality($5::text[]) AS ok
  FROM pg_catalog.pg_roles WHERE rolname=current_user`;

/** Inject the same live versioned team source as J2 and an exclusive idle
 * non-owner lease authenticated as the account UUID, or the app's database. Destroy discarded leases.
 * readTeam must perform a new trusted TEAM repository read for the selected
 * merchant on every call. Never accept request authority or a cached substitute.
 * Use separate connections for TEAM, document reads and processing.
 *
 * Nonempty results get one repeat read after release. SQL visibility ends at
 * the last READ COMMITTED verification statement snapshot (expiry uses statement
 * time). A withdrawal committed later, including during the last release, may
 * escape detection. TEAM is checked through its final SELECT snapshot, then
 * J1/J2 synchronously. Independent authorities have no atomic response boundary.
 */
export function createDocumentService(actor: Authority, memberships: () => readonly Membership[],
  connect: AccountSource<Query>,
  readTeam: (merchantId: string, accountId: string) => Promise<{ memberships: readonly Membership[] }>) {
  if (typeof readTeam !== "function") throw new Error("Durable team reader required");
  async function find(session: string, generation: unknown, input: Parent, id: string | null) {
    try {
      const parent = { kind: input?.kind, id: input?.id };
      if (parent.kind !== "order" && parent.kind !== "request") return [];
      const [document, container] = parent.kind === "order"
        ? ["supplier.document.read", "supplier.order.read"] as const
        : ["factory.attachment.read", "factory.request.read"] as const;
      const selected = actor.resolveSelection(session, generation);
      if (typeof selected?.membershipVersion !== "string" || !selected.membershipVersion) return [];
      const { accountId, merchantId, membershipVersion } = selected;
      function current() {
        const live = actor.resolveSelection(session, generation);
        if (live?.accountId !== accountId || live.merchantId !== merchantId
          || live.membershipVersion !== membershipVersion) return false;
        return authorized(memberships());
      }
      function authorized(rows: readonly Membership[]) {
        const principal = { userId: accountId, merchantId };
        const member = rows.find(row => row.userId === accountId && row.merchantId === merchantId);
        return member && "membershipVersion" in member && member.membershipVersion === membershipVersion
          && permits(principal, rows, document, merchantId) && permits(principal, rows, container, merchantId);
      }
      if (!current() || !authorized((await readTeam(merchantId, accountId)).memberships) || !current()) return [];

      const check = scope(typeof connect === "function" ? "session_user::text" : "souqak.shopper_id()");
      const transaction: Transaction = work => inAccountScope(connect,
        { accountId, merchantId, readOnly: true, end: "COMMIT" },
        async query => {
          async function verify(ids: string[]) {
            if (!current()) throw denied;
            const result = await query(check, [accountId, merchantId, document, container, ids]);
            if (result.rows.length !== 1 || result.rows[0]?.ok !== true || !current()) throw denied;
          }
          await verify([]);
          const result = await work(async (sql, args) => {
            const response = await query(sql, args);
            const rows = response.rows.map(({ id, mediaType, bytes }) => {
              if (typeof id !== "string" || typeof mediaType !== "string" || typeof bytes !== "number")
                throw new Error("Invalid reference");
              return { id, mediaType, bytes };
            });
            // A fresh snapshot catches withdrawal, expiry, link and grant loss.
            await verify(rows.map(row => row.id));
            return { rows, rowCount: response.rowCount };
          });
          if (!current()) throw denied;
          return result;
        });

      const reader = createDocumentReader(transaction, merchantId);
      async function load() {
        if (id === null) return reader.list(parent);
        const row = await reader.read(parent, id);
        return row ? [row] : [];
      }
      const rows = await load();
      if (!rows.length || !current()) return [];
      const checked = await load();
      if (checked.length !== rows.length || checked.some((row, i) =>
        row.id !== rows[i]?.id || row.bytes !== rows[i]?.bytes || row.mediaType !== rows[i]?.mediaType)) return [];
      const fresh = await readTeam(merchantId, accountId);
      return authorized(fresh.memberships) && current() ? checked : [];
    } catch (error) {
      if (error === denied) return [];
      throw new Error("Documents unavailable");
    }
  }

  return {
    list: (session: string, generation: unknown, parent: Parent) => find(session, generation, parent, null),
    async read(session: string, generation: unknown, parent: Parent, id: string) {
      if (typeof id !== "string") return null;
      return (await find(session, generation, parent, id))[0] ?? null;
    },
  };
}
