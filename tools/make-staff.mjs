// Gives a person who has a confirmed account rights as Souqak staff. The first person who may approve
// stores can only come from here: the website lets nobody give a right they do not hold.
//
//   node tools/make-staff.mjs <email or account id> --all
//   node tools/make-staff.mjs <email or account id> staff.application.read staff.application.review
//
// Only the owner of the database can run it, with SOUQAK_OWNER_DATABASE_URL as in tools/migrate.mjs.
// There is no web address for it. Every right given is one line in service_private.history, as when
// staff give each other rights. It only gives. Rights are taken away on the website.
import { createHash } from "node:crypto";
import { normalizeEmail } from "../lib/server/auth.ts";
import { commit, connectAsOwner, report } from "./migrate.mjs";

/** Returns the account id and the rights that are new. Throws, with nothing changed, when refused. */
export async function makeStaff(who, wanted, env = process.env) {
  const { client } = await connectAsOwner(env);
  try {
    await client.query(`BEGIN; SET LOCAL search_path = pg_catalog, pg_temp; SET LOCAL lock_timeout = '10s'`);
    const { rows: [table] } = await client.query(`
      SELECT o.rolname AS owner, pg_has_role(session_user, o.oid, 'SET') AS allowed
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace JOIN pg_roles o ON o.oid = c.relowner
      WHERE n.nspname = 'souqak' AND c.relname = 'staff'`);
    if (!table) throw Error("This database has no table for staff. Run tools/migrate.mjs first");
    if (!table.allowed) throw Error("Only the owner of the database may do this");
    await client.query("SELECT set_config('role', $1, true)", [table.owner]);
    // The same lock as service_private.change_staff, so that both never work from old rights.
    await client.query("LOCK TABLE souqak.staff IN SHARE ROW EXCLUSIVE MODE");

    // The database keeps no address, only this hash of it, made as in lib/server/auth.ts.
    const key = createHash("sha256").update(normalizeEmail(who)).digest("hex");
    const { rows: [account] } = await client.query(`
      SELECT a.id FROM auth_private.accounts a JOIN souqak.identities i ON i.user_id = a.id
      WHERE (a.id = $1 OR a.email_key = $2) AND a.confirm_digest IS NULL`, [who, key]);
    if (!account) throw Error("There is no confirmed account with this address or id. The person registers and enters the code first");

    const { rows: known } = await client.query("SELECT name FROM souqak.permissions WHERE kind = 'staff' ORDER BY name");
    const names = known.map(row => row.name);
    const unknown = wanted === "all" ? [] : wanted.filter(name => !names.includes(name));
    if (unknown.length) throw Error(`Not a staff right: ${unknown.join(", ")}. The staff rights are ${names.join(", ")}`);

    // Rights left on a person who was switched off do not come back with a new one.
    const { rows: [staff] } = await client.query("SELECT permissions FROM souqak.staff WHERE user_id = $1 AND active", [account.id]);
    const held = staff?.permissions ?? [];
    const given = [...new Set(wanted === "all" ? names : wanted)].filter(name => !held.includes(name));
    if (given.length) {
      await client.query(`INSERT INTO souqak.staff (user_id, active, permissions) VALUES ($1, true, $2)
        ON CONFLICT (user_id) DO UPDATE SET active = excluded.active, permissions = excluded.permissions`,
      [account.id, [...held, ...given]]);
      // No person did this, so the record names the login.
      await client.query(`INSERT INTO service_private.history (about, about_id, actor, action, note)
        SELECT 'staff', $1, session_user, 'give', name FROM unnest($2::text[]) WITH ORDINALITY AS given(name, place)
        ORDER BY place`, [account.id, given]);
    }
    await commit(client);
    return { account: account.id, given, held: held.length + given.length };
  } finally {
    await client.end().catch(() => {});
  }
}

if (import.meta.main) {
  const [who, ...rights] = process.argv.slice(2);
  const all = rights.length === 1 && rights[0] === "--all";
  try {
    if (!who || who.startsWith("-") || !rights.length || !all && rights.some(name => name.startsWith("-"))) {
      throw Error("Usage: node tools/make-staff.mjs <email or account id> --all | <right> [<right> ...]");
    }
    const { account, given, held } = await makeStaff(who, all ? "all" : rights);
    console.log(given.length ? `Account ${account} got ${given.length} staff rights and now holds ${held}: ${given.join(", ")}`
      : `Account ${account} holds these rights already. Nothing has changed.`);
  } catch (error) {
    report(error);
  }
}
