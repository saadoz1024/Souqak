import assert from "node:assert/strict";
import test from "node:test";
import { changedPrices, forgetSeen, keepSeen, readSeen } from "../lib/seen-prices.ts";
import { signOut } from "../lib/sign-in.ts";

const box = () => {
  const kept = new Map<string, string>();
  return { kept, getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value), removeItem: (key: string) => void kept.delete(key) };
};

test("a price that went up or down is told with the earlier one", () => {
  assert.deepEqual(changedPrices({ a: 200, b: 50, c: 7, d: 1 }, { a: 100, b: 60, c: 7 }), { a: 100, b: 60 });
  assert.deepEqual(changedPrices({ a: 200 }, { a: 200 }, { a: 100 }), { a: 100 }, "it stays while the page is open");
  assert.deepEqual(changedPrices({ a: 100 }, { a: 200 }, { a: 100 }), { a: 200 });
  assert.deepEqual(changedPrices({ constructor: 5 }, {}), {});
});

test("only products and prices are kept, and a closed or foreign storage breaks nothing", () => {
  const storage = box();
  keepSeen({ a: 100 }, () => storage);
  assert.deepEqual([...storage.kept], [["souqak.prices", '{"a":100}']]);
  assert.deepEqual(readSeen(() => storage), { a: 100 });
  forgetSeen(() => storage);
  assert.equal(storage.kept.size, 0);
  for (const text of ["", "null", "[1", '{"a":"x","b":-1,"c":1.5}']) { storage.kept.set("souqak.prices", text); assert.deepEqual(readSeen(() => storage), {}); }
  const closed = () => { throw Error("closed"); };
  assert.deepEqual(readSeen(closed), {});
  keepSeen({ a: 1 }, closed);
  forgetSeen(closed);
});

test("signing out forgets the prices", async t => {
  const storage = box(), before = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { value: storage, configurable: true });
  t.after(() => { if (before) Object.defineProperty(globalThis, "localStorage", before); else delete (globalThis as { localStorage?: unknown }).localStorage; });
  keepSeen({ a: 1 });
  assert.equal(await signOut(async () => Response.json({ result: {} })), true);
  assert.equal(storage.kept.size, 0);
});
