import assert from "node:assert/strict";
import { test } from "node:test";

async function createList() {
  const { createRecentSearches } = await import("../lib/recent-searches.ts");
  return createRecentSearches();
}

test("recent searches skip blank submissions and trim surrounding whitespace", async () => {
  const list = await createList();
  const empty = list.getSnapshot();
  list.record("   ");
  assert.equal(list.getSnapshot(), empty);
  list.record("  ساعة آبل  ");
  assert.deepEqual(list.getSnapshot(), ["ساعة آبل"]);
});

test("submitting the same term moves one copy to the front and drops older entries", async () => {
  const list = await createList();
  for (const term of ["one", "two", "three", "four", "five", "six", "three"]) {
    list.record(term);
  }
  assert.deepEqual(list.getSnapshot(), ["three", "six", "five", "four", "two"]);
});

test("clearing only the open page's list notifies subscribers", async () => {
  const page = await createList();
  const otherPage = await createList();
  otherPage.record("cable");

  const snapshots: (readonly string[])[] = [];
  const unsubscribe = page.subscribe(() => snapshots.push(page.getSnapshot()));
  page.record("watch");
  page.clear();
  unsubscribe();
  page.record("pen");

  assert.deepEqual(snapshots, [["watch"], []]);
  assert.deepEqual(otherPage.getSnapshot(), ["cable"]);
});
