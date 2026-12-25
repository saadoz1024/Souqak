import assert from "node:assert/strict";
import test from "node:test";
import { catalogEntries, merchantResult } from "../../lib/database-contract.ts";

const row = {
  slug: "cup", name_ar: "كوب", name_en: "Cup", description_ar: "أزرق", description_en: "Blue",
  category: "home", brand: "Example", store_label: "market", image: "/design/cup.webp",
  price_halalas: "0", original_halalas: "9007199254740991", rating: "4.7000",
};

test("public rows preserve bilingual fields, exact safe integer money and decimal rating", () => {
  assert.deepEqual(catalogEntries([row]), [{
    slug: "cup", name: { ar: "كوب", en: "Cup" }, description: { ar: "أزرق", en: "Blue" },
    category: "home", brand: "Example", store: "market", image: "/design/cup.webp",
    priceHalalas: 0, originalHalalas: Number.MAX_SAFE_INTEGER, rating: 4.7,
    published: true, activeStore: true,
  }]);
  for (const rating of ["0", "0.0000001", "4.25", "5.00"]) {
    assert.equal(catalogEntries([{ ...row, rating }])[0].rating, Number(rating));
  }
});

test("rejects money or rating that would require rounding or coercion", () => {
  for (const value of ["-1", "1.01", "1e2", "9007199254740992", "", " 1", null, true, 5]) {
    assert.deepEqual(catalogEntries([{ ...row, price_halalas: value }]), []);
    assert.deepEqual(catalogEntries([{ ...row, original_halalas: value }]), []);
  }
  for (const rating of ["4.70000000000000001", "5.0000000000000001", "5.1", "-0.1", "NaN", "1e-2", 4.7]) {
    assert.deepEqual(catalogEntries([{ ...row, rating }]), []);
  }
});

test("base records, duplicate slugs, unsafe images and non-data fields cannot become public", () => {
  const invalid = [
    null, Object.create(row), { ...row, published: false }, { ...row, active_store: false },
    { ...row, merchant_id: "private" }, { ...row, cost_halalas: "42" },
    { ...row, name_ar: { notes: "private" } }, { ...row, name_ar: "", name_en: "" },
    { ...row, description_ar: "", description_en: "" }, { ...row, description_en: " " },
    { ...row, image: "/private/cup.webp" }, { ...row, image: "/design/other.webp" },
    { ...row, get slug() { throw new Error("unexpected accessor"); } },
  ];
  for (const bad of invalid) assert.deepEqual(catalogEntries([bad]), []);
  assert.deepEqual(catalogEntries([row, row]), []);
  assert.equal(catalogEntries([...invalid, row]).length, 1);
});

test("one language is enough for a name and a description, and the other one stays empty, never a copy", () => {
  const [ar, en] = catalogEntries([{ ...row, name_en: "", description_en: "" }, { ...row, slug: "lamp", image: "/design/lamp.webp", name_ar: "", description_ar: "" }]);
  assert.deepEqual([ar?.name, ar?.description], [{ ar: "كوب", en: "" }, { ar: "أزرق", en: "" }]);
  assert.deepEqual([en?.name, en?.description], [{ ar: "", en: "Cup" }, { ar: "", en: "Blue" }]);
});

test("trusted merchandising order preserves ties without creating absent or hidden items", () => {
  const lamp = { ...row, slug: "lamp", image: "/design/lamp.webp" };
  const hidden = { ...row, slug: "draft", image: "/design/draft.webp", published: false };
  const data = [row, lamp, hidden];
  assert.deepEqual(catalogEntries(data, ["draft", "lamp", "missing"]).map(item => item.slug), ["lamp", "cup"]);
  assert.deepEqual(catalogEntries(data).map(item => item.slug), ["cup", "lamp"]);
});

test("merchant results match the four scoped contracts, including publication", () => {
  const product = { id: "p1", slug: "cup", published: false };
  assert.deepEqual(merchantResult({ action: "vendor.catalog.read", id: "p1" }, [product]), product);
  assert.deepEqual(merchantResult({ action: "vendor.catalog.publish", id: "p1" }, [{ published: true }]),
    { id: "p1", published: true });
  for (const action of ["supplier.order.read", "factory.request.read"] as const) {
    assert.deepEqual(merchantResult({ action, id: "a1" }, [{ id: "a1", status: "open" }]),
      { id: "a1", status: "open" });
  }
  assert.deepEqual(merchantResult({ action: "investor.metrics.read" }, [{ order_count: "0" }]), { orderCount: 0 });
});

test("missing, mismatched, malformed and denied operations return null without private fields", () => {
  const order = { action: "supplier.order.read", id: "o1" } as const;
  const ok = { id: "o1", status: "open" };
  for (const rows of [[], [null], [ok, ok], [{ ...ok, id: "o2" }], [{ ...ok, notes: "private" }],
    [{ ...ok, status: { notes: "private" } }]]) {
    assert.equal(merchantResult(order, rows), null);
  }
  for (const order_count of [null, "-1", "9007199254740992", 0, "1.5"]) {
    assert.equal(merchantResult({ action: "investor.metrics.read" }, [{ order_count }]), null);
  }
  for (const published of [false, "true", 1, null]) {
    assert.equal(merchantResult({ action: "vendor.catalog.publish", id: "p1" }, [{ published }]), null);
  }
});
