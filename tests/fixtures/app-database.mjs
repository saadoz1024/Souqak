// Synthetic people and shops for tests/app-database.mjs and tests/app-database-native.mjs.
import { randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { createAuth } from "../../lib/server/auth.ts";

const migrations = new URL("../../db/migrations/", import.meta.url);

/** Two signed-in customers. Their account IDs are the persons in the database. */
export function customers() {
  let code;
  const auth = createAuth(Date.now, (_, __, proof) => { code = proof; });
  const [a, b] = [0, 1].map(() => {
    const email = randomUUID() + "@example.invalid";
    const password = randomUUID();
    if (!auth.register(email, password).ok || !auth.confirm(code).ok) throw Error("Fixture customer");
    const { session } = auth.signIn(email, password);
    return { session, id: auth.resolve(session).accountId };
  });
  return { auth, a, b };
}

/** Logins that lib/server/db.ts must refuse, besides the superuser. */
export const refusedLogins = ["owner_login", "bypass_login", "legacy_login", "maker_login",
  "backup_member", "publish_member", "writer_member"];

/**
 * Migrates as an ordinary owner, then provisions the logins as the migration header describes.
 * `simulatedPayment: false` leaves the payment without a company closed, as the migrations do on a server.
 */
export async function prepare({ exec, query, password, simulatedPayment = true }, a, b) {
  const secret = password ? ` PASSWORD '${password}'` : "";
  await exec(`
    CREATE ROLE sq_guest NOLOGIN; CREATE ROLE sq_publish NOLOGIN;
    CREATE ROLE sq_member NOLOGIN; CREATE ROLE sq_shopper NOLOGIN;
    CREATE ROLE sq_accounts NOLOGIN;
    CREATE ROLE sq_worker NOLOGIN; CREATE ROLE sq_payments NOLOGIN;
    CREATE ROLE sq_owner NOLOGIN;
    GRANT sq_publish TO sq_owner WITH INHERIT FALSE, SET TRUE;
    -- PostgreSQL makes whoever creates a role a member of it, without its rights.
    CREATE ROLE maker_login LOGIN CREATEROLE${secret} IN ROLE sq_shopper, sq_member;
    SET ROLE maker_login; CREATE ROLE sq_app NOLOGIN; RESET ROLE;
    ALTER ROLE maker_login NOCREATEROLE;
    DO $$ BEGIN EXECUTE format('ALTER DATABASE %I OWNER TO sq_owner', current_database()); END $$;
    SET ROLE sq_owner`);
  for (const file of (await readdir(migrations)).filter(name => name.endsWith(".sql")).sort())
    await exec(await readFile(new URL(file, migrations), "utf8"));
  await exec(`RESET ROLE;
    GRANT sq_guest, sq_member, sq_shopper, sq_accounts TO sq_app WITH INHERIT TRUE, SET FALSE;
    CREATE ROLE souqak_app LOGIN${secret} IN ROLE sq_app;
    CREATE ROLE legacy_login LOGIN${secret} IN ROLE sq_shopper, sq_member;
    CREATE ROLE unmapped_login LOGIN${secret} IN ROLE sq_shopper, sq_member;
    CREATE ROLE owner_login LOGIN${secret} IN ROLE sq_app, sq_owner;
    CREATE ROLE bypass_login LOGIN BYPASSRLS${secret} IN ROLE sq_app;
    CREATE ROLE sq_backup NOLOGIN BYPASSRLS;
    CREATE ROLE backup_member LOGIN${secret} IN ROLE sq_app, sq_backup;
    CREATE ROLE publish_member LOGIN${secret} IN ROLE sq_app, sq_publish;
    CREATE ROLE writer_member LOGIN${secret} IN ROLE sq_app, pg_write_all_data;
    INSERT INTO souqak.stores VALUES ('shop-a',true),('shop-b',true);
    INSERT INTO souqak.identities VALUES ('legacy','legacy_login')`);
  if (simulatedPayment) await exec("GRANT EXECUTE ON FUNCTION souqak.settle_simulated_payment(text,text) TO sq_app");
  // App people have no database login of their own, so no principal.
  await query("INSERT INTO souqak.identities (user_id) VALUES ($1),($2)", [a, b]);

  for (const [person, shop] of [[a, "shop-a"], [b, "shop-b"]]) {
    const version = shop + "-v1";
    await query(`INSERT INTO souqak.memberships VALUES ($1,$2,true,
      ARRAY['vendor.catalog.read','vendor.catalog.publish'])`, [person, shop]);
    for (const [suffix, published] of [["-cup", true], ["-draft", false]])
      await query(`INSERT INTO souqak.products
        VALUES ($1,$2,$1,$3,'a','b','c','d','cat','brand',101,110,4,'store',7)`, [shop + suffix, shop, published]);
    await query("INSERT INTO team_private.state (merchant_id, payload) VALUES ($1,$2)", [shop,
      JSON.stringify({ members: [[person, { membershipVersion: version }]], pending: [], events: [] })]);
    for (const right of ["read", "adjust"])
      await query("INSERT INTO inventory.entitlements VALUES ($1,$2,$3,$4)", [person, shop, version, "inventory." + right]);
    await query("INSERT INTO inventory.stock (product_id, merchant_id, on_hand, revision) VALUES ($1,$2,7,1)",
      [shop + "-cup", shop]);
    for (const right of ["read", "save"])
      await query("INSERT INTO appearance_private.entitlements VALUES ($1,$2,$3,$4)",
        [person, shop, version, "appearance." + right]);
    await query("INSERT INTO appearance_private.publish_entitlements VALUES ($1,$2,$3)", [person, shop, version]);
    await query("INSERT INTO inventory.basket_stock_entitlements VALUES ($1,$2,'shopper.stock.reserve')", [person, shop]);
    for (const tab of ["home", "orders"])
      await query("INSERT INTO dashboard.entitlements VALUES ($1,$2,'vendor',$3)", [person, shop, tab]);
    await query(`INSERT INTO dashboard.activity
      VALUES ($1,'vendor','orders',$2,'new','2026-12-01','a','b','c','d',1,1,true)`, [shop, shop + "-order"]);
  }
}
