// The search page's way to the database: app login, row rules, public view, snapshot, results.
import assert from "node:assert/strict";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { createDatabase } from "../lib/server/db.ts";
import { catalogGet, publicSnapshot } from "../lib/dashboard-server.ts";
import { searchResults } from "../lib/search-results.ts";
import { customers, prepare } from "./fixtures/app-database.mjs";

test("search reads published products of open stores from the app's database", async t => {
  const pglite = new PGlite();
  t.after(() => pglite.close());
  const { a, b } = customers();
  await prepare({ exec: sql => pglite.exec(sql), query: (sql, values) => pglite.query(sql, values) }, a.id, b.id);
  for (let i = 0; i < 20; i++)
    await pglite.query(`INSERT INTO souqak.products
      VALUES ($1,'shop-a',$1,true,$2,$3,'وصف','Text','home','Brand',$4,20000,4.5,'market',1234)`,
      ["lamp-" + i, "مصباح " + i, "Lamp " + i, 10000 + i]);
  await pglite.exec(`INSERT INTO souqak.stores VALUES ('shop-closed',false);
    INSERT INTO souqak.products VALUES ('lamp-closed','shop-closed','lamp-closed',true,'مصباح','Lamp','و','T','home','Brand',1,1,1,'x',1),
      ('lamp-draft','shop-a','lamp-draft',false,'مصباح','Lamp','و','T','home','Brand',1,1,1,'x',1)`);
  await pglite.exec("SET SESSION AUTHORIZATION souqak_app");
  assert.equal((await pglite.query("SELECT session_user::text AS login")).rows[0].login, "souqak_app");

  let broken = false, open = false;
  const database = createDatabase({
    async connect() {
      return {
        async query({ text, values }) {
          if (broken) throw Error("connection lost");
          const { rows, affectedRows } = await pglite.query(text, values);
          if (text.startsWith("BEGIN")) open = true;
          if (/^(COMMIT|ROLLBACK)/.test(text)) open = false;
          return { rows, rowCount: affectedRows || rows.length, command: text.split(" ")[0] };
        },
        release() {},
        getTransactionStatus: () => open ? "T" : "I",
      };
    },
    on() {},
    async end() {},
  });
  const origin = "http://127.0.0.1:3999";
  process.env.SOUQAK_DATABASE_URL = "postgres://souqak_app@127.0.0.1/none?sslmode=disable";
  process.env.SOUQAK_ORIGIN = origin;
  globalThis.souqakDatabase = database;
  t.after(() => {
    delete process.env.SOUQAK_DATABASE_URL;
    delete process.env.SOUQAK_ORIGIN;
    delete globalThis.souqakDatabase;
  });
  const headers = new Headers({ host: "127.0.0.1:3999" });
  const get = (query, host = "127.0.0.1:3999") => catalogGet(new Request(origin + "/api/catalog" + query, { headers: { host } }));

  const all = (await publicSnapshot(headers)).query(new URLSearchParams()).items;
  assert.equal(all.length, 22, "20 lamps and the two cups of the fixture");
  assert.doesNotMatch(JSON.stringify(all), /closed|draft|cost|merchant|1234/);

  for (const words of ["Lamp", "مصباح"]) {
    const [one, two] = ["1", "2"].map(page => searchResults(all, new URLSearchParams({ q: words, page, sort: "price-asc" })));
    assert.deepEqual([one.total, one.pages, one.items.length, two.items.length], [20, 2, 18, 2], words);
    assert.equal(one.items[0].priceHalalas, 10000);
  }
  assert.equal(searchResults(all, new URLSearchParams("q=zzzz")).nothing, true);

  const answer = await get("?q=Lamp");
  assert.equal(answer.status, 200);
  assert.equal((await answer.json()).count, 20);
  assert.equal((await get("", "evil.example")).status, 403);

  broken = true;
  await assert.rejects(publicSnapshot(headers), /Catalog unavailable/);
  assert.equal((await get("?q=Lamp")).status, 503, "a failed search is not an empty one");
});
