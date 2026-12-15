import test from "node:test";
import assert from "node:assert/strict";
import { restore, total, change, visibleDevice } from "../lib/basket.ts";
const products = [{ slug: "phone", priceHalalas: 5995 }];
test("a changed catalog limits the current and Undo snapshots without editing storage", () => {
  const original = { items: { phone: 2, cup: 1 }, saved: ["phone", "cup"] };
  const visible = { items: { phone: 2 }, saved: ["phone"] };
  const earlier = { items: { phone: 2 }, saved: ["cup"] };
  assert.deepEqual(visibleDevice(original, products), visible);
  assert.deepEqual(visibleDevice(earlier, products), {
    items: { phone: 2 },
    saved: [],
  });
  assert.equal(visibleDevice(visible, products), visible);
  assert.equal(total(visibleDevice(original, products).items, products), 11990);
  assert.deepEqual(original, {
    items: { phone: 2, cup: 1 },
    saved: ["phone", "cup"],
  });
});
test("device state ignores unknown, fractional and excessive entries and duplicate favorites", () => {
  const read = (qty: unknown) =>
    restore(
      JSON.stringify({
        items: { phone: qty, hidden: 2 },
        saved: ["phone", "hidden", "phone"],
      }),
      products,
    );
  for (const n of [-1, 0, 100, 1.5, "3", null])
    assert.deepEqual(read(n), { items: {}, saved: ["phone"] });
  assert.deepEqual(read(2), { items: { phone: 2 }, saved: ["phone"] });
  assert.throws(() => restore("broken", products));
});
test("clamp quantities, remove and compute total with catalog prices only", () => {
  const items = change({}, "phone", 3);
  assert.equal(total(items, products), 17985);
  assert.deepEqual(change(items, "phone", 100), { phone: 99 });
  assert.deepEqual(change(items, "phone", 0), {});
  assert.equal(total({ hidden: 3 }, products), 0);
});
