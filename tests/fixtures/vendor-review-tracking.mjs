import { trackingCollectionId } from "../../lib/server/vendor-review-tracking.ts";

export const trackingCollections = [
  { merchantId: "vendor-tracking-a", id: trackingCollectionId },
  { merchantId: "vendor-tracking-b", id: trackingCollectionId },
];

/** @type {readonly import('../../lib/server/vendor-review-tracking.ts').TrackingRecord[]} */
export const trackingShipments = [
  {
    merchantId: "vendor-tracking-a", collectionId: trackingCollectionId, shipment: "shp-review-a7",
    status: "in_transit", occurredAt: "2026-12-14T20:00:00.000Z",
    trackingLabel: "SIM-ABCD1234WXYZ", carrier: "Orbit Express", eta: "2026-12-17",
  },
  {
    merchantId: "vendor-tracking-a", collectionId: trackingCollectionId, shipment: "shp-review-a8",
    status: "awaiting_dispatch", occurredAt: "2026-12-14T18:00:00.000Z",
    trackingLabel: null, eta: "2026-12-19",
  },
  {
    merchantId: "vendor-tracking-b", collectionId: trackingCollectionId, shipment: "shp-review-a7",
    status: "exception", occurredAt: "2026-12-14T20:00:00.000Z",
    trackingLabel: "SIM-BETA1234GAMM", carrier: "Breeze Cargo", eta: "2026-12-22",
  },
];

/** @returns {import('../../lib/server/vendor-review-tracking.ts').TrackingSource} */
export function createTrackingSource({ shipments = trackingShipments, collections = trackingCollections } = {}) {
  const rows = shipments.map(row => ({ ...row }));
  const parents = collections.map(parent => ({ ...parent }));

  return {
    async loadShipment({ merchantId, parentId }) {
      const matches = rows.filter(row => row.merchantId === merchantId && row.shipment === parentId);
      if (matches.length > 1) throw new Error("Duplicate synthetic shipment");
      return matches.length === 1 ? { ...matches[0] } : null;
    },
    async loadCollection({ merchantId, parentId }) {
      const parent = parents.find(candidate => candidate.id === parentId && candidate.merchantId === merchantId);
      if (!parent) return null;
      const owned = rows.filter(row => row.merchantId === merchantId && row.collectionId === parentId)
        .map(({ merchantId, collectionId, shipment, status, occurredAt }) => ({
          merchantId, collectionId, shipment, status, occurredAt,
        }));
      return { ...parent, rows: owned };
    },
  };
}
