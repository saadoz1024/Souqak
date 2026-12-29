import assert from "node:assert/strict";
import test from "node:test";
import { chosenSuppliers, comparedSuppliers, supplierAddress, supplierFilter, withChoice } from "../app/(dash)/[area]/home/vendor-suppliers-filter.ts";
import { supplierProfiles } from "../lib/demo-directory.ts";

const listed = supplierProfiles.filter(profile => profile.listed);
const control = supplierProfiles.find(profile => !profile.listed)!;
const [first, second, third] = listed;

test("two different listed suppliers are compared, in the order asked", () => {
  assert.deepEqual(comparedSuppliers(listed, [first.id, second.id]), [first, second]);
  assert.deepEqual(comparedSuppliers(listed, [second.id, first.id]), [second, first]);
});

test("every other comparison gets the same null, also in an empty directory", () => {
  for (const asked of [[], [""], [first.id], [first.id, ""], [first.id, first.id], [first.id, first.id, second.id], [first.id, second.id, third.id],
    [first.id, control.id], [control.id, first.id], [first.id, "no-such-supplier"], [first.id, second.id.toUpperCase()], [first.id, second.id + " "],
    [first.id, "__proto__"], [`${first.id},${second.id}`]]) assert.equal(comparedSuppliers(listed, asked), null, JSON.stringify(asked));
  assert.equal(comparedSuppliers([], [first.id, second.id]), null);
});

test("the choice holds two at most, and one that is not listed or repeated takes no place", () => {
  const ids = (asked: string | string[] | undefined) => chosenSuppliers(listed, asked).map(({ id }) => id);
  assert.deepEqual(ids(undefined), []);
  assert.deepEqual(ids(first.id), [first.id]);
  assert.deepEqual(ids([control.id, second.id, "", second.id, first.id, third.id]), [second.id, first.id]);
});

test("the choice joins an address without changing the rest, and replaces an earlier one", () => {
  const filter = supplierFilter({ q: "قابلة للطي & co", min: "1000", sort: "minimum" });
  const list = supplierAddress("test-one", filter);
  const read = (address: string) => [...new URL(address, "http://local").searchParams];
  const chosen = withChoice(list, [first.id, second.id]);
  assert.deepEqual(read(chosen), [...read(list), ["choose", first.id], ["choose", second.id]]);
  assert.deepEqual(read(withChoice(chosen, [third.id])), [...read(list), ["choose", third.id]]);
  assert.deepEqual(read(withChoice(chosen, [])), read(list));
  assert.deepEqual(read(withChoice(supplierAddress("test-one", filter, [["compare", first.id], ["compare", second.id]]), [first.id])),
    [...read(list), ["compare", first.id], ["compare", second.id], ["choose", first.id]]);
});
