// Invented suppliers, traders and quotes in every state. They join the people of test-people.mjs, for tests and local
// screen checks. The quotes come from the app's own functions. The public profile of a supplier is written straight into
// the test database, because the app cannot make one yet.
import { randomBytes, randomUUID } from "node:crypto";
import { createPostgresAccountStore } from "../../lib/server/account-store.ts";
import { createStoredAuth } from "../../lib/server/auth.ts";
import { changeQuote, readQuote } from "../../lib/server/quotes.ts";
import { form, value } from "./product-options.mjs";

const all = ["supplier.order.read", "supplier.order.accept", "supplier.order.ship",
  "supplier.quote.read", "supplier.quote.write", "supplier.quote.send", "supplier.quote.decline"];
const buying = ["vendor.order.read", "vendor.order.receive", "vendor.quote.read", "vendor.quote.request", "vendor.quote.accept", "vendor.favorite.own"];
const cast = {
  supplier: { "sup-one": all }, supplierReads: { "sup-one": ["supplier.order.read"] },
  supplierEmpty: { "sup-empty": all }, supplierTwo: { "sup-one": all, "sup-empty": all }, supplierWithout: { "sup-one": ["supplier.quote.read"] },
  // Writes quotes and may not send them.
  supplierWriter: { "sup-one": ["supplier.quote.read", "supplier.quote.write"] },
  keeper: { "sup-one": ["vendor.taxonomy.write", "vendor.taxonomy.publish", "supplier.catalog.write", "supplier.catalog.publish", "supplier.stock.write"] },
};
const traders = { "trader-1": "متجر الخليج للأثاث المنزلي", "trader-2": "Najd Home", "trader-3": "بيت الضيافة",
  ...Object.fromEntries(Array.from({ length: 11 }, (_, n) => [`trader-${n + 4}`, `متجر تجريبي ${n + 4}`])) };
cast.trader = Object.fromEntries(Object.keys(traders).map(id => [id, buying]));
const goods = { "oak-chair": ["كرسي خشب بلوط", "Oak chair", 24000], "linen-sheet": ["ملاءة كتان", "Linen sheet", 9050], "desk-lamp": ["مصباح مكتب", "Desk lamp", 11900] };
const notes = "يرجى التغليف بعناية\nالتسليم صباحًا";
const day = shift => new Date(Date.now() + shift * 86_400_000 + 3 * 3_600_000).toISOString().slice(0, 10);
const good = result => { if (!result.ok) throw Error("Test quote: " + JSON.stringify(result)); return result.value; };

export async function addSuppliers({ as, database }) {
  let code;
  const auth = createStoredAuth(Date.now, (_to, _purpose, proof) => { code = proof; },
    createPostgresAccountStore((sql, values) => database.query(null, sql, values)));
  for (const id of ["sup-one", "sup-empty"]) await as(null, "INSERT INTO souqak.stores (id, active, kind, label) VALUES ($1,true,'supplier',$2)", [id, id === "sup-one" ? "مصنع الشمال للتوريد" : "مورد جديد"]);
  for (const [id, label] of Object.entries(traders)) await as(null, "INSERT INTO souqak.stores (id, active, kind, label) VALUES ($1,true,'vendor',$2)", [id, label]);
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
  const member = (name, store) => {
    const { accountId } = people[name], identity = { personId: accountId, businessId: store };
    return { accountId, merchantId: store, memberships: [{ userId: accountId, merchantId: store, active: true, permissions: cast[name][store] ?? [] }],
      query: (sql, values) => database.query(identity, sql, values), transaction: work => database.transaction(identity, work) };
  };
  await as(null, "INSERT INTO directory.profiles (merchant_id, kind, profile, active) VALUES ('sup-one','supplier',$1,true)",
    [JSON.stringify({ id: "north-supply", name: { ar: "مصنع الشمال للتوريد", en: "North Supply" }, city: { ar: "جدة", en: "Jeddah" },
      category: { ar: "أثاث", en: "Furniture" }, products: [], rating: 4, minimumHalalas: 0 })]);
  await as(null, "UPDATE directory.profiles SET listed = true, approved_revision = revision WHERE merchant_id='sup-one'");
  for (const [id, [ar, en, price]] of Object.entries(goods))
    await as(null, `INSERT INTO souqak.products (id, merchant_id, slug, published, name_ar, name_en, description_ar, description_en, category,
      brand, price_halalas, original_halalas, rating, store_label, cost_halalas) VALUES ($1,'sup-one',$1,true,$2,$3,'وصف','Text','home','brand',$4,$4,4,'store',100)`, [id, ar, en, price]);

  const seller = member("supplier", "sup-one");
  /** A quote that stands where `state` says. `n` chooses the trader. */
  async function quote(state, n = 0, lines = [{ productId: "oak-chair", quantity: 12 }, { productId: "linen-sheet", quantity: 30 }]) {
    const buyer = member("trader", `trader-${n % 14 + 1}`), offer = { lines: lines.map(line => ({ ...line, unitPriceMinor: 20000 + n })), currency: "SAR", discountMinor: 0, shippingMinor: 5000, validUntil: day(9), deliveryDaysMin: 5, deliveryDaysMax: 7, notes: "" };
    if (state === "draft") return good(await changeQuote(seller, "supplier", null, { action: "draft", key: randomUUID(), traderId: "trader-1", offer: { ...offer, shippingMinor: null, validUntil: null } })).quote.id;
    const { id } = good(await changeQuote(buyer, "vendor", null, { action: "send", key: randomUUID(), supplierId: "north-supply", request: { lines, wantedBy: day(20), deliveryAddress: "الرياض 12345", notes } })).quote;
    if (state === "requested") return id;
    const step = async (who, side, action, more = {}) => good(await changeQuote(who, side, id, { action, key: randomUUID(), revision: good(await readQuote(who, side, id)).quote.revision, ...more }));
    if (state === "declined") { await step(seller, "supplier", "decline"); return id; }
    await step(seller, "supplier", "send", { offer });
    if (state === "accepted") await step(buyer, "vendor", "accept");
    // Only time does this in the app.
    if (state === "expired") await expire(id);
    return id;
  }
  // The database refuses any change of what was sent, so the test steps around its triggers.
  const expire = id => as(null, `DO $$ BEGIN SET LOCAL session_replication_role = replica;
    UPDATE sourcing.versions SET valid_until = valid_until - 30 WHERE quote_id = '${id}' AND version > 0; END $$`);
  /** More products, some with options, stock and minimums, and quotes in every state. */
  async function addQuotes() {
    for (let n = 1; n <= 24; n++) {
      const id = `lamp-${String(n).padStart(2, "0")}`;
      await as(null, `INSERT INTO souqak.products (id, merchant_id, slug, published, name_ar, name_en, description_ar, description_en, category,
        brand, price_halalas, original_halalas, rating, store_label, cost_halalas) VALUES ($1,'sup-one',$1,true,$2,$3,'وصف','Text',$4,'brand',$5,$5,4,'store',100)`,
      [id, `مصباح حائط ${n}`, `Wall lamp ${n}`, n % 2 ? "furniture" : "electronics", 10000 + n * 50]);
    }
    for (const [id, count] of [["oak-chair", 420], ["linen-sheet", 20], ["lamp-01", 0]])
      await as(null, "INSERT INTO inventory.stock (product_id, merchant_id, on_hand, revision) VALUES ($1,'sup-one',$2,1)", [id, count]);
    await as(null, "INSERT INTO sourcing.minimums (product_id, quantity) VALUES ('oak-chair', 10)");
    const keeper = member("keeper", "sup-one"), call = async (sql, values) => (await keeper.query(`SELECT ${sql} AS answer`, values)).rows[0].answer;
    const size = await call("souqak.change_term($1,NULL,'create',$2::jsonb)", ["t-" + randomUUID(), JSON.stringify(form("attribute", "Size", { values: [value("S"), value("M")] }))]);
    const made = await call("souqak.save_product_options($1,0,$2::jsonb)", ["lamp-02", JSON.stringify({ options: [size.term.id],
      combinations: size.term.values.map((one, n) => ({ valueIds: [one.id], sku: null, priceMinor: 30000 + n * 10000, originalPriceMinor: 30000 + n * 10000, onHand: 6 })) })]);
    if (made.outcome !== "ok") throw Error("Test options: " + JSON.stringify(made));
    const quotes = {};
    for (let n = 0; n < 14; n++) quotes.requested = await quote("requested", n);
    for (const state of ["offered", "accepted", "expired", "declined", "draft"]) quotes[state] = await quote(state, 1);
    return quotes;
  }
  const change = async (id, body) => good(await changeQuote(seller, "supplier", id, { key: randomUUID(), ...body }));
  return { people, member, quote, change, addQuotes, readQuote: async id => good(await readQuote(seller, "supplier", id)).quote };
}
