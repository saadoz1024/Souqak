// The copies of unsaved website work in the browser: whose they are, when they go, and a browser that keeps nothing.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { blocks } from "../lib/site-blocks.ts";
import { dropOldUnsaved, forgetUnsaved, keepUnsaved, unsavedKey, unsavedOf } from "../lib/site-unsaved.ts";

const day = 86_400_000, none = (_tab: string) => false;
const page = (value: string) => ({ root: { props: {} }, content: [{ type: "Heading", props: { id: "a", value } }] }) as never;
let kept: Map<string, string>, full = false;
beforeEach(() => {
  kept = new Map();
  full = false;
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    get length() { return kept.size; }, key: (at: number) => [...kept.keys()][at] ?? null, getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => { if (full) throw Error("full"); kept.set(key, value); }, removeItem: (key: string) => { kept.delete(key); },
  } });
});
const put = (account: string, store: string, value: string, at = Date.now(), tab = "t") => {
  const key = unsavedKey(account, store);
  assert.ok(keepUnsaved(key, { tab, at, base: "3", page: page(value) }));
  return key;
};
const values = (account: string, store: string, open = none) => unsavedOf(account, store, blocks, open).map(({ page }) => page.content[0]!.props.value);

test("a copy belongs to one account and one store", () => {
  put("a", "s", "mine"); put("b", "s", "another person's"); put("a", "s2", "another store's"); put("a", "s", "newer", Date.now() + 5);
  assert.deepEqual(values("a", "s"), ["newer", "mine"]);
  assert.deepEqual(values("c", "s"), []);
});
test("work of a page that is still open is not offered", () => {
  put("a", "s", "open", Date.now(), "open"); put("a", "s", "left", Date.now(), "gone");
  assert.deepEqual(values("a", "s", (tab: string) => tab === "open"), ["left"]);
});
test("after seven days a copy goes away, and a copy from the future too", () => {
  put("a", "s", "old", Date.now() - 7 * day - 1000); put("b", "s", "old too", Date.now() + 8 * day); put("a", "s", "six days", Date.now() - 6 * day);
  dropOldUnsaved();
  assert.equal(kept.size, 1);
  assert.deepEqual(values("a", "s"), ["six days"]);
});
test("signing out takes all copies away and nothing else", () => {
  kept.set("souqak.join", "1"); put("a", "s", "x"); put("b", "s", "y");
  full = true;
  forgetUnsaved();
  assert.deepEqual([...kept.keys()], ["souqak.join"]);
});
test("only the page and its numbers are kept", () => {
  const key = put("a", "s", "x");
  assert.deepEqual(Object.keys(JSON.parse(kept.get(key)!)).sort(), ["at", "base", "page", "tab"]);
});
test("a browser that keeps nothing, and a copy that is broken", () => {
  const key = put("a", "s", "older");
  full = true;
  assert.equal(keepUnsaved(key, { tab: "t", at: 1, base: "3", page: page("newer") }), false);
  assert.deepEqual(values("a", "s"), [], "an older copy never passes for the newest work");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, get() { throw Error("switched off"); } });
  assert.equal(keepUnsaved(key, { tab: "t", at: 1, base: "3", page: page("x") }), false);
  assert.deepEqual(values("a", "s"), []);
  forgetUnsaved();
});
test("a copy that the editor could not show is left out", () => {
  for (const broken of ["{", "null", JSON.stringify({ tab: "t", at: Date.now(), base: "1", page: { root: { props: {} }, content: [{ type: "Gone", props: { id: "a" } }] } }), JSON.stringify({ tab: "t", at: Date.now(), base: "1", page: {} })])
    kept.set(unsavedKey("a", "s"), broken);
  assert.deepEqual(values("a", "s"), []);
});
