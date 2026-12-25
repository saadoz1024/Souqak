// Invented factories and the suppliers who ask them, for tests and local screen checks. The public profiles are written and
// listed with the app's own functions, so a page finds here what it would find after a real factory has agreed to be listed.
import { randomBytes } from "node:crypto";
import { createPostgresAccountStore } from "../../lib/server/account-store.ts";
import { createStoredAuth } from "../../lib/server/auth.ts";
import { listProfile, readProfile, saveProfile } from "../../lib/server/business-profile.ts";

const profile = side => [`${side}.profile.read`, `${side}.profile.write`, `${side}.profile.list`];
const asking = ["supplier.factory.read", "supplier.favorite.own", "supplier.manufacturing.read", "supplier.manufacturing.write",
  "supplier.manufacturing.send", "supplier.manufacturing.accept", "supplier.manufacturing.receive", ...profile("supplier")];
const making = ["factory.request.read", "factory.attachment.read", "factory.request.quote", "factory.request.reject", "factory.production.plan",
  "factory.production.progress", "factory.production.handover", "factory.report.read", ...profile("factory")];
const stores = { "ask-one": ["supplier", "مورد مخترع"], "ask-empty": ["supplier", "مورد مخترع بلا طلبات"], "fab-one": ["factory", "مصنع مخترع"], "fab-two": ["factory", "Invented factory two"] };
const cast = {
  buyer: { "ask-one": asking }, buyerEmpty: { "ask-empty": asking }, buyerTwo: { "ask-one": asking, "ask-empty": asking },
  // Reads the factories and may neither keep nor ask one.
  buyerReads: { "ask-one": ["supplier.factory.read"] }, buyerWithout: { "ask-one": ["supplier.quote.read"] },
  maker: { "fab-one": making }, makerTwo: { "fab-two": making }, makerReads: { "fab-one": ["factory.request.read"] },
};
/** The second factory has written everything in one language where the server allows it. */
export const profiles = {
  "ask-one": { name: { ar: "مورد مخترع", en: "Invented supplier" }, city: { ar: "جدة", en: "Jeddah" }, category: { ar: "أثاث", en: "Furniture" },
    products: [{ ar: "كراسٍ", en: "Chairs" }], minimumHalalas: 0 },
  "fab-one": { name: { ar: "مصنع مخترع", en: "Invented factory one" }, city: { ar: "الرياض", en: "Riyadh" }, leadDays: 20, minimumUnits: 54,
    products: [{ ar: "كراسٍ", en: "Chairs" }, { ar: "طاولات", en: "Tables" }], capabilities: [{ ar: "نجارة", en: "Carpentry" }] },
  "fab-two": { name: { ar: "مصنع مخترع ثانٍ", en: "Invented factory two" }, city: { ar: "الدمام", en: "Dammam" }, leadDays: 1, minimumUnits: 1000,
    products: [{ ar: "قمصان", en: "Shirts" }], capabilities: [{ ar: "طباعة", en: "Printing" }] },
};
const good = (result, what) => { if (!result.ok) throw Error(`${what}: ${JSON.stringify(result)}`); return result.value; };

export async function addFactories({ as, database }) {
  let code;
  const auth = createStoredAuth(Date.now, (_to, _purpose, proof) => { code = proof; }, createPostgresAccountStore((sql, values) => database.query(null, sql, values)));
  for (const [id, [kind, label]] of Object.entries(stores)) await as(null, "INSERT INTO souqak.stores (id, active, kind, label) VALUES ($1,true,$2,$3)", [id, kind, label]);
  const people = {};
  for (const [name, works] of Object.entries(cast)) {
    const email = `${name.toLowerCase()}@example.test`, password = randomBytes(24).toString("hex");
    if (!(await auth.register(email, password)).ok || !(await auth.confirm(code, password)).ok) throw Error(`Test person ${name}`);
    const login = await auth.signIn(email, password), { accountId } = await auth.resolve(login.session);
    await auth.signOut(login.session);
    await as(null, "INSERT INTO souqak.identities (user_id) VALUES ($1) ON CONFLICT DO NOTHING", [accountId]);
    for (const [store, permissions] of Object.entries(works)) await as(null, "INSERT INTO souqak.memberships VALUES ($1,$2,true,$3)", [accountId, store, permissions]);
    people[name] = { email, password, accountId };
  }
  const member = (name, store = Object.keys(cast[name])[0]) => {
    const { accountId } = people[name], identity = { personId: accountId, businessId: store };
    return { accountId, merchantId: store, memberships: [{ userId: accountId, merchantId: store, active: true, permissions: cast[name][store] ?? [] }],
      query: (sql, values) => database.query(identity, sql, values), transaction: work => database.transaction(identity, work) };
  };
  /** The public id of each business, which is not the id of its store. */
  const ids = {};
  for (const [name, store, side] of [["buyer", "ask-one", "supplier"], ["maker", "fab-one", "factory"], ["makerTwo", "fab-two", "factory"]]) {
    const who = member(name, store), { revision } = good(await readProfile(who, side), "Reading a profile");
    const saved = good(await saveProfile(who, side, revision, profiles[store]), "Writing a profile");
    ids[store] = good(await listProfile(who, side, saved.revision), "Listing a profile").publicId;
  }
  return { people, member, ids };
}
