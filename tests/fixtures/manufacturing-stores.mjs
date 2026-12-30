// An invented supplier with two listed factories and one that is not listed, for the tests and screen checks of the manufacturing draft.
import { randomUUID } from "node:crypto";

export const shop = "make-shop", otherShop = "make-other", rights = ["supplier.manufacturing.read", "supplier.manufacturing.write"];
const label = (ar, en) => ({ ar, en });
export const makers = {
  "sand-loom": label("منوال الرمال", "Sand Loom"), "palm-stitch": label("غرزة النخيل", "Palm Stitch"), "quiet-kiln": label("الفرن الهادئ", "Quiet Kiln"),
};

/** `admin` runs SQL as the administrator. */
export async function addManufacturing(admin) {
  for (const [id, name] of [[shop, "متجر الحياكة"], [otherShop, "متجر آخر"]])
    await admin("INSERT INTO souqak.stores (id, active, kind, label) VALUES ($1,true,'supplier',$2)", [id, name]);
  for (const [id, name] of Object.entries(makers)) {
    await admin("INSERT INTO souqak.stores (id, active, kind, label) VALUES ($1,true,'factory',$2)", ["fab-" + id, name.en]);
    await admin("INSERT INTO directory.profiles (merchant_id, kind, profile, active) VALUES ($1,'factory',$2,true)", ["fab-" + id,
      JSON.stringify({ id, name, city: label("جدة", "Jeddah"), products: [], capabilities: [], leadDays: 20, minimumUnits: 200 })]);
    if (id !== "quiet-kiln") await admin("UPDATE directory.profiles SET listed=true, approved_revision=revision WHERE merchant_id=$1", ["fab-" + id]);
  }
  /** The person works in the store with these rights, and may see the factories unless `directory` is false. */
  const join = async (accountId, store = shop, permissions = rights, directory = true) => {
    await admin("INSERT INTO souqak.memberships VALUES ($1,$2,true,$3)", [accountId, store, permissions]);
    if (!directory) return;
    // The directory opens only for somebody who may also see the store's home page.
    await admin("INSERT INTO dashboard.entitlements VALUES ($1,$2,'supplier','home')", [accountId, store]);
    await admin("INSERT INTO directory.entitlements VALUES ($1,$2,'supplier.factories.read')", [accountId, store]);
  };
  const addFile = async (accountId, store = shop) => {
    const id = "f-" + randomUUID();
    await admin(`INSERT INTO souqak.files (id, merchant_id, purpose, name, media_type, bytes, sha256, storage_key, scan, uploaded_by, upload_key)
      VALUES ($1,$2,'manufacturing-attachment','drawing.pdf','application/pdf',1000,$3,$4,'clean',$5,$6)`, [id, store, "a".repeat(64), randomUUID(), accountId, randomUUID()]);
    return id;
  };
  return { join, addFile };
}

/** Everything that a factory or anybody else could notice. Drafts alone leave all of it at zero. */
export const factoryWork = `SELECT (SELECT count(*)::int FROM manufacturing.offers) AS offers, (SELECT count(*)::int FROM manufacturing.batches) AS batches,
  (SELECT count(*)::int FROM souqak.notifications) AS notifications, (SELECT count(*)::int FROM souqak.simulated_outbox) AS letters,
  (SELECT count(*)::int FROM manufacturing.events WHERE offer_id IS NOT NULL OR action NOT IN ('create','edit')) AS steps`;
export const noWork = { offers: 0, batches: 0, notifications: 0, letters: 0, steps: 0 };
