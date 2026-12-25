// A vendor's store with shop orders in every stage, for the browser checks of its home (V010, V053) and its orders
// (V011, V012). They join the people of test-people.mjs. The app's own functions buy, pay and move every order.
import { randomUUID } from "node:crypto";
import { confirmReceived } from "../../lib/server/fulfilment.ts";
import { changeSellerOrder, readSellerOrder } from "./sellers.mjs";
import { createShopperBasket } from "../../lib/server/shopper-basket.ts";

const all = ["vendor.order.read", "vendor.order.accept", "vendor.order.ship", "vendor.order.export", "vendor.report.read", "vendor.money.read",
  "vendor.catalog.read", "vendor.catalog.write", "vendor.setup.read", "vendor.store.read", "vendor.store.write", "vendor.store.open", "vendor.shipping.write"];
const cast = {
  seller: { "ven-one": all }, sellerToo: { "ven-one": all }, sellerReads: { "ven-one": ["vendor.order.read"] }, sellerWithout: { "ven-one": ["vendor.catalog.read"] },
  sellerEmpty: { "ven-empty": all }, sellerTwo: { "ven-one": all, "ven-empty": all }, sellerNew: { "ven-new": all }, sellerStopped: { "ven-stopped": all },
  buyer: {},
};
/** id: name, active, opened. `ven-new` was approved, and its owner has not opened it. */
const stores = { "ven-one": ["متجر الواحة", true, "2026-09-14T08:00:00Z"], "ven-empty": ["متجر بلا طلبات", true, "2026-12-01T08:00:00Z"],
  "ven-new": ["متجر جديد", true, null], "ven-stopped": ["متجر متوقف", false, "2026-10-01T08:00:00Z"] };
const goods = { "ven-cup": ["كوب سيراميك", "Ceramic cup", 6000], "ven-lamp": ["مصباح مكتب", "Desk lamp", 11950] };
const homes = {
  noura: { firstName: "نورة", lastName: "السالم", region: "riyadh", city: "الرياض", district: "العليا", fullAddress: "شارع الأمثلة 12" },
  ahmad: { firstName: "أَحْمَد", lastName: "المنصور", region: "makkah", city: "جدة", district: "الروضة", fullAddress: "شارع البحر 4" },
  sam: { firstName: "Sam", lastName: "Example", region: "eastern", city: "Dammam", district: null, fullAddress: "Example street 7" },
  // Not in the plan: a name with a word that no line can hold, and an address of many lines.
  long: { firstName: "عبدالرحمن بن عبدالعزيز بن محمد بن إبراهيم", lastName: "Wolfeschlegelsteinhausenbergerdorffwelchevoralternwarengewissenhaft", region: "makkah",
    city: "مدينة الملك عبدالله الاقتصادية", district: "حي الشاطئ الشمالي الغربي", fullAddress: "خلف المركز التجاري الكبير، المدخل الثالث من جهة البحر، الدور الثاني عشر، ".repeat(3).trim() },
};
/** The last one made stands on top of the list. */
export const plan = ["completed", "completed", "cancelled", "shipped", "shipped", "ready_to_ship", "being_prepared", "being_prepared", "new", "new", "new", "new"];

const good = result => { if (!result.ok) throw Error("Test order: " + JSON.stringify(result)); return result.value; };

export async function addVendorOrders({ as, addPerson, database }) {
  for (const [id, [label, active, openedAt]] of Object.entries(stores))
    await as(null, "INSERT INTO souqak.stores (id, active, kind, label, is_open, opened_at) VALUES ($1,$2,'vendor',$3,$4,$5)", [id, active, label, !!openedAt, openedAt]);
  const people = {};
  for (const [name, works] of Object.entries(cast)) {
    people[name] = await addPerson(name);
    for (const [store, permissions] of Object.entries(works)) await as(null, "INSERT INTO souqak.memberships VALUES ($1,$2,true,$3)", [people[name].accountId, store, permissions]);
  }
  for (const [id, [ar, en, price]] of Object.entries(goods)) {
    await as(null, `INSERT INTO souqak.products (id, merchant_id, slug, published, name_ar, name_en, description_ar, description_en, category,
      brand, price_halalas, original_halalas, rating, store_label, cost_halalas) VALUES ($1,'ven-one',$1,true,$2,$3,'وصف','Text','home','brand',$4,$4,4,'store',100)`, [id, ar, en, price]);
    await as(null, "INSERT INTO inventory.stock (product_id, merchant_id, on_hand, revision) VALUES ($1,'ven-one',400,1)", [id]);
  }

  const member = (name, store) => {
    const { accountId } = people[name], identity = { personId: accountId, businessId: store };
    return { accountId, merchantId: store, memberships: [{ userId: accountId, merchantId: store, active: true, permissions: cast[name][store] ?? [] }],
      query: (sql, values) => database.query(identity, sql, values), transaction: work => database.transaction(identity, work) };
  };
  const buyer = people.buyer.accountId;
  const ask = async (sql, values) => {
    const { answer } = (await database.query({ personId: buyer }, `SELECT ${sql} AS answer`, values)).rows[0];
    if (answer?.outcome && answer.outcome !== "ok") throw Error(sql + ": " + JSON.stringify(answer));
    return answer;
  };
  const addresses = {};
  for (const [name, fields] of Object.entries(homes)) {
    addresses[name] = { id: randomUUID(), revision: "1" };
    await ask("souqak.add_address($1,$2::jsonb,false,20)", [addresses[name].id, JSON.stringify({ country: "SA", building: "1", buildingType: "villa", postalCode: "12345", phone: "+966500000000", ...fields })]);
  }
  // The buyer is always the same person, so nobody has to sign in here.
  const basket = createShopperBasket({ resolve: accountId => ({ accountId }) }, () => true, database.forAccount());

  /** A paid order. `lines`: how many of which product. */
  async function order({ lines = { "ven-cup": 1 }, to = "noura", paid = true } = {}) {
    for (const [slug, quantity] of Object.entries(lines)) {
      const { revision } = await basket.read(buyer);
      await basket.write(buyer, revision, { type: "quantity", slug, quantity, selection: await basket.select(buyer, slug) });
    }
    const choice = JSON.stringify({ delivery: "standard", method: "card", address: addresses[to] });
    const { review } = await ask("souqak.review_checkout($1::jsonb)", [choice]);
    const placed = await ask("souqak.place_order($1,$2,$3::jsonb)", [randomUUID(), review.review, choice]);
    await ask("souqak.settle_simulated_payment($1,$2)", [placed.order.id, paid ? "succeeded" : "failed"]);
    return placed.order.id;
  }
  const seller = member("seller", "ven-one");
  const read = async id => good(await readSellerOrder(seller, "vendor", id));
  const move = async (id, action, more = {}) => good(await changeSellerOrder(seller, "vendor", id, { action, key: randomUUID(), revision: (await read(id)).revision, ...more }));
  /** An order that stands at `stage`. */
  async function at(stage, wanted = {}) {
    const id = await order(wanted);
    if (stage === "new") return id;
    if (stage === "cancelled") { await move(id, "decline", { reason: "المنتج غير متوفر" }); return id; }
    await move(id, "accept");
    if (stage === "being_prepared") return id;
    await move(id, "pack");
    if (stage === "ready_to_ship") return id;
    await move(id, "ship");
    if (stage === "shipped") return id;
    good(await confirmReceived({ accountId: buyer, query: (sql, values) => database.query({ personId: buyer }, sql, values) }, id, { merchantId: "ven-one", revision: (await read(id)).revision }));
    return id;
  }
  const orders = [], names = ["noura", "ahmad", "sam"];
  for (const [n, stage] of plan.entries()) orders.push({ stage, id: await at(stage, { to: names[n % 3], lines: { "ven-cup": n % 3 + 1, ...(n % 2 && { "ven-lamp": 2 }) } }) });
  /** Bought and never paid: no store may see it. */
  const unpaid = await order({ paid: false });
  return { people, orders, unpaid, order, at, read, move, member };
}
