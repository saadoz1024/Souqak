import { permits, type Membership } from "../membership.ts";
import type { createActorResolver } from "./actor.ts";
import { readDashboard, type DashboardTransaction } from "./dashboard-repository.ts";

type Authority = Pick<ReturnType<typeof createActorResolver>, "resolveSelection">;
type TeamSnapshot = { memberships: readonly Membership[] };
type Connection = {
  query: DashboardTransaction["query"];
  release(discard: boolean): void | Promise<void>;
};

const riyadh = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Riyadh" });

// A second READ COMMITTED snapshot catches database revocation during projection.
const stillAllowed = `
  SELECT NULL AS id WHERE NOT EXISTS (
    SELECT FROM unnest($4::text[]) AS required(tab)
    WHERE (dashboard.reader($1,$2,required.tab) = $3::text) IS NOT TRUE
  )`;

/** Server composition only. Lease an exclusive idle non-owner, non-BYPASSRLS
 * connection authenticated as the resolved account. Destroy on discard.
 * readTeam must read the selected merchant's trusted TEAM repository anew
 * on a separate connection. SQL and TEAM each cover their last statement
 * snapshot. Changes after either snapshot may miss this response. */
export function createDashboardService(actor: Authority, connect: (accountId: string) => Promise<Connection>,
  readTeam: (merchantId: string) => Promise<TeamSnapshot>,
  clock: () => number = Date.now) {
  if (typeof readTeam !== "function") throw new Error("Durable team reader required");
  return async function read(session: string, generation: unknown, input: unknown) {
    try {
      const selected = actor.resolveSelection(session, generation);
      if (typeof selected?.membershipVersion !== "string" || !selected.membershipVersion) return null;
      const { accountId, merchantId, membershipVersion } = selected;
      function current() {
        const live = actor.resolveSelection(session, generation);
        return live?.accountId === accountId && live.merchantId === merchantId
          && live.membershipVersion === membershipVersion;
      }

      function matchesTeam({ memberships }: TeamSnapshot) {
        if (!Array.isArray(memberships)) return false;
        const member: Membership | undefined = memberships.find(row =>
          row?.userId === accountId && row.merchantId === merchantId);
        if (!member || !("membershipVersion" in member) || member.membershipVersion !== membershipVersion) return false;
        // Mirror J2's usable grant check. Only SQL determines home and tab access.
        const grant = member.permissions?.[0];
        return typeof grant === "string" && permits({ userId: accountId, merchantId }, memberships, grant, merchantId);
      }

      if (!matchesTeam(await readTeam(merchantId)) || !current()) return null;
      const db = await connect(accountId);
      let discard = true;
      let home;
      try {
        await db.query("BEGIN ISOLATION LEVEL READ COMMITTED READ ONLY", []);
        try {
          await db.query("SELECT set_config('souqak.merchant_id',$1,true)", [merchantId]);
          if (!current()) return null;
          home = await readDashboard({
            accountId, merchantId, asOf: riyadh.format(clock()), query: db.query.bind(db),
          }, input);
          if (!home || !current()) return null;
          const check = await db.query(stillAllowed, [merchantId, home.area, accountId, home.tabs.map(t => t.id)]);
          if (check.rows.length !== 1) return null;
        } finally {
          // End every read the same way and clear transaction-local scope.
          await db.query("ROLLBACK", []);
          discard = false;
        }
      } finally {
        await db.release(discard);
      }
      if (!current()) return null;
      return matchesTeam(await readTeam(merchantId)) && current() ? home : null;
    } catch {
      throw new Error("Dashboard unavailable");
    }
  };
}
