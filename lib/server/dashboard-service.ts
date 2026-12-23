import { permits, type Membership } from "../membership.ts";
import { inAccountScope, type AccountSource } from "./account-scope.ts";
import type { createActorResolver } from "./actor.ts";
import { readDashboard, type DashboardTransaction } from "./dashboard-repository.ts";

type Authority = Pick<ReturnType<typeof createActorResolver>, "resolveSelection">;
type TeamSnapshot = { memberships: readonly Membership[] };
const riyadh = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Riyadh" });

// A second READ COMMITTED snapshot catches database revocation during projection.
const stillAllowed = `
  SELECT NULL AS id WHERE NOT EXISTS (
    SELECT FROM unnest($4::text[]) AS required(tab)
    WHERE (dashboard.reader($1,$2,required.tab) = $3::text) IS NOT TRUE
  )`;

/** Server composition only. connect is the app's database, or leases an exclusive idle
 * non-owner, non-BYPASSRLS connection authenticated as the resolved account, destroyed on
 * discard. readTeam must read the selected merchant's trusted TEAM anew
 * on a separate connection. SQL and TEAM each cover their last statement
 * snapshot. Changes after either snapshot may miss this response. */
export function createDashboardService(actor: Authority, connect: AccountSource<DashboardTransaction["query"]>,
  readTeam: (merchantId: string, accountId: string) => Promise<TeamSnapshot>,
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

      if (!matchesTeam(await readTeam(merchantId, accountId)) || !current()) return null;
      const home = await inAccountScope(connect, { accountId, merchantId, readOnly: true, end: "ROLLBACK" },
        async query => {
          if (!current()) return null;
          const found = await readDashboard({
            accountId, merchantId, asOf: riyadh.format(clock()), query,
          }, input);
          if (!found || !current()) return null;
          const check = await query(stillAllowed, [merchantId, found.area, accountId, found.tabs.map(t => t.id)]);
          return check.rows.length === 1 ? found : null;
        });
      if (!home) return null;
      if (!current()) return null;
      return matchesTeam(await readTeam(merchantId, accountId)) && current() ? home : null;
    } catch {
      throw new Error("Dashboard unavailable");
    }
  };
}
