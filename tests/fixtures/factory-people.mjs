// Invented factories and the suppliers who ask them, for tests and local screen checks. The public profiles are written and
// listed with the app's own functions, so a page finds here what it would find after a real factory has agreed to be listed.
import { randomBytes, randomUUID } from "node:crypto";
import { createPostgresAccountStore } from "../../lib/server/account-store.ts";
import { createStoredAuth } from "../../lib/server/auth.ts";
import { listProfile, readProfile, saveProfile } from "../../lib/server/business-profile.ts";
import { changeManufacturing, readManufacturing } from "../../lib/server/manufacturing.ts";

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
  // Writes drafts and may not send them.
  buyerDrafts: { "ask-one": ["supplier.factory.read", "supplier.manufacturing.read", "supplier.manufacturing.write"] },
  maker: { "fab-one": making }, makerTwo: { "fab-two": making }, makerReads: { "fab-one": ["factory.request.read"] },
  // Works there and may not see the requests.
  makerWithout: { "fab-one": ["factory.report.read"] },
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
  /** One step of a request with the app's own function, on what is saved now. Without `id` it writes a new draft. */
  async function step(name, side, id, action, fields = {}, store) {
    const who = member(name, store), now = id && good(await readManufacturing(side, who, id), "Reading a request");
    // The server compares the version of what the step changes: a batch, one factory's copy, or the request.
    const offers = side === "factory" ? [now] : now?.offers ?? [], batch = offers.flatMap(offer => offer?.batches ?? []).find(one => one.id === fields.batch);
    const seen = batch ?? (action === "accept" ? offers.find(one => one.id === fields.offer) : action === "end" ? offers.find(one => ["accepted", "production"].includes(one.status)) : now);
    return good(await changeManufacturing(side, who, id, { key: randomUUID(), ...(id && { action, revision: seen.revision }), ...fields }), action ?? "A new draft");
  }
  const day = days => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
  const way = ["draft", "sent", "review", "ready", "quoted", "accepted", "planned", "finished", "handed", "received", "completed"];
  /** A request of the first supplier to the first factory, brought as far as `until` says. Answers both ids. */
  async function request(until, fields = {}, store = "ask-one") {
    const buyer = store === "ask-empty" ? "buyerTwo" : "buyer", far = way.indexOf(until), made = await step(buyer, "supplier", null, undefined, {
      factories: [ids["fab-one"]], category: { ar: "أثاث", en: "Furniture" }, productType: { ar: "كراسٍ", en: "Chairs" }, quantity: 100, speed: "normal", packaging: "basic", ...fields }, store);
    if (far < 1) return { id: made.id, number: made.number };
    const { offers: [{ id: offer }] } = await step(buyer, "supplier", made.id, "send", {}, store), maker = (action, more) => step("maker", "factory", offer, action, more);
    if (far >= 2) await maker("review");
    if (far >= 3) await maker("ready");
    if (far >= 4) await maker("quote", { quantity: made.specification.quantity, totalMinor: 1_250_000, currency: "SAR", readyOn: day(40) });
    if (far >= 5) await step(buyer, "supplier", made.id, "accept", { offer }, store);
    if (far >= 6) {
      const { batches: [batch] } = await maker("plan", { quantity: made.specification.quantity, steps: [{ name: { ar: "قص", en: "Cutting" }, startsOn: day(1), endsOn: day(3) }, { name: { ar: "تجميع", en: "Assembly" }, startsOn: day(4), endsOn: day(9) }] });
      if (far >= 7) for (const one of batch.steps) for (const action of ["start", "finish"]) await maker(action, { batch: batch.id, step: one.number });
      if (far >= 8) await maker("handover", { batch: batch.id, quantity: batch.quantity });
      if (far >= 9) await step(buyer, "supplier", made.id, "receive", { batch: batch.id, accepted: batch.quantity, damaged: 0 }, store);
    }
    return { id: made.id, number: made.number, offer };
  }
  return { people, member, ids, step, request };
}
