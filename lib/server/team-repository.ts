import { privateActions } from "../membership.ts";
import { teamEngine } from "./team.ts";
import type { SessionResolver } from "./auth.ts";
import type { Database } from "./db.ts";

type Engine = ReturnType<typeof teamEngine>;
type Seeds = Parameters<typeof teamEngine>[2];
type Snapshot = ReturnType<Engine["snapshot"]>;
type Client = {
  query(sql: string, values?: unknown[]): Promise<{ rows: Record<string, unknown>[]; rowCount: number | null }>;
  release(destroy?: boolean): void;
};
type Pool = { connect(): Promise<Client> };

/**
 * The team reader for the services on the app's database: only the person's own place in the team,
 * which is all they compare. The account comes from the checked session, never from a request.
 */
export function createOwnTeamReader(db: Database) {
  return async function readTeam(merchantId: string, accountId: string) {
    const { rows } = await db.query({ personId: accountId, businessId: merchantId },
      "SELECT souqak.my_team_place($1) AS place", [merchantId], { readOnly: true });
    const place = rows[0]?.place as { permissions: string[] | null; membershipVersion: string } | null | undefined;
    return { memberships: place ? [{
      userId: accountId, merchantId, active: true, membershipVersion: place.membershipVersion,
      // As in request.ts: a name this code does not know yet opens nothing and spoils nothing.
      permissions: (place.permissions ?? []).filter(name => privateActions.has(name)),
    }] : [] };
  };
}

// Dedicated owner pool and merchant binding are server configuration. Reads are for
// trusted server consumers only. Never serialize this object or its audit to clients.
export function createTeamRepository(pool: Pool, auth: SessionResolver, merchantId: string,
  clock: () => number, deliver: (recipient: string, code: string) => boolean) {
  if (typeof merchantId !== "string" || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(merchantId))
    throw Error("Invalid business");

  async function transaction<T>(run: (client: Client) => Promise<T>): Promise<T> {
    let client: Client | undefined;
    let discard = false;
    try {
      client = await pool.connect();
      await client.query("BEGIN");
      const result = await run(client);
      await client.query("COMMIT");
      return result;
    } catch {
      discard = true;
      try { await client?.query("ROLLBACK"); } catch { /* discard broken connection */ }
      throw Error("Team unavailable");
    } finally {
      client?.release(discard);
    }
  }

  function initialize(seeds: Seeds) {
    const payload = teamEngine(auth, merchantId, seeds, clock, () => false).snapshot();
    return transaction(async client => {
      const result = await client.query(
        "INSERT INTO team_private.state (merchant_id, payload) VALUES ($1, $2) ON CONFLICT DO NOTHING",
        [merchantId, JSON.stringify(payload)]);
      return result.rowCount === 1;
    });
  }

  async function load(client: Client, lock: boolean) {
    const { rows } = await client.query(
      "SELECT revision::text, payload FROM team_private.state WHERE merchant_id = $1"
      + (lock ? " FOR UPDATE" : ""), [merchantId]);
    const row = rows[0];
    if (!row || typeof row.revision !== "string" || !row.payload) throw Error("Missing team");
    return { revision: row.revision, stored: row.payload as Snapshot };
  }

  function read() {
    return transaction(async client => {
      const { revision, stored } = await load(client, false);
      const { team } = teamEngine(auth, merchantId, [], clock, () => false, stored);
      return { revision, memberships: team.memberships(), audit: team.audit() };
    });
  }

  async function write(apply: (team: Engine["team"]) => boolean, expected?: { revision: string },
    onCommit = deliver) {
    let delivery: (() => boolean) | undefined;
    const committed = await transaction(async client => {
      const { revision, stored } = await load(client, true);
      if (expected && revision !== expected.revision) return false;
      const engine = teamEngine(auth, merchantId, [], clock, (id, proof) => {
        delivery = () => onCommit(id, proof);
        return true;
      }, stored);
      if (!apply(engine.team)) return false;
      const result = await client.query(
        `UPDATE team_private.state SET payload = $2, revision = revision + 1
         WHERE merchant_id = $1 AND revision = $3`,
        [merchantId, JSON.stringify(engine.snapshot()), revision]);
      if (result.rowCount !== 1) throw Error("Write failed");
      return true;
    });
    // One synchronous synthetic inbox attempt. Never retry an uncertain delivery.
    if (committed && delivery) {
      try {
        if (delivery() !== true) throw Error();
      } catch {
        throw Error("Invitation committed, delivery uncertain");
      }
    }
    return committed;
  }

  return {
    initialize, read,
    readOwnerReview: (session: string) => transaction(async client => {
      const { revision, stored } = await load(client, false);
      const { team } = teamEngine(auth, merchantId, [], clock, () => false, stored);
      const review = team.ownerReview(session);
      return review && { revision, ...review };
    }),
    changeForOwnerReview: (revision: string, session: string, target: string, permissions: string[]) =>
      write(team => team.ownerReview(session)?.people.some(person => person.id === target && person.editable) === true
        && team.change(session, target, { permissions, owner: false, manage: false }), { revision }),
    removeForOwnerReview: (revision: string, session: string, target: string) =>
      write(team => team.ownerReview(session)?.people.some(person => person.id === target && person.editable) === true
        && team.remove(session, target), { revision }),
    invite: (revision: string, ...args: Parameters<Engine["team"]["invite"]>) =>
      write(team => team.invite(...args), { revision }),
    async issueInvitation(...args: Parameters<Engine["team"]["issueInvitation"]>) {
      let proof: string | null = null;
      await write(team => team.issueInvitation(...args), undefined, (_recipient, code) => {
        proof = code;
        return true;
      });
      return proof;
    },
    accept: (revision: string, ...args: Parameters<Engine["team"]["accept"]>) =>
      write(team => team.accept(...args), { revision }),
    // The proof is consumed against the latest locked state. Recipients have no team revision.
    acceptInvitation: (...args: Parameters<Engine["team"]["accept"]>) =>
      write(team => team.accept(...args)),
    cancel: (revision: string, ...args: Parameters<Engine["team"]["cancel"]>) =>
      write(team => team.cancel(...args), { revision }),
    change: (revision: string, ...args: Parameters<Engine["team"]["change"]>) =>
      write(team => team.change(...args), { revision }),
    remove: (revision: string, ...args: Parameters<Engine["team"]["remove"]>) =>
      write(team => team.remove(...args), { revision }),
  };
}
