// Files from the request to the storage and back: the real handler, the app's own transactions, the
// embedded database, and the simulated storage in a temporary folder that this test removes.
// Run with: node --test tests/files-routes.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { PGlite, protocol } from "@electric-sql/pglite";
import { createDatabase } from "../lib/server/db.ts";
import { scanWaitingFiles } from "../lib/server/file-store.ts";
import { createFiles } from "../lib/server/files.ts";
import { createSimulatedFileStore, createSimulatedVirusScanner, simulatedVirus } from "../lib/server/simulated-file-store.ts";
import { jpeg, pdf, png } from "./file-samples.ts";

// The switches of lib/server/access-switches.ts, off by default: tests/access-switches.test.ts.
process.env.SOUQAK_PUBLIC_STORES = "1";

const origin = "http://127.0.0.1:3000";
const catalog = ["vendor.catalog.read", "vendor.catalog.write", "vendor.catalog.publish"];
// A store and rights there, or nothing for people without a store.
const people = {
  owner: ["shop-a", catalog],
  writer: ["shop-a", ["vendor.catalog.read", "vendor.catalog.write"]],
  reader: ["shop-a", ["vendor.catalog.read"]],
  other: ["shop-b", catalog],
  maker: ["shop-s", ["supplier.catalog.read", "supplier.catalog.write"]],
  misfit: ["shop-s", catalog],
  applicant: [], stranger: [],
};

let folder;
test("files from the request to the storage and back", async t => {
  folder = await mkdtemp(join(tmpdir(), "souqak-files-"));
  const pglite = new PGlite();
  t.after(async () => {
    await pglite.close();
    await rm(folder, { recursive: true, force: true });
  });
  await pglite.exec(`
    CREATE ROLE migrator; CREATE ROLE sq_guest; CREATE ROLE sq_publish; CREATE ROLE sq_member;
    CREATE ROLE sq_shopper; CREATE ROLE sq_accounts; CREATE ROLE sq_app; CREATE ROLE app_login IN ROLE sq_app;
    CREATE ROLE sq_worker; CREATE ROLE sq_payments;
    CREATE ROLE sq_scanner; CREATE ROLE scan_login IN ROLE sq_scanner;
    GRANT sq_guest, sq_member, sq_shopper, sq_accounts TO sq_app WITH INHERIT TRUE, SET FALSE;
    GRANT sq_publish TO migrator WITH INHERIT FALSE, SET TRUE;`);
  const { rows: [{ name: database }] } = await pglite.query("SELECT current_database() AS name");
  await pglite.exec(`ALTER DATABASE ${database} OWNER TO migrator; SET ROLE migrator`);
  const migrations = new URL("../db/migrations/", import.meta.url);
  for (const name of (await readdir(migrations)).filter(name => name.endsWith(".sql")).sort())
    await pglite.exec(await readFile(new URL(name, migrations), "utf8"));
  await pglite.exec(`
    GRANT USAGE ON SCHEMA souqak TO sq_scanner;
    GRANT EXECUTE ON FUNCTION souqak.next_file_scans(integer), souqak.set_scan_result(uuid,text) TO sq_scanner;
    RESET ROLE; INSERT INTO souqak.stores (id, active, kind) VALUES
      ('shop-a',true,'vendor'),('shop-b',true,'vendor'),('shop-s',true,'supplier')`);
  for (const [name, [store, permissions]] of Object.entries(people)) {
    await pglite.query("INSERT INTO souqak.identities (user_id) VALUES ($1)", [name]);
    if (store) await pglite.query("INSERT INTO souqak.memberships VALUES ($1,$2,true,$3)", [name, store, permissions]);
  }
  await pglite.query(`INSERT INTO souqak.products VALUES
    ('cup','shop-a','cup',false,'a','b','c','d','cat','brand',101,110,4,'store',7),
    ('bolt','shop-s','bolt',false,'a','b','c','d','cat','brand',101,110,4,'store',7)`);

  // The single connection of PGlite, for one login at a time.
  let free = Promise.resolve();
  async function lease(login) {
    const before = free;
    let done;
    free = new Promise(resolve => { done = resolve; });
    await before;
    if (login) await pglite.exec(`SET SESSION AUTHORIZATION ${login}`);
    return async () => {
      await pglite.exec("SET SESSION AUTHORIZATION postgres");
      done();
    };
  }
  async function admin(sql, values) {
    const release = await lease();
    try {
      return (await pglite.query(sql, values)).rows;
    } finally {
      await release();
    }
  }
  // What goes wrong once, at the call it names: "fails", or its COMMIT is "saved" or "lost" without an answer.
  let trouble = null;
  const pool = {
    async connect() {
      const release = await lease("app_login");
      let last = "";
      return {
        async query({ text, values }) {
          const now = trouble && (text === "COMMIT" ? last : text).includes(trouble.call) ? trouble.kind : null;
          if (text === "COMMIT") {
            if (now === "saved" || now === "lost") {
              trouble = null;
              await pglite.exec(now === "saved" ? "COMMIT" : "ROLLBACK");
              throw Error("Connection terminated unexpectedly");
            }
            const { messages } = await pglite.execProtocol(protocol.serialize.query(text));
            return { rows: [], rowCount: null, command: messages.find(m => m.name === "commandComplete").text };
          }
          last = text;
          if (now === "fails") {
            trouble = null;
            throw Error("Connection terminated unexpectedly");
          }
          const { rows, affectedRows } = await pglite.query(text, values);
          return { rows, rowCount: affectedRows || rows.length };
        },
        release() { void release(); },
        on() {}, removeListener() {},
      };
    },
    on() {}, async end() {},
  };

  const app = createDatabase(pool);
  const bound = (name, store = null) => ({
    accountId: name,
    query: (sql, values) => app.query({ personId: name, businessId: store }, sql, values),
    transaction: work => app.transaction({ personId: name, businessId: store }, work),
  });
  // In the app the person comes from the session cookie. Here a header names them.
  const who = {
    person: async headers => headers.has("person") ? bound(headers.get("person")) : null,
    async member(headers, merchantId) {
      const name = headers.get("person");
      if (!name) return null;
      const [store, permissions] = people[name];
      return { ...bound(name, merchantId), merchantId,
        memberships: store === merchantId ? [{ userId: name, merchantId, active: true, permissions }] : [] };
    },
    staff: async headers => ({ ...bound(headers.get("person")), granted: [] }),
  };
  const parts = { who, guest: (sql, values) => app.query(null, sql, values), origin };
  const store = createSimulatedFileStore(folder);
  const services = { store, scanner: createSimulatedVirusScanner() };
  const { box, file } = createFiles(parts, services);

  const request = (method, name, { body, headers, search = "" } = {}) => new Request(`${origin}/api/files${search}`, {
    method, body, headers: { host: "127.0.0.1:3000", origin, ...(name && { person: name }), ...headers } });
  const read = async response => ({ status: response.status, ...(await response.json()) });
  async function upload(name, content, { purpose = "product-picture", store = "shop-a", record = "cup",
    title = "cup.png", click = randomUUID(), handler = box } = {}) {
    return read(await handler(request("POST", name, { body: content, headers: { "content-length": String(content.length),
      "x-file-name": encodeURIComponent(title), "x-upload-key": click } }), store, purpose, record));
  }
  const paper = { purpose: "application-document", store: null, record: null };
  const open = (name, id, search = name && people[name][0] ? `?as=${people[name][0]}` : "", headers) =>
    file(request("GET", name, { search, headers }), id);
  const change = async (name, method, id, input) => read(await file(method === "DELETE"
    ? request("DELETE", name, { search: `?as=shop-a&revision=${input.revision}` })
    : request("PUT", name, { search: "?as=shop-a", body: JSON.stringify(input), headers: { "content-type": "application/json" } }), id));
  async function scan() {
    const release = await lease("scan_login");
    try {
      return await scanWaitingFiles(async (sql, values) => ({ ...(await pglite.query(sql, values)), rowCount: null }), services);
    } finally {
      await release();
    }
  }
  const publish = published => admin("UPDATE souqak.products SET published=$1 WHERE id='cup'", [published]);
  const count = async table => Number((await admin(`SELECT count(*) FROM souqak.${table}`))[0].count);
  const kept = async () => (await readdir(folder)).length;
  /** Every content belongs to a file or is noted for the cleaning, and every file has its content. */
  async function nothingForgotten() {
    const names = await readdir(folder);
    const files = (await admin("SELECT storage_key AS key FROM souqak.files")).map(row => row.key);
    const noted = (await admin("SELECT storage_key AS key FROM souqak.file_leftovers")).map(row => row.key);
    for (const name of names) assert.ok([...files, ...noted].includes(name.replace(".part", "")), `forgotten: ${name}`);
    for (const key of files) assert.ok(names.includes(key), `a file without content: ${key}`);
    return { files: files.length, noted: noted.length, kept: names.length };
  }

  // What the database says after 10 minutes.
  const later = () => admin("UPDATE souqak.file_leftovers SET due=now()");

  const photo = jpeg(900, 700, { turn: 6 });
  let main;
  await t.test("a picture arrives whole, waits for its scan, and is public only with its product", async () => {
    const sent = await upload("owner", photo, { title: "كوب.jpg" });
    assert.equal(sent.status, 201);
    main = sent.result;
    assert.deepEqual([main.name, main.mediaType, main.bytes, main.width, main.height, main.scan],
      ["كوب.jpg", "image/jpeg", photo.length, 700, 900, "waiting"]);
    assert.deepEqual(await nothingForgotten(), { files: 1, noted: 0, kept: 1 });
    const early = await read(await open("owner", main.id));
    assert.deepEqual([early.status, early.error, early.file.name], [409, "waiting", "كوب.jpg"]);

    assert.equal(await scan(), 1);
    const mine = await open("owner", main.id);
    assert.equal(mine.headers.get("cache-control"), "private, no-store");
    assert.deepEqual(Buffer.from(await mine.arrayBuffer()), photo, "the same bytes come back");
    assert.equal((await open(null, main.id)).status, 401);
    assert.equal((await open("other", main.id)).status, 404);

    await publish(true);
    const shown = await open(null, main.id);
    assert.deepEqual(["cache-control", "content-type", "content-length", "x-content-type-options", "content-security-policy"]
      .map(name => shown.headers.get(name)),
    ["public, no-cache", "image/jpeg", String(photo.length), "nosniff", "default-src 'none'; sandbox"]);
    assert.deepEqual(Buffer.from(await shown.arrayBuffer()), photo);
    const again = await open(null, main.id, "", { "if-none-match": shown.headers.get("etag") });
    assert.deepEqual([again.status, await again.text()], [304, ""]);
    // next/image asks from inside the server, without any header.
    assert.equal((await file(new Request(`${origin}/api/files/${main.id}`), main.id)).status, 200);
    await publish(false);
    assert.equal((await open(null, main.id, "", { "if-none-match": shown.headers.get("etag") })).status, 401);
  });

  await t.test("a supplier adds and sees a picture, and publishing makes it public to nobody", async () => {
    const box = { store: "shop-s", record: "bolt" };
    assert.deepEqual(await upload("misfit", png(600, 600), box), { status: 403, error: "denied" });
    const { result: saved } = await upload("maker", png(600, 600), box);
    await scan();
    await admin("UPDATE souqak.products SET published=true WHERE id='bolt'");
    assert.deepEqual([(await open("maker", saved.id)).status, (await open("misfit", saved.id)).status], [200, 404]);
    assert.deepEqual([(await open(null, saved.id)).status, (await open("applicant", saved.id)).status,
      (await open("owner", saved.id)).status], [401, 404, 404]);
    await admin("DELETE FROM souqak.products WHERE id='bolt'");
    await later();
    const { result: draft } = await upload("applicant", pdf(), paper);
    await read(await file(request("DELETE", "applicant", { search: "?revision=1" }), draft.id));
    assert.deepEqual(await nothingForgotten(), { files: 1, noted: 0, kept: 1 });
  });

  await t.test("a person without a store uploads, and a PDF is saved under its Arabic name", async () => {
    const { result: draft } = await upload("applicant", pdf("licence"), { ...paper, title: "رخصة (1).pdf" });
    await scan();
    const opened = await open("applicant", draft.id);
    assert.equal(opened.headers.get("content-disposition"),
      `attachment; filename*=UTF-8''${encodeURIComponent("رخصة ")}%281%29.pdf`);
    assert.equal(await opened.text(), pdf("licence").toString());
    assert.deepEqual([(await open("stranger", draft.id)).status, (await open(null, draft.id)).status], [404, 401]);
    const list = await read(await box(request("GET", "applicant"), null, "application-document", null));
    assert.deepEqual([list.result.files.map(f => f.id), list.result.open, list.result.limits.maxBytes], [[draft.id], true, 33554432]);
    assert.ok(!JSON.stringify(list).includes("ermissions"), "the screens do not need the names of rights");
    assert.equal((await change("stranger", "DELETE", draft.id, { revision: 1 })).status, 404);
    assert.equal((await read(await file(request("DELETE", "applicant", { search: "?revision=1" }), draft.id))).result, null);
    assert.deepEqual(await nothingForgotten(), { files: 1, noted: 0, kept: 1 });
  });

  await t.test("a double click saves one file and one content", async () => {
    const click = randomUUID();
    const both = await Promise.all([1, 2].map(() => upload("applicant", png(5, 5), { ...paper, click })));
    const third = await upload("applicant", png(5, 5), { ...paper, click });
    assert.deepEqual([...both, third].map(answer => answer.status), [201, 201, 201]);
    assert.equal(new Set([...both, third].map(answer => answer.result.id)).size, 1);
    assert.deepEqual(await nothingForgotten(), { files: 2, noted: 0, kept: 2 });
    assert.deepEqual(await upload("applicant", png(5, 5), { ...paper, purpose: "application-picture", click }),
      { status: 409, error: "key_used" });
    await read(await file(request("DELETE", "applicant", { search: "?revision=1" }), third.result.id));
  });

  await t.test("a refused upload leaves nothing behind", async () => {
    const good = png(600, 600);
    const wrong = field => ({ status: 400, error: "invalid", fields: { file: field } });
    const denied = { status: 403, error: "denied" };
    assert.deepEqual(await upload("reader", good), denied);
    assert.deepEqual(await upload("other", good), denied);
    assert.deepEqual(await upload("applicant", good), denied);
    assert.deepEqual(await upload(null, good), { status: 401, error: "signed_out" });
    assert.deepEqual(await upload("applicant", good, { ...paper, record: "app-1" }), denied, "no piece owns this record yet");
    assert.deepEqual(await upload("owner", good, { purpose: "quote-attachment" }), denied, "closed until its piece joins");
    // Only the database knows the size and the type that this box takes: refused after it was stored.
    assert.deepEqual(await upload("owner", png(599, 600)), wrong("too_small"));
    assert.deepEqual(await upload("owner", pdf()), wrong("wrong_type"));
    assert.deepEqual(await upload("owner", Buffer.from("<script>")), wrong("wrong_type"));
    assert.deepEqual(await upload("owner", Buffer.alloc(10485761)), wrong("too_large"));
    await publish(true);
    assert.deepEqual(await upload("writer", good), denied, "a published product needs the right to publish");
    await publish(false);
    assert.deepEqual(await nothingForgotten(), { files: 1, noted: 0, kept: 1 });
  });

  await t.test("too many uploads under way: try again soon", async () => {
    await admin(`INSERT INTO souqak.file_leftovers
      SELECT gen_random_uuid(), true, now() + interval '1 hour', 'applicant', 1 FROM generate_series(1,10)`);
    const response = await box(request("POST", "applicant", { body: png(5, 5), headers: {
      "content-length": String(png(5, 5).length), "x-file-name": "a.png", "x-upload-key": randomUUID() } }), null, paper.purpose, null);
    assert.deepEqual([response.status, response.headers.get("retry-after"), await response.json()], [503, "10", { error: "busy" }]);
    await admin("DELETE FROM souqak.file_leftovers");
  });

  await t.test("order, replace and delete: the second editor is stale, and old content goes", async () => {
    const { result: draft } = await upload("writer", png(600, 600), { record: null });
    const order = (name, files) => box(request("PUT", name, { body: JSON.stringify({ files }),
      headers: { "content-type": "application/json" } }), "shop-a", "product-picture", "cup").then(read);
    const both = [{ id: draft.id, revision: "1" }, { id: main.id, revision: main.revision }];
    const arranged = await order("writer", both);
    assert.deepEqual(arranged.result.files.map(f => f.id), [draft.id, main.id]);
    assert.deepEqual(await order("owner", both.toReversed()), { status: 409, error: "stale" });
    assert.equal((await order("reader", both)).status, 403);

    const { revision } = arranged.result.files[1];
    const { result: next } = await upload("owner", png(601, 601), { record: null, title: "new.png" });
    assert.equal((await change("reader", "PUT", main.id, { draft: next.id, revision })).status, 403);
    assert.equal((await change("other", "PUT", main.id, { draft: next.id, revision })).status, 404);
    const replaced = await change("owner", "PUT", main.id, { draft: next.id, revision });
    assert.deepEqual([replaced.result.id, replaced.result.name, replaced.result.scan], [main.id, "new.png", "waiting"]);
    assert.deepEqual(await nothingForgotten(), { files: 2, noted: 0, kept: 2 }, "the old content is gone at once");
    assert.deepEqual(await change("writer", "DELETE", main.id, { revision }),
      { status: 409, error: "stale", revision: replaced.result.revision });
    assert.equal((await change("writer", "DELETE", main.id, { revision: replaced.result.revision })).status, 200);
    const list = await read(await box(request("GET", "reader"), "shop-a", "product-picture", "cup"));
    assert.deepEqual(list.result.files.map(f => f.id), [draft.id]);
    assert.deepEqual(list.result.history.slice(0, 2).map(h => [h.action, h.actor]), [["delete", "writer"], ["replace", "owner"]]);
    assert.deepEqual(await nothingForgotten(), { files: 1, noted: 0, kept: 1 });
  });

  await t.test("content that the scanner refuses is never opened", async () => {
    const { result: bad } = await upload("owner", Buffer.concat([png(600, 600), Buffer.from(simulatedVirus)]));
    await scan();
    for (const name of ["owner", "reader"]) {
      const answer = await read(await open(name, bad.id));
      assert.deepEqual([answer.status, answer.error, answer.file.scan], [409, "refused", "refused"]);
    }
    await publish(true);
    assert.equal((await open(null, bad.id)).status, 401);
    await publish(false);
    assert.equal((await change("owner", "DELETE", bad.id, { revision: "1" })).status, 200);
  });

  const broken = put => createFiles(parts, { ...services, store: { ...store, put } }).box;
  await t.test("a step that is killed in the middle leaves nothing behind", async () => {
    const before = await nothingForgotten();
    const unavailable = { status: 503, error: "unavailable" };
    const killed = [
      ["while the storage writes", async key => { await writeFile(join(folder, `${key}.part`), "half"); throw Error("killed"); }],
      ["after the storage took it", async (key, content) => { await store.put(key, content); throw Error("killed"); }],
    ];
    for (const [moment, put] of killed) {
      assert.deepEqual(await upload("owner", png(600, 600), { handler: broken(put) }), unavailable, moment);
      assert.deepEqual(await nothingForgotten(), { files: before.files, noted: 1, kept: before.kept + 1 }, moment);
      // Too early: another upload does not take it for a leftover while it could still finish.
      const { result: next } = await upload("owner", png(600, 600));
      assert.equal(await kept(), before.kept + 2, moment);
      await later();
      assert.equal((await change("owner", "DELETE", next.id, { revision: "1" })).status, 200);
      assert.deepEqual(await nothingForgotten(), { ...before, noted: 0 }, moment);
    }

    trouble = { call: "finish_upload", kind: "fails" };
    assert.deepEqual(await upload("owner", png(600, 600)), unavailable, "the database fails");
    assert.deepEqual(await nothingForgotten(), before);
    trouble = { call: "begin_upload", kind: "fails" };
    assert.deepEqual(await upload("owner", png(600, 600)), unavailable);
    assert.deepEqual(await nothingForgotten(), before);
  });

  await t.test("when nobody knows whether it was saved, nothing is lost and a repeat saves one file", async () => {
    const before = await nothingForgotten();
    for (const kind of ["saved", "lost"]) {
      const click = randomUUID();
      trouble = { call: "finish_upload", kind };
      assert.deepEqual(await upload("owner", png(600, 600), { click }), { status: 503, error: "unconfirmed" }, kind);
      assert.equal(await count("files"), before.files + (kind === "saved" ? 1 : 0), kind);
      await nothingForgotten();
      const { result: again } = await upload("owner", png(600, 600), { click });
      assert.equal(await count("files"), before.files + 1, kind);
      await later();
      assert.equal((await change("owner", "DELETE", again.id, { revision: "1" })).status, 200);
      assert.deepEqual(await nothingForgotten(), before, kind);
    }
  });

  await t.test("a storage that does not delete is asked again later", async () => {
    const { result: next } = await upload("owner", png(600, 600));
    const stuck = createFiles(parts, { ...services, store: { ...store, delete: async () => { throw Error("away"); } } });
    const gone = await stuck.file(request("DELETE", "owner", { search: "?as=shop-a&revision=1" }), next.id);
    assert.equal(gone.status, 200, "the file is deleted for everybody");
    assert.equal((await nothingForgotten()).noted, 1);
    await later();
    const { result: last } = await upload("owner", png(600, 600));
    assert.equal((await nothingForgotten()).noted, 0);
    await change("owner", "DELETE", last.id, { revision: "1" });
  });

  await t.test("a deleted product takes the content of its pictures along", async () => {
    await admin("DELETE FROM souqak.products WHERE id='cup'");
    // Any later change cleans: here a stranger uploads and deletes a draft.
    const { result: draft } = await upload("stranger", pdf(), paper);
    await read(await file(request("DELETE", "stranger", { search: "?revision=1" }), draft.id));
    assert.deepEqual(await nothingForgotten(), { files: 0, noted: 0, kept: 0 });
  });
});

test("the temporary folder is gone", () => assert.equal(existsSync(folder), false));
