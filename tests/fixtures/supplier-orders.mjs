import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { changeSellerOrder, readSellerOrder, receivePurchase } from "../../lib/server/fulfilment.ts";
import { form, value } from "./product-options.mjs";
import { addSuppliers } from "./supplier-people.mjs";

export async function good(result) {
  const answer = await result;
  assert.equal(answer.ok, true, JSON.stringify(answer));
  return answer.value;
}

export async function addSupplierOrders({ admin, db }) {
  const as = (_identity, sql, values) => admin(sql, values);
  const { member, quote, readQuote, people } = await addSuppliers({ as, database: db });
  const supplier = member("supplier", "sup-one");
  const otherSupplier = member("supplierEmpty", "sup-empty");
  const keeper = member("keeper", "sup-one");
  const products = [
    ["oak-panel", "لوح بلوط", "Oak Panel"],
    ["marked-roll", "لفافة خاصة", "Meter 50%_ Roll"],
    ["plain-roll", "لفافة عادية", "Meter 50AX Roll"],
  ];
  for (const [id, ar, en] of products) {
    await admin(`INSERT INTO souqak.products (id, merchant_id, slug, published, name_ar, name_en, description_ar,
      description_en, category, brand, price_halalas, original_halalas, rating, store_label, cost_halalas)
      VALUES ($1,'sup-one',$1,true,$2,$3,'وصف','Text','home','brand',10000,10000,4,'store',100)`, [id, ar, en]);
  }
  const option = async (sql, values) => {
    const { rows: [{ answer }] } = await keeper.query(`SELECT ${sql} AS answer`, values);
    assert.equal(answer.outcome, "ok", JSON.stringify(answer));
    return answer;
  };
  const width = await option("souqak.change_term($1,NULL,'create',$2::jsonb)", [
    "t-" + randomUUID(), JSON.stringify(form("attribute", "Width", { values: [value("Wide")] })),
  ]);
  await option("souqak.save_product_options($1,0,$2::jsonb)", ["oak-panel", JSON.stringify({
    options: [width.term.id],
    combinations: [{ valueIds: [width.term.values[0].id], sku: null, priceMinor: 10000, originalPriceMinor: 10000, onHand: 10 }],
  })]);
  const [{ id: wide }] = await admin("SELECT id FROM souqak.product_combinations WHERE product_id = 'oak-panel'");
  const chair = { productId: "oak-chair", quantity: 1 };
  const panel = { productId: "oak-panel", optionId: wide, quantity: 1 };

  async function place(placedAt, lines, trader = 0) {
    const { orderId } = await readQuote(await quote("accepted", trader, lines));
    assert.ok(orderId);
    // Set the fixture clock after quote acceptance so the exact Riyadh midnight cases are reproducible.
    await admin("UPDATE souqak.wholesale_orders SET placed_at = $2::timestamptz WHERE order_id = $1", [orderId, placedAt]);
    return orderId;
  }

  const orders = {
    before: await place("2026-03-01T20:59:59Z", [chair]),
    midnight: await place("2026-03-01T21:00:00Z", [panel]),
    pair: await place("2026-03-02T10:00:00Z", [chair, panel]),
    prepared: await place("2026-03-02T11:00:00Z", [chair]),
    otherTrader: await place("2026-03-02T11:30:00Z", [chair], 1),
    shipped: await place("2026-03-02T12:00:00Z", [{ productId: "marked-roll", quantity: 1 }]),
    completed: await place("2026-03-02T20:59:59Z", [{ productId: "plain-roll", quantity: 1 }]),
    after: await place("2026-03-02T21:00:00Z", [chair]),
  };
  async function move(id, action, extra = {}) {
    const { revision } = await good(readSellerOrder(supplier, "supplier", id));
    return good(changeSellerOrder(supplier, "supplier", id, { action, revision, key: randomUUID(), ...extra }));
  }
  await move(orders.before, "decline", { reason: "Synthetic stock shortage" });
  await move(orders.prepared, "accept");
  await move(orders.after, "accept");
  await move(orders.after, "pack");
  for (const id of [orders.shipped, orders.completed]) {
    await move(id, "accept");
    await move(id, "ship");
  }
  const delivered = await good(readSellerOrder(supplier, "supplier", orders.completed));
  await good(receivePurchase(member("trader", "trader-1"), orders.completed, { revision: delivered.revision }));

  const snapshot = () => admin("SELECT order_id, status, revision::text FROM souqak.wholesale_orders ORDER BY order_id");
  const revoke = () => admin(`UPDATE souqak.memberships SET permissions = array_remove(permissions, 'supplier.order.read')
    WHERE user_id = $1 AND merchant_id = 'sup-one'`, [people.supplier.accountId]);
  return { people, orders, place, supplier, otherSupplier, withoutRead: member("supplierWithout", "sup-one"), snapshot, revoke };
}
