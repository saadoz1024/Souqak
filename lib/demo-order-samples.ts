import type { StoreSample } from "./demo-discovery-contract.ts";

export const storeSamples: StoreSample[] = [
  {
    merchantId: "merchant-a", storeId: "store-paper", coverageFrom: "2026-08-15",
    // Include both sides of each inclusive window and two orders on the same day.
    orders: [
      { date: "2026-12-13", amountHalalas: 1299 },
      { date: "2026-12-13", amountHalalas: 2350 },
      { date: "2026-12-07", amountHalalas: 1591 },
      { date: "2026-12-06", amountHalalas: 3400 },
      { date: "2026-11-14", amountHalalas: 1850 },
      { date: "2026-11-13", amountHalalas: 2675 },
      { date: "2026-09-15", amountHalalas: 1950 },
      { date: "2026-09-14", amountHalalas: 3150 },
      { date: "2026-08-15", amountHalalas: 1450 },
    ],
  },
  {
    merchantId: "merchant-a", storeId: "store-planters", coverageFrom: "2026-08-15",
    orders: [
      { date: "2026-12-12", amountHalalas: 6499 },
      { date: "2026-12-08", amountHalalas: 8900 },
      { date: "2026-11-24", amountHalalas: 5200 },
      { date: "2026-10-18", amountHalalas: 6800 },
    ],
  },
  {
    merchantId: "merchant-a", storeId: "store-linen", coverageFrom: "2026-08-15",
    orders: [
      { date: "2026-12-10", amountHalalas: 12450 },
      { date: "2026-11-29", amountHalalas: 16750 },
      { date: "2026-11-20", amountHalalas: 9200 },
    ],
  },
  {
    merchantId: "merchant-a", storeId: "store-lamps", coverageFrom: "2026-08-15",
    orders: [
      { date: "2026-12-05", amountHalalas: 18750 },
      { date: "2026-10-23", amountHalalas: 13500 },
    ],
  },
  {
    merchantId: "merchant-a", storeId: "store-baskets", coverageFrom: "2026-08-15",
    orders: [
      { date: "2026-12-09", amountHalalas: 4750 },
      { date: "2026-12-01", amountHalalas: 6325 },
      { date: "2026-09-27", amountHalalas: 3975 },
    ],
  },
  {
    merchantId: "merchant-a", storeId: "store-stamps", coverageFrom: "2026-12-10",
    orders: [
      { date: "2026-12-12", amountHalalas: 2875 },
      { date: "2026-12-10", amountHalalas: 3625 },
    ],
  },
  {
    merchantId: "merchant-a", storeId: "store-shelving", coverageFrom: "2026-08-15",
    orders: [
      { date: "2026-12-11", amountHalalas: 22800 },
      { date: "2026-11-17", amountHalalas: 15450 },
      { date: "2026-10-02", amountHalalas: 19300 },
    ],
  },
  {
    merchantId: "merchant-a", storeId: "store-travel", coverageFrom: "2026-08-15",
    orders: [
      { date: "2026-11-13", amountHalalas: 7800 },
      { date: "2026-08-19", amountHalalas: 5650 },
    ],
  },
  {
    merchantId: "merchant-b", storeId: "store-unlisted", coverageFrom: "2026-08-15",
    orders: [{ date: "2026-12-13", amountHalalas: 4125 }],
  },
];
