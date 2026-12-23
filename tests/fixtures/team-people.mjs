// Accounts and an approved store for the tests of a store's people. Synthetic data only.
import { createHash, randomUUID } from "node:crypto";

/** A confirmed account with this address. Answers its id. */
export async function addAccount({ db }, email) {
  const id = randomUUID();
  await db.query("INSERT INTO souqak.identities (user_id) VALUES ($1)", [id]);
  await db.query(`INSERT INTO auth_private.accounts (id, email_key, salt, hash, kdf_n, kdf_r, kdf_p)
    VALUES ($1, $2, decode(repeat('00',16),'hex'), decode(repeat('00',64),'hex'), 32768, 8, 1)`,
  [id, createHash("sha256").update(email).digest("hex")]);
  return id;
}

/** What Souqak's approval does: the store, its owner's rights and the team record. */
export async function approveStore({ db }, store, owner, kind = "vendor") {
  const steps = { person: { fullName: "Owner Example", phone: "+966500000000", language: "en" },
    store: { name: `Shop ${store}`, link: store, description: "x" }, documents: [] };
  await db.query("INSERT INTO service_private.applications (id, person, kind, steps) VALUES ($1,$2,$3,$4)",
    [randomUUID(), owner, kind, steps]);
  await db.query("SELECT service_private.create_business(a) FROM service_private.applications a WHERE a.link=$1", [store]);
}

/** The team record of stores that a test made by hand: { store: [accounts of its owners] }. */
export async function nameOwners(query, stores) {
  for (const [store, owners] of Object.entries(stores)) {
    await query("DELETE FROM team_private.state WHERE merchant_id = $1", [store]);
    await query(`INSERT INTO team_private.state (merchant_id, payload) VALUES ($1, jsonb_build_object('pending', '[]'::jsonb,
      'events', '[]'::jsonb, 'members', (SELECT jsonb_agg(jsonb_build_array(m.user_id, jsonb_build_object('permissions', m.permissions,
        'manage', true, 'owner', true, 'membershipVersion', gen_random_uuid()::text))) FROM souqak.memberships m
        WHERE m.merchant_id = $1 AND m.user_id = ANY($2::text[]))))`, [store, owners]);
  }
}
