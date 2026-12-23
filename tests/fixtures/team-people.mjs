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
