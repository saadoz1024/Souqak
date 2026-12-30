import assert from "node:assert/strict";
import { test } from "node:test";
import { placeIn, scrollFor } from "../app/(dash)/[area]/home/opening-place.ts";

const id = "notice-11111111-2222-4333-8444-555555555555";
const place = { id, top: 1736, offset: 120, width: 390, height: 844 };
/** The row now, in the page: `top` from the top of the page. */
const row = { top: 1856, height: 24, width: 390, window: 844 };

test("a stored place is used only when it is whole and for this row", () => {
  assert.deepEqual(placeIn({ __NA: true, souqakPlace: place }, id), place);
  for (const state of [null, undefined, "x", 1, {}, { souqakPlace: null }, { souqakPlace: "x" }, { souqakPlace: [] }, { souqakPlace: {} }])
    assert.equal(placeIn(state, id), null, JSON.stringify(state));
  assert.equal(placeIn({ souqakPlace: place }, "notice-other"), null);
  for (const key of ["top", "offset", "width", "height"]) for (const wrong of [undefined, null, "1", NaN, Infinity])
    assert.equal(placeIn({ souqakPlace: { ...place, [key]: wrong } }, id), null, `${key} ${wrong}`);
  assert.equal(placeIn({ souqakPlace: { ...place, top: -1 } }, id), null);
});

test("nothing changed: the old scroll, also for a row that is cut off", () => {
  assert.equal(scrollFor(place, row), 1736);
  assert.equal(scrollFor({ ...place, top: 1868, offset: -12 }, row), 1868);
  assert.equal(scrollFor({ ...place, top: 1024, offset: 832 }, row), 1024);
  assert.equal(scrollFor({ ...place, top: 1736.4 }, row), 1736.4);
});

test("something above changed: the same distance from the top of the window", () => {
  assert.equal(scrollFor(place, { ...row, top: 1950 }), 1830);
  assert.equal(scrollFor(place, { ...row, top: 60 }), 0);
});

test("changed, and the row would be cut off: just into the window", () => {
  assert.equal(scrollFor({ ...place, top: 1868, offset: -12 }, { ...row, top: 1950 }), 1950);
  assert.equal(scrollFor({ ...place, top: 1024, offset: 832 }, { ...row, top: 1950 }), 1950 + 24 - 844);
  // The same page in a lower window.
  assert.equal(scrollFor({ ...place, top: 1136, offset: 720 }, { ...row, window: 480 }), 1856 + 24 - 480);
  // Another width counts as changed, even when the row happens to stand where it stood.
  assert.equal(scrollFor({ ...place, top: 1868, offset: -12 }, { ...row, width: 330 }), 1856);
  // A row that is higher than the window shows its beginning.
  assert.equal(scrollFor({ ...place, offset: 0, top: 1856 }, { ...row, height: 900, window: 480 }), 1856);
});
