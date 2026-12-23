// The embedded database for tests/account-security.mjs and tests/account-security-routes.mjs, with
// the app's limited login. Synthetic people only.
import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { createDatabase } from "../../lib/server/db.ts";
import { prepare } from "./app-database.mjs";
import { embeddedPool } from "./embedded-pool.mjs";

export async function openSecurityDatabase() {
  const pglite = new PGlite();
  await prepare({ exec: sql => pglite.exec(sql), query: (sql, values) => pglite.query(sql, values) },
    randomUUID(), randomUUID());
  await pglite.exec(`SET ROLE sq_owner;
    -- Stands in for the SQL of the pieces with phone and payout.
    CREATE SCHEMA other_piece; GRANT USAGE ON SCHEMA other_piece TO sq_shopper;
    CREATE TABLE other_piece.payout (owner_id text, account text);
    CREATE FUNCTION other_piece.may_change(step text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
      SET search_path = pg_catalog, pg_temp AS 'SELECT souqak.password_confirmed(step)';
    CREATE FUNCTION other_piece.set_payout(account text) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER
      SET search_path = pg_catalog, pg_temp AS $$
    BEGIN
      IF NOT souqak.password_confirmed('payout') THEN RETURN false; END IF;
      INSERT INTO other_piece.payout VALUES (souqak.request_user(), account);
      RETURN true;
    END $$;
    RESET ROLE`);
  const { pool, as } = embeddedPool(pglite, "souqak_app");
  return {
    database: createDatabase(pool),
    as,
    /** The kinds this person was told about, oldest first. */
    notices: async id => (await as(null,
      "SELECT kind, subject_id, step FROM souqak.notifications WHERE person_id = $1 ORDER BY step::bigint", [id])),
    /** Makes every notice for this person fail. */
    breakNotices: id => as(null, `ALTER TABLE souqak.notifications
      ADD CONSTRAINT broken_for_test CHECK (person_id <> '${id}') NOT VALID`),
    mendNotices: () => as(null, "ALTER TABLE souqak.notifications DROP CONSTRAINT broken_for_test"),
    close: () => pglite.close(),
  };
}
