import assert from "node:assert/strict";
import { test } from "node:test";
import { inventoryAddress, loadUnits, readInventory, readUnits, saveUnits } from "../lib/supplier-inventory.ts";

const read = (query: string) => readInventory(new URLSearchParams(query));

test("an address is read back as it was written, and unknown values count as not chosen", () => {
  const asked = { search: "كرسي 50%", stock: "low", page: "3", size: "20" } as const;
  assert.deepEqual(readInventory(new URL("http://x" + inventoryAddress("sup-one", asked, { page: "3" })).searchParams), asked);
  assert.deepEqual(read("stock=lower&page=0&size=7&search=%00"), { search: "", stock: "", page: "1", size: "10" });
  assert.deepEqual(read("stock=__proto__").stock, "");
  assert.equal(inventoryAddress("sup-one", asked, { stock: "" }), "/supplier/products?store=sup-one&search=" + encodeURIComponent("كرسي 50%").replaceAll("%20", "+") + "&size=20");
});

test("only a whole number from 1 to the limit is a threshold, in the digits of both languages", () => {
  for (const [typed, units] of [["5", 5], [" 05 ", 5], ["١٢", 12], ["۷", 7], ["1", 1], ["1000000", 1_000_000]] as const) assert.equal(readUnits(typed), units);
  for (const [typed, why] of [["", "empty"], ["   ", "empty"], ["0", "too_small"], ["-3", "too_small"], ["1.5", "not_whole"], ["1,5", "not_whole"], ["٫٥", "not_whole"],
    ["five", "not_whole"], ["1e3", "not_whole"], ["0x10", "not_whole"], ["1000001", "too_large"], ["9".repeat(20), "too_large"]] as const) assert.equal(readUnits(typed), why, typed);
});

test("an answer that is not ours is never taken for a save", async () => {
  let asked: RequestInit | undefined;
  const sent = (status: number, body: string) => saveUnits("me", "sup-one", 5, "0", async (address, init) => {
    assert.equal(address, "/api/supplier/stock-threshold/sup-one");
    asked = init;
    return new Response(body, { status });
  });
  assert.deepEqual(await sent(200, '{"result":{"units":5,"revision":"1"}}'), { units: 5, revision: "1" });
  assert.deepEqual([asked?.method, asked?.body, new Headers(asked?.headers).get("x-souqak-account")], ["POST", '{"units":5,"revision":"0"}', "me"]);
  for (const [status, body, expected] of [[409, '{"error":"stale"}', "stale"], [403, '{"error":"denied"}', "denied"], [401, '{"error":"signed_out"}', "signed_out"], [409, '{"error":"other_account"}', "other_account"],
    [503, '{"error":"unconfirmed"}', "unconfirmed"], [503, '{"error":"unavailable"}', "failed"], [404, "", "failed"], [200, "<html>", "unconfirmed"], [502, "<html>", "unconfirmed"], [502, '{"error":"bad_gateway"}', "unconfirmed"]] as const)
    assert.equal(await sent(status, body), expected, status + body);
  assert.equal(await saveUnits("me", "sup-one", 5, "0", async () => { throw Error("offline"); }), "unconfirmed");
  assert.equal(await loadUnits("me", "sup-one", async () => { throw Error("offline"); }), null);
  assert.equal(await loadUnits("me", "sup-one", async () => new Response('{"error":"denied"}', { status: 403 })), null);
});
