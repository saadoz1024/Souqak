import assert from "node:assert/strict";
import test from "node:test";
import { openedSupplier, supplierAddress, supplierFilter } from "../app/(dash)/[area]/home/vendor-suppliers-filter.ts";
import { supplierProfiles } from "../lib/demo-directory.ts";

const listed = supplierProfiles.filter(profile => profile.listed);
const control = supplierProfiles.find(profile => !profile.listed)!;

test("a listed id opens exactly that supplier, and no id opens none", () => {
  for (const profile of listed) assert.equal(openedSupplier(listed, profile.id), profile);
  assert.equal(openedSupplier(listed, undefined), undefined);
});

test("an unlisted, unknown, malformed or repeated id is not found", () => {
  const { id } = listed[0];
  for (const asked of [control.id, "no-such-supplier", "", " " + id, id + " ", id.toUpperCase(), id + "\0", "../" + id, "__proto__",
    [], [id], [id, id], [id, listed[1].id]]) assert.equal(openedSupplier(listed, asked), null, JSON.stringify(asked));
  assert.equal(openedSupplier([], id), null);
});

test("the address of a supplier and the way back keep the whole filter", () => {
  const chosen = { q: "قابلة للطي & co", category: "Camping gear", min: "1000", max: "1320", sort: "minimum" };
  const filter = supplierFilter(chosen);
  const read = (address: string) => new URL(address, "http://local").searchParams;
  const back = read(supplierAddress("test-one", filter));
  assert.deepEqual(Object.fromEntries(back), { tab: "suppliers", store: "test-one", ...chosen });
  const opened = read(supplierAddress("test-one", filter, [["supplier", "pebble-compass"]]));
  assert.deepEqual(Object.fromEntries(opened), { ...Object.fromEntries(back), supplier: "pebble-compass" });
  assert.deepEqual(supplierFilter(Object.fromEntries(opened)), filter);
  assert.deepEqual(read(supplierAddress("s", undefined, [["compare", "a"], ["compare", "b"]])).getAll("compare"), ["a", "b"]);
  assert.equal(supplierAddress(""), "/vendor/home?tab=suppliers");
});
