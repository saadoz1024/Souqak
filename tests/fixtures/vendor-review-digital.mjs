const defaultOwners = [
  { merchantId: "fixture-merchant-a", digitalParentId: "digital-sample", providerParentId: "providers-sample" },
  { merchantId: "fixture-merchant-b", digitalParentId: "digital-other", providerParentId: "providers-other" },
];

const labels = {
  a: { ar: "بطاقة قراءة", en: "Reading card" },
  b: { ar: "قسيمة صوتية", en: "Audio voucher" },
  c: { ar: "حزمة تصميم رقمية", en: "Digital design pack" },
  d: { ar: "باقة تعلّم", en: "Learning bundle" },
};

function line(orderRef, lineRef, productId, units, date, status, fulfilledAt = null, refund = null, channel = "digital") {
  return { orderRef, lineRef, productId, label: labels[productId], units, date, status, fulfilledAt, refund, channel };
}

function sampleLines() {
  return [
    line("D-104", "L-01", "d", 1, "2026-12-05T09:30:00Z", "pending"),
    line("D-103", "L-01", "a", 3, "2026-12-04T09:30:00Z", "fulfilled", "2026-12-04T09:40:00Z"),
    line("D-102", "L-01", "b", 3, "2026-12-03T13:30:00Z", "fulfilled", "2026-12-03T13:45:00Z"),
    line("D-101", "L-02", "c", 2, "2026-12-02T10:30:00Z", "fulfilled", "2026-12-02T10:45:00Z"),
    line("D-100", "L-01", "d", 9, "2026-12-01T08:00:00Z", "refunded", "2026-12-01T08:15:00Z", { kind: "terminal", units: 9 }),
    line("D-099", "L-01", "b", 2, "2026-11-28T08:00:00Z", "fulfilled", "2026-12-15T00:00:00Z"),
    line("D-098", "L-01", "d", 8, "2026-11-20T08:00:00Z", "cancelled"),
    line("D-097", "L-01", "a", 2, "2026-11-15T21:00:00Z", "fulfilled", "2026-11-15T21:00:00Z"),
    line("D-096", "L-01", "d", 40, "2026-11-15T20:59:59.999Z", "fulfilled", "2026-11-15T20:59:59.999Z"),
    line("D-095", "L-01", "d", 50, "2026-12-15T00:00:00.001Z", "fulfilled", "2026-12-15T00:00:00.001Z"),
    line("D-101", "L-01", "d", 90, "2026-12-02T10:30:00Z", "fulfilled", "2026-12-02T10:45:00Z", null, "physical"),
  ];
}

function sampleProviders() {
  const roster = [
    ["provider-1", "مزوّد المعاينة أ", "Sample provider A"],
    ["provider-2", "مزوّد المعاينة ب", "Sample provider B"],
    ["provider-3", "مزوّد المعاينة ج", "Sample provider C"],
    ["provider-4", "مزوّد المعاينة د", "Sample provider D"],
    ["provider-5", "مزوّد المعاينة هـ", "Sample provider E"],
    ["provider-6", "مزوّد المعاينة و", "Sample provider F"],
  ].map(([id, ar, en]) => ({ id, label: { ar, en } }));
  const observations = [
    ["provider-1", "healthy", "2026-12-14T23:45:00Z"],
    ["provider-2", "degraded", "2026-12-14T23:55:00Z"],
    ["provider-3", "unavailable", "2026-12-14T23:58:00Z"],
    ["provider-4", "healthy", "2026-12-14T23:44:59Z"],
    ["provider-5", "healthy", "2026-12-15T00:00:01Z"],
  ].map(([id, status, observedAt]) => ({ id, status, observedAt }));
  return { roster, observations };
}

export function createDigitalFixture(owners = defaultOwners) {
  const owned = structuredClone(owners);
  const digital = new Map();
  const providers = new Map();
  for (const [index, { merchantId, digitalParentId, providerParentId }] of owned.entries()) {
    if (digital.has(merchantId)) throw new Error("Duplicate fixture merchant");
    const lines = index === 0 ? sampleLines() : [
      line("D-103", "L-01", "d", 99, "2026-12-04T09:30:00Z", "fulfilled", "2026-12-04T09:40:00Z"),
    ];
    const stored = index === 0 ? sampleProviders() : {
      roster: [{ id: "provider-1", label: { ar: "مزوّد آخر", en: "Other store provider" } }],
      observations: [{ id: "provider-1", status: "unavailable", observedAt: "2026-12-15T00:00:00Z" }],
    };
    digital.set(merchantId, { merchantId, parentId: digitalParentId, coveredPeriods: ["7d", "30d"], lines });
    providers.set(merchantId, { merchantId, parentId: providerParentId, covered: true, ...stored });
  }
  const load = (snapshots, merchantId, parentId) => {
    const snapshot = snapshots.get(merchantId);
    return snapshot?.parentId === parentId ? structuredClone(snapshot) : null;
  };
  return {
    owners: owned,
    source: {
      loadDigital: async (merchantId, parentId) => load(digital, merchantId, parentId),
      loadProviders: async (merchantId, parentId) => load(providers, merchantId, parentId),
    },
  };
}
