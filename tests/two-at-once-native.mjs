// Two people at the same moment: the last item in stock, and a file that changes while its record is
// sent. The embedded database has one connection and cannot show this. Synthetic data only.
//
// Starts its own disposable PostgreSQL 17, so it runs on GitHub's machine and not on the demo PC:
//   SOUQAK_PG_BIN=<PostgreSQL 17 bin folder> node --test tests/two-at-once-native.mjs
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, open, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import pg from "pg";
import { createDatabase } from "../lib/server/db.ts";
import { createShopperBasket } from "../lib/server/shopper-basket.ts";
import { customers, prepare } from "./fixtures/app-database.mjs";
import { form, value } from "./fixtures/product-options.mjs";

const bin = process.env.SOUQAK_PG_BIN;
const exe = name => join(bin, name + (process.platform === "win32" ? ".exe" : ""));
const host = "127.0.0.1";

/** A new PostgreSQL in its own temporary folder, stopped and deleted after the test. */
async function startServer(t) {
  assert.ok(bin, "Set SOUQAK_PG_BIN to the PostgreSQL 17 bin folder");
  const root = await mkdtemp(join(tmpdir(), "souqak-two-"));
  const data = join(root, "data");
  const passwordFile = join(root, "init-password");
  const adminPassword = randomBytes(32).toString("hex");
  const appPassword = randomBytes(32).toString("hex");
  let server, log, admin, pool;
  t.after(async () => {
    try {
      await Promise.all([admin?.end(), pool?.end()]);
    } finally {
      try {
        if (server?.pid && server.exitCode === null && server.signalCode === null) {
          const exited = once(server, "exit");
          execFileSync(exe("pg_ctl"), ["-D", data, "-m", "fast", "-w", "stop"], { timeout: 30_000 });
          await exited;
        }
      } finally {
        await log?.close();
      }
      await rm(root, { recursive: true, force: true, maxRetries: 3 });
    }
  });

  await writeFile(passwordFile, adminPassword + "\n", { mode: 0o600 });
  execFileSync(exe("initdb"), ["-D", data, "-U", "fixture", "--auth=scram-sha-256",
    "--pwfile=" + passwordFile, "--no-locale", "-E", "UTF8"], { timeout: 60_000 });
  await rm(passwordFile);
  const socket = createServer().listen(0, host);
  await once(socket, "listening");
  const { port } = socket.address();
  await new Promise(resolve => socket.close(resolve));
  log = await open(join(root, "postgres.log"), "w");
  server = spawn(exe("postgres"), ["-D", data, "-h", host, "-p", String(port),
    "-c", "unix_socket_directories="], { stdio: ["ignore", log.fd, log.fd] });
  await once(server, "spawn");
  const connection = { host, port, database: "postgres", ssl: false,
    connectionTimeoutMillis: 3_000, query_timeout: 10_000 };
  for (let attempt = 0; !admin; attempt++) {
    const client = new pg.Client({ ...connection, user: "fixture", password: adminPassword });
    try {
      await client.connect();
      admin = client;
    } catch (error) {
      await client.end();
      if (server.exitCode !== null || attempt === 60) throw error;
      await delay(150);
    }
  }
  t.diagnostic("Native PostgreSQL " + (await admin.query("SHOW server_version")).rows[0].server_version);
  const { auth, a, b } = customers();
  await prepare({ exec: sql => admin.query(sql), query: (sql, values) => admin.query(sql, values),
    password: appPassword }, a.id, b.id);
  pool = new pg.Pool({ ...connection, user: "souqak_app", password: appPassword, max: 4,
    options: "-c jit=off" }); // As lib/server/db.ts does.
  return { auth, a, b, db: createDatabase(pool), admin: async (sql, values) => (await admin.query(sql, values)).rows };
}

test("two people at the same moment", { timeout: 120_000 }, async t => {
  const { auth, a, b, db, admin } = await startServer(t);
  const one = async (sql, values) => (await admin(sql, values))[0];
  const answer = async (query, call, values) => (await query(`SELECT souqak.${call} AS answer`, values)).rows[0].answer;
  const who = (person, businessId) => ({ personId: person.id, businessId });
  const ask = (identity, call, values) => db.transaction(identity, query => answer(query, call, values));

  const stopped = Error("The first one stops without saving");
  /**
   * `first` has done its work but not saved it. `second` starts and must be seen waiting for a lock.
   * Only then `first` saves, or stops when `saves` is false. Returns both answers.
   */
  async function overlap(first, second, saves = true) {
    let finish, done;
    const mayEnd = new Promise(resolve => { finish = resolve; });
    const worked = new Promise((resolve, reject) => {
      done = db.transaction(first.as, async query => {
        const value = await answer(query, first.call, first.values);
        resolve(value);
        await mayEnd;
        if (!saves) throw stopped;
      });
      done.catch(reject);
    });
    done = done.catch(error => { if (error !== stopped) throw error; });
    const firstAnswer = await worked;
    let settled = false;
    const waiting = ask(second.as, second.call, second.values).finally(() => { settled = true; });
    waiting.catch(() => {});
    let blocked = false;
    try {
      for (let tries = 0; tries < 80 && !blocked && !settled; tries++) {
        blocked = (await one(`SELECT count(*)::int AS n FROM pg_stat_activity
          WHERE usename='souqak_app' AND wait_event_type='Lock'`)).n > 0;
        if (!blocked) await delay(20);
      }
    } finally {
      finish();
    }
    await done;
    const secondAnswer = await waiting;
    assert.ok(blocked, "the second one must wait for the first: " + JSON.stringify(secondAnswer));
    return [firstAnswer, secondAnswer];
  }

  // ---------------------------------------------------------------- The last item in stock
  const address = { country: "SA", firstName: "Test", lastName: "Person", region: "riyadh", city: "Riyadh",
    district: null, building: "1", buildingType: "villa", postalCode: "12345", phone: "+966500000000",
    fullAddress: "Example street 1" };
  const basket = createShopperBasket(auth, () => true, db.forAccount());
  const choices = new Map();
  // Both want the same two products. They put them in the basket in opposite order.
  for (const [person, slugs] of [[a, ["shop-a-cup", "shop-b-cup"]], [b, ["shop-b-cup", "shop-a-cup"]]]) {
    const id = randomUUID();
    assert.equal((await ask(who(person), "add_address($1,$2::jsonb,false,20)", [id, JSON.stringify(address)])).outcome, "ok");
    choices.set(person, JSON.stringify({ delivery: "standard", method: "card", address: { id, revision: "1" } }));
    for (const slug of slugs) {
      const selection = await basket.select(person.session, slug);
      const { revision } = await basket.read(person.session);
      await basket.write(person.session, revision, { type: "quantity", slug, quantity: 1, selection });
    }
  }
  const review = async person => {
    const seen = await ask(who(person), "review_checkout($1::jsonb)", [choices.get(person)]);
    assert.equal(seen.outcome, "ok", JSON.stringify(seen));
    return seen.review.review;
  };
  const placing = async person => ({ as: who(person), call: "place_order($1,$2,$3::jsonb)",
    values: [randomUUID(), await review(person), choices.get(person)] });
  const settle = (person, id, result) => ask(who(person), "settle_simulated_payment($1,$2)", [id, result]);
  const lastPiece = () => admin("UPDATE inventory.stock SET on_hand=1, revision=revision+1");
  const stock = async () => (await admin("SELECT on_hand::int, held::int, hold_count::int FROM inventory.stock ORDER BY product_id"))
    .map(row => [row.on_hand, row.held, row.hold_count]);
  const open = async () => (await one(
    "SELECT count(*)::int AS n FROM souqak.shopper_orders WHERE status='awaiting_payment'")).n;

  await t.test("the second buyer of the last piece waits, and is told that it is gone", async () => {
    await lastPiece();
    const [first, second] = await overlap(await placing(a), await placing(b));
    assert.equal(first.outcome, "ok");
    assert.equal(second.outcome, "changed");
    assert.deepEqual(second.review.lines.map(line => line.availability), ["out-of-stock", "out-of-stock"]);
    assert.deepEqual([await stock(), await open()], [[[1, 1, 1], [1, 1, 1]], 1]);
    assert.equal((await settle(a, first.order.id, "abandoned")).outcome, "ok");
    assert.deepEqual([await stock(), await open()], [[[1, 0, 0], [1, 0, 0]], 0]);
  });

  await t.test("when the first buyer's order is not saved, the second one gets the piece", async () => {
    const [first, second] = await overlap(await placing(a), await placing(b), false);
    assert.deepEqual([first.outcome, second.outcome], ["ok", "ok"]);
    assert.deepEqual([await stock(), await open()], [[[1, 1, 1], [1, 1, 1]], 1]);
    assert.equal((await settle(b, second.order.id, "abandoned")).outcome, "ok");
  });

  await t.test("25 times at once: always one order, never none, never two", async () => {
    const wins = [0, 0];
    for (let round = 0; round < 25; round++) {
      const [one, two] = [await placing(a), await placing(b)];
      const answers = await Promise.all([one, two].map(({ as, call, values }) => ask(as, call, values)));
      assert.deepEqual(answers.map(x => x.outcome).sort(), ["changed", "ok"], "round " + round);
      assert.deepEqual([await stock(), await open()], [[[1, 1, 1], [1, 1, 1]], 1]);
      const winner = answers.findIndex(x => x.outcome === "ok");
      wins[winner]++;
      assert.equal((await settle([a, b][winner], answers[winner].order.id, "abandoned")).outcome, "ok");
    }
    t.diagnostic("Won: " + wins.join(" and "));
    assert.deepEqual(await stock(), [[1, 0, 0], [1, 0, 0]]);
  });

  await t.test("paid once, the last piece is sold once", async () => {
    const { as, call, values } = await placing(a);
    const { order } = await ask(as, call, values);
    const paid = await Promise.all([1, 2].map(() => settle(a, order.id, "succeeded")));
    assert.deepEqual(paid.map(x => x.outcome), ["ok", "ok"], "a double click");
    assert.deepEqual(await stock(), [[0, 0, 0], [0, 0, 0]]);
  });

  // ---------------------------------------------------------------- A file and its record
  const picture = { name: "cup.png", mediaType: "image/png", bytes: 1000, width: 600, height: 600, sha256: "a".repeat(64) };
  async function begin(as, purpose, store, parent) {
    const [key, click] = [randomUUID(), randomUUID()];
    const begun = await ask(as, "begin_upload($1,$2,$3,$4,$5,$6)", [key, click, store, purpose, parent, picture.bytes]);
    assert.deepEqual(begun, { outcome: "ok" });
    return { as, call: "finish_upload($1,$2,$3,$4,$5,$6,$7)",
      values: [key, click, store, purpose, parent, "f-" + randomUUID(), picture] };
  }
  async function upload(as, purpose, store = null, parent = null) {
    const { call, values } = await begin(as, purpose, store, parent);
    const saved = await ask(as, call, values);
    assert.equal(saved.outcome, "ok", JSON.stringify(saved));
    return saved.file;
  }
  const paper = "application-document";
  const papers = async record => (await admin("SELECT id, revision::int FROM souqak.files WHERE parent_id=$1 ORDER BY position",
    [record])).map(row => [row.id, row.revision]);

  // No piece sends a record with files yet, so this one follows the contract in 2026-12-24-12-shared-files.sql.
  await admin(`SET ROLE sq_owner;
    CREATE TABLE souqak.test_records (id text PRIMARY KEY, person text, sent boolean NOT NULL DEFAULT false);
    CREATE FUNCTION souqak.test_record_files(store_id text, parent text, step text) RETURNS boolean LANGUAGE plpgsql
    SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    DECLARE r souqak.test_records%ROWTYPE;
    BEGIN
      IF parent IS NULL THEN RETURN step = 'add'; END IF;
      IF step IN ('add', 'change') THEN
        SELECT * INTO r FROM souqak.test_records x WHERE x.id = parent FOR SHARE;
        RETURN FOUND AND r.person = souqak.request_user() AND NOT r.sent;
      END IF;
      RETURN step = 'read' AND EXISTS (SELECT FROM souqak.test_records x
        WHERE x.id = parent AND x.person = souqak.request_user());
    END $$;
    CREATE FUNCTION souqak.test_send(record text, ids text[]) RETURNS jsonb LANGUAGE plpgsql
    SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    DECLARE refusal text;
    BEGIN
      PERFORM 1 FROM souqak.test_records x WHERE x.id = record AND NOT x.sent FOR UPDATE;
      IF NOT FOUND THEN RETURN '{"outcome":"closed"}'; END IF;
      refusal := souqak.attach_files(NULL, 'application-document', record, ids);
      IF refusal IS NOT NULL THEN RETURN jsonb_build_object('outcome', refusal); END IF;
      UPDATE souqak.test_records SET sent = true WHERE id = record;
      RETURN jsonb_build_object('outcome', 'ok');
    END $$;
    UPDATE souqak.file_purposes SET gate='souqak.test_record_files' WHERE name='application-document';
    RESET ROLE`);
  async function record() {
    const id = "r-" + randomUUID();
    await admin("INSERT INTO souqak.test_records VALUES ($1,$2)", [id, a.id]);
    return id;
  }
  const send = (id, ids = []) => ({ as: who(a), call: "test_send($1,$2)", values: [id, ids] });
  const changes = (file, revision, next) => [
    { as: who(a), call: "replace_file($1,$2,$3)", values: [file, revision, next] },
    { as: who(a), call: "delete_file($1,$2)", values: [file, revision] },
  ];

  await t.test("a draft that is being sent with its record is not changed any more", async () => {
    // Revision 1 is what the other tab saw, 2 is the one it could guess.
    for (const revision of [1, 2]) for (const which of [0, 1]) {
      const [id, draft, next] = [await record(), await upload(who(a), paper), await upload(who(a), paper)];
      const [sent, change] = await overlap(send(id, [draft.id]), changes(draft.id, revision, next.id)[which]);
      assert.equal(sent.outcome, "ok");
      assert.deepEqual(change, { outcome: "stale", revision: "2" });
      assert.deepEqual(await papers(id), [[draft.id, 2]]);
    }
  });

  await t.test("a file of a record that is being sent is not changed, and nothing is added", async () => {
    for (const which of [0, 1, 2]) {
      const id = await record();
      const [file, next] = [await upload(who(a), paper, null, id), await upload(who(a), paper)];
      const second = which === 2 ? await begin(who(a), paper, null, id) : changes(file.id, 1, next.id)[which];
      const [sent, change] = await overlap(send(id), second);
      assert.deepEqual([sent.outcome, change.outcome], ["ok", "denied"]);
      assert.deepEqual(await papers(id), [[file.id, 1]]);
    }
  });

  await t.test("a change that came first is finished before the record is sent", async () => {
    const id = await record();
    const [file, next] = [await upload(who(a), paper, null, id), await upload(who(a), paper)];
    const [change, sent] = await overlap(changes(file.id, 1, next.id)[0], send(id));
    assert.deepEqual([change.outcome, sent.outcome], ["ok", "ok"]);
    assert.deepEqual(await papers(id), [[file.id, 2]]);
  });

  // ---------------------------------------------------------------- Pictures of a product
  const inShop = person => who(person, "shop-a");
  const catalog = ["vendor.catalog.read", "vendor.catalog.write"];
  await admin("UPDATE souqak.memberships SET permissions=$2 WHERE user_id=$1", [a.id, [...catalog, "vendor.catalog.publish"]]);
  await admin("INSERT INTO souqak.memberships VALUES ($1,'shop-a',true,$2)", [b.id, catalog]);

  await t.test("a member who may not publish changes no picture while the product is being published", async () => {
    const file = await upload(inShop(b), "product-picture", "shop-a", "shop-a-draft");
    const publish = { as: inShop(a), call: "publish_product($1)", values: ["shop-a-draft"] };
    const [, change] = await overlap(publish, { as: inShop(b), call: "delete_file($1,1)", values: [file.id] });
    assert.equal((await one("SELECT published FROM souqak.products WHERE id='shop-a-draft'")).published, true);
    assert.equal(change.outcome, "denied");
    assert.equal((await papers("shop-a-draft")).length, 1);
  });

  await t.test("two pictures for one product at once are both saved, also while Souqak approves products", async () => {
    // The switch is on only in this disposable database.
    const approval = on => admin("INSERT INTO souqak.listing_review_switch (is_on, actor) VALUES ($1,'test')", [on]);
    await admin("UPDATE souqak.memberships SET permissions=$2 WHERE user_id=$1 AND merchant_id='shop-a'",
      [b.id, [...catalog, "vendor.catalog.publish"]]);
    for (let round = 0; round < 4; round++) {
      await admin("DELETE FROM souqak.files WHERE parent_id='shop-a-cup'");
      await approval(false);
      await admin("UPDATE souqak.products SET published=true, waiting=false WHERE id='shop-a-cup'");
      await approval(true);
      const uploads = await Promise.all([a, b].map(person => begin(inShop(person), "product-picture", "shop-a", "shop-a-cup")));
      const saved = await Promise.all(uploads.map(({ as, call, values }) => ask(as, call, values)));
      assert.deepEqual(saved.map(x => x.outcome), ["ok", "ok"]);
      assert.equal((await papers("shop-a-cup")).length, 2);
      assert.deepEqual(await one("SELECT published, waiting FROM souqak.products WHERE id='shop-a-cup'"),
        { published: false, waiting: true });
    }
    const { call, values, as } = await begin(inShop(a), "product-picture", "shop-a", "shop-a-cup");
    const [first, second] = await overlap({ as, call, values }, await begin(inShop(b), "product-picture", "shop-a", "shop-a-cup"));
    assert.deepEqual([first.outcome, second.outcome], ["ok", "ok"]);
  });

  // ---------------------------------------------------------------- From how many pieces down a product is low
  await t.test("two people set the threshold of one supplier at once: one is saved, the other is told", async () => {
    await admin("INSERT INTO souqak.stores (id, active, kind, label) VALUES ('sup-two-at-once',true,'supplier','Test supplier')");
    for (const person of [a, b]) await admin("INSERT INTO souqak.memberships VALUES ($1,'sup-two-at-once',true,'{supplier.stock.write}')", [person.id]);
    const save = (person, units, revision) => ({ as: who(person, "sup-two-at-once"), call: "save_stock_threshold($1,$2)", values: [units, revision] });
    const stored = () => one(`SELECT t.units, t.revision::int, (SELECT count(*)::int FROM souqak.setting_history h
      WHERE h.merchant_id=t.merchant_id AND h.subject='stock_threshold') AS lines FROM souqak.stock_thresholds t WHERE t.merchant_id='sup-two-at-once'`);

    // The first save of all is not kept, so the second one takes its place.
    const [, instead] = await overlap(save(a, 3, 0), save(b, 4, 0), false);
    assert.deepEqual([instead.outcome, await stored()], ["ok", { units: 4, revision: 1, lines: 1 }]);
    await admin("DELETE FROM souqak.stock_thresholds WHERE merchant_id='sup-two-at-once'");
    // Nothing is stored yet, so there is no row to lock.
    const [first, second] = await overlap(save(a, 5, 0), save(b, 6, 0));
    assert.deepEqual([first.outcome, second.outcome, await stored()], ["ok", "stale", { units: 5, revision: 1, lines: 2 }]);
    const [third, fourth] = await overlap(save(b, 7, 1), save(a, 8, 1));
    assert.deepEqual([third.outcome, fourth.outcome, await stored()], ["ok", "stale", { units: 7, revision: 2, lines: 3 }]);
  });

  // ---------------------------------------------------------------- Whether anybody counted a size
  await t.test("a first count of zero, a sale and a count at once, and a size offered again", async () => {
    const store = "sup-two-at-once", good = given => { assert.equal(given.outcome, "ok", JSON.stringify(given)); return given; };
    const rights = ["vendor.taxonomy.write", "vendor.taxonomy.publish", "supplier.catalog.read", "supplier.catalog.write", "supplier.catalog.publish", "supplier.stock.write"];
    await admin("UPDATE souqak.memberships SET permissions=$2 WHERE merchant_id=$1", [store, rights]);
    await admin("INSERT INTO team_private.state (merchant_id, payload) VALUES ($1,$2)", [store, JSON.stringify({ members: [[a.id, { membershipVersion: "v1" }]], pending: [], events: [] })]);
    await admin("INSERT INTO inventory.entitlements VALUES ($1,$2,'v1','inventory.read')", [a.id, store]);
    // The app may not move stock by itself, so the sale that stays open goes through a function of this test.
    await admin(`SET ROLE sq_owner;
      CREATE FUNCTION souqak.test_move(target text, units integer, step text) RETURNS jsonb LANGUAGE sql
      SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$ SELECT to_jsonb(souqak.move_option_stock(target, units, step)) $$;
      RESET ROLE`);
    const { term } = good(await ask(who(a, store), "change_term($1,NULL,'create',$2::jsonb)", ["t-" + randomUUID(), JSON.stringify(form("attribute", "Size", { values: [value("S"), value("M")] }))]));
    const save = async (id, revision, sizes) => good(await ask(who(a, store), "save_product_options($1,$2,$3::jsonb)", [id, revision, JSON.stringify({ options: [term.id],
      combinations: sizes.map(([n, onHand]) => ({ valueIds: [term.values[n].id], sku: null, priceMinor: 1000, originalPriceMinor: 1000, onHand })) })])).product;
    const make = async (id, onHand) => {
      await admin(`INSERT INTO souqak.products (id, merchant_id, slug, published, name_ar, name_en, description_ar, description_en, category,
        brand, price_halalas, original_halalas, rating, store_label, cost_halalas) VALUES ($1,$2,$1,false,$1,$1,'a','b','c','d',1000,1000,0,'s',1)`, [id, store]);
      return (await save(id, 0, [[0, onHand]])).combinations[0].id;
    };
    const size = id => one("SELECT on_hand::int, held::int, stock_revision::int AS revision, stock_counted AS counted FROM souqak.product_combinations WHERE id=$1", [id]);
    const count = (person, product, id, onHand, seen) => ({ as: who(person, store), call: "set_option_stock($1,$2::jsonb)", values: [product, JSON.stringify([{ id, onHand, stockRevision: String(seen) }])] });
    const move = (id, units, step) => ({ as: who(b, store), call: "test_move($1,$2,$3)", values: [id, units, step] });

    // Two people enter the first zero of the same size.
    const fresh = await make("size-first", null);
    const lines = async () => (await one("SELECT count(*)::int AS n FROM souqak.catalog_history WHERE record_id='size-first' AND action='stock'")).n;
    assert.deepEqual([await size(fresh), await lines()], [{ on_hand: 0, held: 0, revision: 1, counted: false }, 0]);
    const [first, second] = await overlap(count(a, "size-first", fresh, 0, 1), count(b, "size-first", fresh, 0, 1));
    assert.deepEqual([first.outcome, second.outcome], ["ok", "stock_changed"]);
    assert.deepEqual([await size(fresh), await lines()], [{ on_hand: 0, held: 0, revision: 2, counted: true }, 1]);

    // A row from before the mark: five pieces, all of them held, and a sale that is not finished.
    const old = await make("size-old", 5);
    assert.equal(await ask(who(b, store), "test_move($1,5,'hold')", [old]), "ok");
    const unmark = () => admin("UPDATE souqak.product_combinations SET stock_counted=NULL WHERE id=$1", [old]);
    await unmark();
    assert.deepEqual(await size(old), { on_hand: 5, held: 5, revision: 3, counted: null });
    const [, counted] = await overlap(move(old, 5, "sell"), count(a, "size-old", old, 5, 3), false);
    assert.deepEqual([counted.outcome, await size(old)], ["ok", { on_hand: 5, held: 5, revision: 4, counted: true }], "the sale was not kept");
    await unmark();
    const [sold, refused] = await overlap(move(old, 5, "sell"), count(a, "size-old", old, 5, 4));
    assert.deepEqual([sold, refused.outcome, await size(old)], ["ok", "stock_changed", { on_hand: 0, held: 0, revision: 5, counted: true }]);

    // Taken away and offered again.
    const back = await make("size-back", 5);
    await save("size-back", 1, [[1, 2]]);
    await save("size-back", 2, [[0, null]]);
    assert.deepEqual(await size(back), { on_hand: 0, held: 0, revision: 3, counted: false });
    const list = async state => Object.fromEntries((good(await ask(who(a, store), "list_supplier_stock(NULL,$1,1,20)", [state]))).items.map(item => [item.id, [item.stock, item.state]]));
    assert.deepEqual(await list(null), { "size-first": [0, "out"], "size-old": [0, "out"], "size-back": [null, "unknown"] });
    assert.deepEqual(await list("unknown"), { "size-back": [null, "unknown"] });
  });
});
