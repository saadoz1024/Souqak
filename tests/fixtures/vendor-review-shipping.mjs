/** @typedef {Awaited<ReturnType<import("../../lib/server/vendor-review-shipping.ts").ShippingSource["load"]>>} LoadedService */

/** @type {readonly NonNullable<LoadedService>[]} */
export const shippingServices = [
  {
    parent: { kind: "shipping-service", id: "shipping-sample", merchantId: "fixture-merchant-a" },
    recordedAt: "2026-12-15T00:00:00Z",
    enabled: true,
    zones: ["A", "B"],
    rates: [
      { zone: "A", minGrams: 1, maxGrams: 1000, minor: 1200 },
      { zone: "A", minGrams: 1001, maxGrams: 5000, minor: 2000 },
      { zone: "B", minGrams: 1, maxGrams: 1000, minor: 1800 },
    ],
  },
  {
    parent: { kind: "shipping-service", id: "shipping-sample", merchantId: "fixture-merchant-b" },
    recordedAt: "2026-12-15T00:00:00Z",
    enabled: false,
    zones: ["B"],
    rates: [{ zone: "B", minGrams: 1, maxGrams: 1000, minor: 1800 }],
  },
];

/** @returns {import("../../lib/server/vendor-review-shipping.ts").ShippingSource} */
export function createShippingSource(records = shippingServices) {
  const services = structuredClone(records);
  return {
    async load({ merchantId, parentId }) {
      const matches = services.filter(({ parent }) =>
        parent.kind === "shipping-service" && parent.id === parentId && parent.merchantId === merchantId);
      if (matches.length > 1) throw new Error("Ambiguous synthetic shipping service");
      return structuredClone(matches[0] ?? null);
    },
  };
}
