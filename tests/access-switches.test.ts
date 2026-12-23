// Six kinds of new access are off on every server until its owner says yes: lib/server/access-switches.ts.
import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { closed, isOpen, type Switch } from "../lib/server/access-switches.ts";
import { sendFollowers, storeFollowers } from "../lib/server/lists.ts";

const names = { stores: "SOUQAK_PUBLIC_STORES", sales: "SOUQAK_PUBLIC_SALES", customers: "SOUQAK_CUSTOMER_LISTS",
  investors: "SOUQAK_INVESTOR_FIGURES", returnPhotos: "SOUQAK_RETURN_PHOTOS", supplierPictures: "SOUQAK_SUPPLIER_PICTURES" } as const;
const offValues = [undefined, "", "0", "true", "yes", " 1"];

/** Sets one switch for the rest of the test. */
function set(t: TestContext, name: Switch, value: string | undefined) {
  const before = process.env[names[name]];
  t.after(() => put(before));
  const put = (next: string | undefined) => {
    if (next === undefined) delete process.env[names[name]];
    else process.env[names[name]] = next;
  };
  put(value);
}
/** A database that answers everything, and counts how often it was asked. */
function database(answer: Record<string, unknown> = {}) {
  const asked: string[] = [];
  const query = async (sql: string) => {
    asked.push(sql);
    return { rows: [{ answer: { outcome: "ok", ...answer } }], rowCount: 1 };
  };
  return { query, asked };
}
const said = async (answer: Promise<Response> | Response) => {
  const response = await answer;
  return [response.status, (await response.json() as { error?: string }).error];
};

test("only the exact value 1 opens a switch, and one never opens another", t => {
  for (const name of Object.keys(names) as Switch[]) {
    for (const value of offValues) assert.equal(isOpen(name, { [names[name]]: value }), false, `${name} ${value}`);
    for (const other of Object.keys(names) as Switch[])
      assert.equal(isOpen(other, { [names[name]]: "1" }), other === name);
    set(t, name, undefined);
    assert.deepEqual(closed(name), { ok: false, code: `${name}_closed` });
  }
});

test("the number of followers is closed, for a page that calls the function too", async t => {
  const { query, asked } = database();
  for (const value of offValues) {
    set(t, "stores", value);
    for (const answer of [storeFollowers(query, "shop-a")])
      assert.deepEqual(await answer, { ok: false, code: "stores_closed" }, String(value));
    for (const answer of [sendFollowers(query, "shop-a")])
      assert.deepEqual(await said(answer), [503, "stores_closed"], String(value));
  }
  assert.deepEqual(asked, [], "the database was never asked");
});
