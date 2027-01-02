import assert from "node:assert/strict";
import mountedCustomers, { readReview, signInReviewPerson } from "./vendor-review-customers.mjs";
import { createDigitalFixture } from "./vendor-review-digital.mjs";
import { createShippingSource, shippingServices } from "./vendor-review-shipping.mjs";
import { createTrackingSource, trackingShipments } from "./vendor-review-tracking.mjs";

export default async function checkVendorReview(context) {
  const { origin, people, registerVendorReview, selectVendorReview } = context;
  const person = people.vendor;
  const merchantId = "test-one";
  const denied = { status: 403, body: { error: "denied" } };
  const ok = result => ({ status: 200, body: { result } });
  const earlier = process.env.SOUQAK_LOCAL_VENDOR_REVIEW;
  try {
    process.env.SOUQAK_LOCAL_VENDOR_REVIEW = "1";
    const cookie = await signInReviewPerson(origin, person);
    assert.equal(await selectVendorReview({ person, cookie, merchantId }), true);
    const register = (action, kind, id, source) =>
      registerVendorReview({ person, merchantId, action, parent: { kind, id }, source });
    const read = (...args) => readReview(origin, person, cookie, ...args);

    const eligibility = "vendor.shipping.eligibility.read";
    const estimate = "vendor.shipping.estimate.read";
    const parent = { ...shippingServices[0].parent, merchantId };
    const shipping = createShippingSource([{ ...shippingServices[0], parent }]);
    register(eligibility, parent.kind, parent.id, shipping);
    assert.deepEqual(await read(eligibility, parent.id, { zone: "B", grams: 1001 }), ok({ eligibility: "eligible" }));
    assert.deepEqual(await read(estimate, parent.id, { zone: "A", grams: 1000 }), denied);
    register(estimate, parent.kind, parent.id, shipping);
    assert.deepEqual(await read(estimate, parent.id, { zone: "A", grams: 1000 }),
      ok({ estimate: { minor: 1200, currency: "SAR" } }));
    assert.deepEqual(await read(estimate, parent.id, { zone: "B", grams: 1001 }), ok({ estimate: null }));

    const detail = "vendor.shipping.tracking.read";
    const list = "vendor.shipping.tracking.list";
    const [{ shipment, collectionId, status, trackingLabel, eta, carrier }] = trackingShipments;
    const tracking = createTrackingSource({
      shipments: [{ ...trackingShipments[0], merchantId }], collections: [{ id: collectionId, merchantId }],
    });
    register(detail, "shipment", shipment, tracking);
    assert.deepEqual(await read(detail, shipment), ok({ shipment, status, trackingLabel, eta, carrier }));
    assert.deepEqual(await read(list, collectionId), denied);
    register(list, "shipment_collection", collectionId, tracking);
    assert.deepEqual(await read(list, collectionId), ok({ total: 1, shipments: [{ shipment, status }] }));

    const digitalParentId = "digital-review";
    const providerParentId = "provider-review";
    const { source } = createDigitalFixture([{ merchantId, digitalParentId, providerParentId }]);
    const digitalOrders = "vendor.digital.orders.read";
    const digitalRanking = "vendor.digital.ranking.read";
    const provider = "vendor.provider.observation.read";
    register(digitalOrders, "digital", digitalParentId, source);
    assert.deepEqual(await read(digitalRanking, digitalParentId), denied);
    const orders = await read(digitalOrders, digitalParentId);
    assert.equal(orders.status, 200);
    assert.ok(orders.body.result.rows.some(row => row.orderRef === "D-103" && row.units === 3));
    register(digitalRanking, "digital", digitalParentId, source);
    const ranking = await read(digitalRanking, digitalParentId);
    assert.equal(ranking.status, 200);
    assert.deepEqual(ranking.body.result.rows.map(({ productId, units, rank }) => [productId, units, rank]),
      [["a", 5, 1], ["b", 5, 1], ["c", 2, 3]]);
    register(provider, "provider", providerParentId, source);
    const observation = await read(provider, providerParentId);
    assert.equal(observation.status, 200);
    assert.equal(observation.body.result.rows[0].status, "healthy");
    console.log("PASS mounted digital, provider, shipping and tracking review routes with separate fixture rights");

    await mountedCustomers(context);
  } finally {
    if (earlier === undefined) delete process.env.SOUQAK_LOCAL_VENDOR_REVIEW;
    else process.env.SOUQAK_LOCAL_VENDOR_REVIEW = earlier;
  }
}
