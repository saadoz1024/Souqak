import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { categories, entries, stores } from "../lib/data.ts";

test("every public category can be browsed, and all linked images and stores exist", () => {
  const ids = new Set(entries.map((p) => p.slug));
  assert.equal(ids.size, entries.length);
  for (const c of categories)
    assert.ok(
      entries.some(
        (p) => p.category === c.slug && p.activeStore && p.published,
      ),
    );
  for (const p of entries) {
    assert.ok(stores.some((s) => s.slug === p.store));
    assert.ok(categories.some((c) => c.slug === p.category));
    assert.ok(
      Number.isSafeInteger(p.priceHalalas) &&
        p.priceHalalas > 0 &&
        p.originalHalalas >= p.priceHalalas,
    );
    assert.ok(p.name.ar && p.name.en && p.description.ar && p.description.en);
    assert.ok(existsSync("public" + p.image), p.image);
  }
});
