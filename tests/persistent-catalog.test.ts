import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { publicCatalogSql } from "../lib/database-contract.ts";
import { readPublicSnapshot } from "../lib/persistent-catalog.ts";

function row(slug = "cup") {
  return {
    slug, name_ar: "كوب", name_en: "Cup", description_ar: "أزرق",
    description_en: "Blue", category: "home", brand: "Sample",
    price_halalas: "123456", original_halalas: "130000", rating: "4.5",
    image: `/design/${slug}.webp`, store_label: "Sample store",
  };
}

const params = (search = "") => new URLSearchParams(search);
const snapshot = (rows: unknown[], order?: string[]) =>
  readPublicSnapshot(async () => ({ rows }), order);

test("one fixed SQL read serves bilingual search, inclusive bounds and detail", async () => {
  const calls: string[] = [];
  const view = await readPublicSnapshot(async (sql) => {
    calls.push(sql);
    return { rows: [row()] };
  });
  for (const q of ["كوب", "CUP"]) {
    const result = view.query(new URLSearchParams({ q, min: "١٬٢٣٤٫٥٦", max: "1,234.56" }));
    assert.equal(result.count, 1);
    assert.equal(result.items[0].priceHalalas, 123456);
    assert.deepEqual(result, view.query(params("product=cup")));
  }
  assert.equal(view.query(params("max=1,234.55")).count, 0);
  assert.throws(() => view.query(params("product=cup&min=12,34")), RangeError);
  assert.deepEqual(calls, [publicCatalogSql]);
});

test("only public items determine revision, count and detail", async () => {
  const visible = await snapshot([row()]);
  const mixed = await snapshot([
    row(), { ...row(), published: false }, { ...row("draft"), cost_halalas: "1" },
    row("lamp"), row("lamp"),
  ]);
  const all = mixed.query(params());
  assert.equal(all.count, 1);
  assert.equal(all.items[0].slug, "cup");
  assert.equal("published" in all.items[0], false);
  assert.equal("activeStore" in all.items[0], false);
  assert.equal(mixed.revision, visible.revision);
  assert.equal(mixed.revision, createHash("sha256").update(JSON.stringify(all.items)).digest("hex"));
  for (const slug of ["draft", "lamp", "missing"])
    assert.deepEqual(mixed.query(params("product=" + slug)), { items: [], count: 0 });
});

test("merchandising preserves SQL order for unranked items", async () => {
  const rows = [row(), row("desk"), row("lamp")];
  const view = await snapshot(rows, ["missing", "lamp"]);
  assert.deepEqual(view.query(params()).items.map(p => p.slug), ["lamp", "cup", "desk"]);
  assert.notEqual(view.revision, (await snapshot(rows)).revision);
});

test("driver and caller mutations cannot change a snapshot or another read", async () => {
  const rows = [row()];
  const view = await snapshot(rows);
  const other = await snapshot(rows);
  const expected = structuredClone(view.query(params()));
  rows[0].name_ar = "changed";
  for (const search of ["", "product=cup", "q=cup"]) {
    const result = view.query(params(search));
    result.items[0].name.en = "changed";
    result.items[0].description.ar = "changed";
    result.items.pop();
    assert.deepEqual(view.query(params(search)), expected);
    assert.deepEqual(other.query(params()), expected);
  }
  assert.notEqual((await snapshot(rows)).revision, view.revision);
});

test("empty is valid, failed and malformed reads are unavailable", async () => {
  assert.deepEqual((await snapshot([])).query(params()), { items: [], count: 0 });
  for (const query of [
    async () => { throw new Error("internal details"); },
    async () => ({ rows: "invalid" as unknown as unknown[] }),
  ]) {
    await assert.rejects(readPublicSnapshot(query), (error: Error) =>
      error.message === "Catalog unavailable" && !("cause" in error));
  }
});
