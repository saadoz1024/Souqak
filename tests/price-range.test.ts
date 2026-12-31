import test from "node:test";
import assert from "node:assert/strict";
import { priceRange } from "../lib/filters.ts";
import { queryCatalog } from "../lib/public-catalog.ts";
import { entries } from "../lib/data.ts";
test("displayed amounts paste back in Latin, Arabic and Persian numerals without losing halalas", () => {
  for (const text of ["3,899.00", "٣٬٨٩٩٫٠٠", "۳٬۸۹۹٫۰۰", "٣٨٩٩.00", "3899"]) {
    const p = new URLSearchParams({
      category: "electronics",
      min: text,
      max: text,
    });
    assert.equal(priceRange(p).min, 389900, text);
    assert.deepEqual(
      queryCatalog(entries, p).items.map((item) => item.slug),
      ["iphone"],
    );
  }
});
test("malformed grouping, extra precision and reversed prices never broaden results", () => {
  for (const text of [
    "3,89.00",
    "3,8,99",
    "3٬899,000",
    "٣٬٨٩٫٠٠",
    "729.001",
    "-1",
    "1e3",
    "3.89.9",
    ",123",
    "9999,000",
  ]) {
    const p = new URLSearchParams({ max: text });
    assert.equal(priceRange(p).invalid, true, text);
    assert.throws(() => queryCatalog(entries, p), RangeError);
  }
  const p = new URLSearchParams({ min: "٧٣٠", max: "729.00" });
  assert.equal(priceRange(p).reversed, true);
  assert.throws(() => queryCatalog(entries, p), RangeError);
});
test("exact boundaries, zero hits and clearing just the amount respect the public query", () => {
  const p = new URLSearchParams({
    category: "electronics",
    min: "٧٢٩",
    max: "729.00",
  });
  assert.deepEqual(
    queryCatalog(entries, p).items.map((item) => item.slug),
    ["airpods"],
  );
  p.delete("min");
  p.set("max", "0");
  assert.equal(queryCatalog(entries, p).count, 0);
  p.delete("max");
  assert.equal(queryCatalog(entries, p).count, 6);
});

test("grouped fractional bounds include both endpoint halalas and exclude their neighbors", () => {
  const fixture = [389900, 389901, 389902, 389903].map((priceHalalas) => {
    const slug = `price-${priceHalalas}`;
    return { ...entries[0]!, slug, image: `/design/${slug}.webp`, priceHalalas };
  });
  for (const [min, max] of [
    ["3,899.01", "3,899.02"],
    ["٣٬٨٩٩٫٠١", "٣٬٨٩٩٫٠٢"],
    ["۳٬۸۹۹٫۰۱", "۳٬۸۹۹٫۰۲"],
  ]) {
    const params = new URLSearchParams({ min, max });
    assert.deepEqual(
      queryCatalog(fixture, params).items.map((item) => item.priceHalalas),
      [389901, 389902],
      `${min}–${max}`,
    );
  }
});
