import assert from "node:assert/strict";
import test from "node:test";
import { findSuppliers, supplierFilter, supplierParams } from "../app/(dash)/[area]/home/vendor-suppliers-filter.ts";
import { supplierProfiles } from "../lib/demo-directory.ts";

const listed = supplierProfiles.filter(profile => profile.listed);
const find = (query: Record<string, string | string[]>) => findSuppliers(listed, supplierFilter(query));
const ids = (query: Record<string, string | string[]> = {}) => find(query).items.map(({ id }) => id);

test("all eight, highest rating first or lowest minimum order first", () => {
  assert.deepEqual(ids(), ["cloud-whisk", "indigo-spindle", "copper-kiln", "paper-orbit", "pebble-compass",
    "coral-spoke", "sprout-lantern", "reed-canvas"]);
  assert.deepEqual(ids({ sort: "minimum" }), ["sprout-lantern", "reed-canvas", "paper-orbit", "cloud-whisk",
    "indigo-spindle", "coral-spoke", "copper-kiln", "pebble-compass"]);
  assert.deepEqual(ids({ sort: "price" }), ids());
});

test("city text in both languages, with other spellings, part of a word and spaces", () => {
  for (const q of ["أبها", "ابها", "Abha", "abh", "  ABHA  "]) assert.deepEqual(ids({ q }), ["sprout-lantern"], q);
  for (const q of ["بريدة", "بريده"]) assert.deepEqual(ids({ q }), ["cloud-whisk"], q);
  assert.deepEqual(ids({ q: "الرياض ورق" }), ["paper-orbit"], "every word has to be there");
  for (const q of ["حائل", "Hail", "Unlisted", "مخفية"]) assert.deepEqual(ids({ q }), [], q);
});

test("the minimum order includes its limits to the halala", () => {
  assert.deepEqual(ids({ min: "375", max: "457.50" }), ["cloud-whisk", "paper-orbit"]);
  assert.deepEqual(ids({ min: "375.01", max: "457.49" }), []);
  assert.deepEqual(ids({ min: "١٬٣٢٠" }), ["pebble-compass"]);
  assert.deepEqual(ids({ max: "187.49" }), []);
});

test("a wrong amount shows nobody and says why", () => {
  for (const query of [{ min: "abc" }, { min: "-5" }, { min: "1.234" }]) {
    assert.equal(find(query).problem, "format");
    assert.deepEqual(ids(query), []);
  }
  assert.equal(find({ min: "500", max: "100" }).problem, "reversed");
});

test("all filters together narrow, then sort", () => {
  assert.deepEqual(ids({ max: "500", sort: "minimum" }), ["sprout-lantern", "reed-canvas", "paper-orbit", "cloud-whisk"]);
  assert.deepEqual(ids({ q: "الخبر", category: "Art supplies", min: "200", max: "300" }), ["reed-canvas"]);
  assert.deepEqual(ids({ q: "الخبر", category: "Bakeware" }), []);
});

test("a category stored with outer spaces can be chosen", () => {
  const spaced = listed.map(profile => profile.id === "cloud-whisk"
    ? { ...profile, category: { ...profile.category, en: "Bakeware " } } : profile);
  assert.deepEqual(findSuppliers(spaced, supplierFilter({ category: "Bakeware " })).items.map(({ id }) => id), ["cloud-whisk"]);
  assert.equal(supplierParams(supplierFilter({ category: "Bakeware " })).get("category"), "Bakeware ");
});

test("an unknown or repeated value counts as not chosen, and the address keeps the rest", () => {
  assert.equal(find({ category: "Test samples" }).category, "");
  assert.equal(ids({ category: "Test samples" }).length, 8);
  assert.equal(ids({ q: ["Abha", "Taif"] }).length, 8);
  assert.equal(String(supplierParams(supplierFilter({ q: " Abha ", min: "10", sort: "minimum", other: "x" }))),
    "q=Abha&min=10&sort=minimum");
  assert.equal(String(supplierParams(supplierFilter({}))), "");
});
