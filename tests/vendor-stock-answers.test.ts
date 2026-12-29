import assert from "node:assert/strict";
import { test } from "node:test";
import { loadUnits, saveUnits } from "../lib/supplier-inventory.ts";

const offline = async () => { throw Error("offline"); };

test("a vendor's number goes to the vendor's own address, for the account that opened the page", async () => {
  const calls: { address: string; init: RequestInit }[] = [];
  const send = async (address: string, init: RequestInit) => {
    calls.push({ address, init });
    return new Response('{"result":{"units":5,"revision":"1"}}');
  };
  assert.deepEqual(await saveUnits("me", "ven-one", 5, "0", send, "vendor"), { units: 5, revision: "1" });
  assert.deepEqual(await saveUnits("me", "ven-one", null, "1", send, "vendor"), { units: 5, revision: "1" });
  assert.deepEqual(await loadUnits("me", "ven-one", send, "vendor"), { units: 5, revision: "1" });
  assert.deepEqual(calls.map(({ address, init }) => [address, init.method, init.body, new Headers(init.headers).get("x-souqak-account")]), [
    ["/api/vendor/stock-threshold/ven-one", "POST", '{"units":5,"revision":"0"}', "me"],
    ["/api/vendor/stock-threshold/ven-one", "POST", '{"units":null,"revision":"1"}', "me"],
    ["/api/vendor/stock-threshold/ven-one", "GET", undefined, "me"],
  ]);
});

test("a refusal or a missing answer for a vendor is never taken for a save", async () => {
  const save = (status: number, body: string) => saveUnits("me", "ven-one", 5, "0", async () => new Response(body, { status }), "vendor");
  for (const [status, body, expected] of [[409, '{"error":"stale"}', "stale"], [403, '{"error":"denied"}', "denied"], [401, '{"error":"signed_out"}', "signed_out"],
    [409, '{"error":"other_account"}', "other_account"], [503, '{"error":"unavailable"}', "failed"], [404, "", "failed"], [200, "<html>", "unconfirmed"], [502, "<html>", "unconfirmed"]] as const)
    assert.equal(await save(status, body), expected, status + body);
  assert.equal(await saveUnits("me", "ven-one", 5, "0", offline, "vendor"), "unconfirmed");
  assert.equal(await loadUnits("me", "ven-one", offline, "vendor"), null);
  assert.equal(await loadUnits("me", "ven-one", async () => new Response('{"error":"denied"}', { status: 403 }), "vendor"), null);
});
