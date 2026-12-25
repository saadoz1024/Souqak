// Invented orders of the test shopper in the store test-one, on every stage that "Print waybill" must tell apart.
// They go through the database's own functions, like a real order: placed, paid, accepted and packed.
import { randomUUID } from "node:crypto";
import { changeSellerOrder, readSellerOrder } from "../../lib/server/fulfilment.ts";

const homes = [
  { firstName: "ليان", lastName: "السالم", region: "riyadh", city: "الرياض", district: "النرجس", building: "12", postalCode: "13327", fullAddress: "شارع المثال 1" },
  { firstName: "فيصل", lastName: "الأحمد", region: "makkah", city: "جدة", district: "الروضة", building: "8", postalCode: "23431", fullAddress: "شارع المثال 2" },
  { firstName: "نوف", lastName: "العسيري", region: "riyadh", city: "الخرج", building: "3", postalCode: "16278", fullAddress: "شارع المثال 3" },
];

/** product-2: two ready orders, one of them with product-3. product-5: accepted, not packed. product-6: packed and shipped. product-7: new.
 *  product-8: three pieces of one order, two of them packed, each in its own parcel, for an address without a district. */
export async function addReadyOrders({ people: { shopper, vendor }, database, as }, store = "test-one") {
  const mine = (sql, values) => database.query({ personId: shopper.accountId }, sql, values).then(({ rows }) => rows[0].answer);
  const good = answer => { if (answer.outcome !== "ok") throw Error("Test order: " + JSON.stringify(answer)); return answer; };
  const [{ permissions }] = await as(null, "SELECT permissions FROM souqak.memberships WHERE user_id=$1 AND merchant_id=$2", [vendor.accountId, store]);
  const identity = { personId: vendor.accountId, businessId: store };
  const member = { accountId: vendor.accountId, merchantId: store, memberships: [{ userId: vendor.accountId, merchantId: store, active: true, permissions }],
    query: (sql, values) => database.query(identity, sql, values), transaction: work => database.transaction(identity, work) };
  await as(null, "UPDATE inventory.stock SET on_hand = 50, revision = revision + 1 WHERE merchant_id=$1 AND product_id = ANY($2)", [store, [2, 3, 5, 6, 7, 8].map(n => `${store}-product-${n}`)]);

  async function order(home, items, ...steps) {
    const address = { id: randomUUID(), revision: "1" };
    good(await mine("SELECT souqak.add_address($1,$2::jsonb,false,20) AS answer", [address.id, JSON.stringify({ country: "SA", buildingType: "villa", phone: "+966500000000", ...home })]));
    await as(null, "INSERT INTO souqak.shopper_baskets (account_id) VALUES ($1) ON CONFLICT DO NOTHING", [shopper.accountId]);
    for (const [n, quantity] of items)
      await as(null, "INSERT INTO souqak.shopper_items (account_id, slug, quantity, saved, product_id, merchant_id, legacy_selection) VALUES ($1,$2,$3,false,$2,$4,false)", [shopper.accountId, `${store}-product-${n}`, quantity, store]);
    const wanted = JSON.stringify({ delivery: "standard", method: "card", address });
    const { review } = good(await mine("SELECT souqak.review_checkout($1::jsonb) AS answer", [wanted]));
    const { order: { id } } = good(await mine("SELECT souqak.place_order($1,$2,$3::jsonb) AS answer", [randomUUID(), review.review, wanted]));
    good(await mine("SELECT souqak.settle_simulated_payment($1,'succeeded') AS answer", [id]));
    for (const step of steps) {
      const { value: { revision } } = await readSellerOrder(member, "vendor", id);
      const done = await changeSellerOrder(member, "vendor", id, { ...(typeof step === "string" ? { action: step } : step), key: randomUUID(), revision });
      if (!done.ok) throw Error("Test order: " + JSON.stringify([step, done]));
    }
    return id;
  }
  const made = {
    first: await order(homes[0], [[2, 1]], "accept", "pack"),
    second: await order(homes[1], [[2, 2], [3, 1]], "accept", "pack"),
    unpacked: await order(homes[0], [[5, 1]], "accept"),
    shipped: await order(homes[0], [[6, 1]], "accept", "pack", "ship"),
    fresh: await order(homes[1], [[7, 1]]),
    partly: await order(homes[2], [[8, 3]], "accept", ...[1, 1].map(quantity => ({ action: "pack", lines: [{ line: 1, quantity }] }))),
  };
  return { ...made, member };
}
