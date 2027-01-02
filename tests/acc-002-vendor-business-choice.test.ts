import assert from "node:assert/strict";
import test from "node:test";
import { chooseVendorBusiness, confirmVendorBusiness, pickAddressedProducts } from "../app/(dash)/[area]/home/vendor-business-choice-state.ts";
import { choiceValue, numbersIn, writtenChoice } from "../app/(dash)/[area]/home/vendor-product-choice-address.ts";

const session = "first-sign-in";
const storeA = "sample-a", storeB = "sample-b";
const holderA = "0123456789abcdef", holderB = "fedcba9876543210";
const firstGeneration = "a".repeat(32), secondGeneration = "b".repeat(32);
const oldA = choiceValue(holderA, [101, 102]);

function tab() {
  const entries = new Map<string, string>();
  return { getItem: (key: string) => entries.get(key) ?? null, setItem: (key: string, value: string) => { entries.set(key, value); } };
}

test("a confirmed A to B to A chooser switch retires both older selections", () => {
  const storage = tab();
  assert.deepEqual(pickAddressedProducts([oldA], holderA, confirmVendorBusiness(storage, session, storeA)).numbers, [101, 102]);
  chooseVendorBusiness(storage, session, storeA, storeB);
  const inB = confirmVendorBusiness(storage, session, storeB, () => firstGeneration);
  assert.deepEqual(pickAddressedProducts([oldA], holderB, inB).numbers, []);
  const oldB = choiceValue(pickAddressedProducts([], holderB, inB).holder, [202]);
  assert.deepEqual(pickAddressedProducts([oldB], holderB, inB).numbers, [202]);
  chooseVendorBusiness(storage, session, storeB, storeA);
  const backInA = confirmVendorBusiness(storage, session, storeA, () => secondGeneration);
  assert.deepEqual(pickAddressedProducts([oldA], holderA, backInA).numbers, []);
  assert.deepEqual(pickAddressedProducts([oldB], holderA, backInA).numbers, []);
  const newA = choiceValue(pickAddressedProducts([], holderA, backInA).holder, [101, 102]);
  assert.notEqual(newA, oldA);
  assert.equal(writtenChoice(newA), newA);
  assert.deepEqual(numbersIn(newA), [101, 102]);
  assert.deepEqual(pickAddressedProducts([newA], holderA, confirmVendorBusiness(storage, session, storeA)).numbers, [101, 102]);
  assert.deepEqual(pickAddressedProducts([oldA], holderA, backInA).numbers, []);
});

test("choosing the same store, ordinary links and unconfirmed switches preserve a valid choice", () => {
  const storage = tab();
  chooseVendorBusiness(storage, session, storeA, storeA);
  chooseVendorBusiness(storage, session, undefined, storeB);
  assert.equal(confirmVendorBusiness(storage, session, storeB), null);
  chooseVendorBusiness(storage, session, storeA, storeB);
  assert.equal(confirmVendorBusiness(storage, session, storeA), null);
  assert.equal(confirmVendorBusiness(storage, session, storeB), null);
  assert.deepEqual(pickAddressedProducts([oldA], holderA, confirmVendorBusiness(storage, session, storeA)).numbers, [101, 102]);
});

test("a denied destination clears the pending switch before an ordinary store visit", () => {
  const storage = tab();
  chooseVendorBusiness(storage, session, storeA, storeB);
  assert.equal(confirmVendorBusiness(storage, session, null), null);
  assert.equal(confirmVendorBusiness(storage, session, storeB), null);
  assert.deepEqual(pickAddressedProducts([oldA], holderA, confirmVendorBusiness(storage, session, storeA)).numbers, [101, 102]);
});

test("a switch is local to a sign-in and tab and the holder still guards shared addresses", () => {
  const switchingTab = tab();
  const otherTab = tab();
  chooseVendorBusiness(switchingTab, session, storeA, storeB);
  assert.equal(confirmVendorBusiness(switchingTab, "second-sign-in", storeB), null);
  const inB = confirmVendorBusiness(switchingTab, session, storeB, () => firstGeneration);
  assert.equal(inB, firstGeneration);
  assert.deepEqual(pickAddressedProducts([oldA], holderA, confirmVendorBusiness(otherTab, session, storeA)).numbers, [101, 102]);
  const scoped = choiceValue(pickAddressedProducts([], holderB, inB).holder, [202]);
  assert.deepEqual(pickAddressedProducts([scoped], holderB, null).numbers, [202]);
  assert.deepEqual(pickAddressedProducts([scoped], holderA, null).numbers, []);
  assert.deepEqual(pickAddressedProducts([scoped, scoped], holderB, null).numbers, []);
  assert.deepEqual(pickAddressedProducts([scoped], holderB, undefined).numbers, []);
});
