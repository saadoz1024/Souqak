// Embedded PostgreSQL. Run with: node --test tests/manufacturing.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { changeManufacturing, createManufacturing, listManufacturing, readManufacturing } from "../lib/server/manufacturing.ts";

// Written out here on purpose: the test must not read the list it checks.
const needed = {
  supplier: {
    create: "supplier.manufacturing.write", edit: "supplier.manufacturing.write",
    delete: "supplier.manufacturing.write", send: "supplier.manufacturing.send",
    withdraw: "supplier.manufacturing.send", accept: "supplier.manufacturing.accept",
    receive: "supplier.manufacturing.receive", end: "supplier.manufacturing.receive",
  },
  factory: {
    review: "factory.request.quote", ready: "factory.request.quote", quote: "factory.request.quote",
    reject: "factory.request.reject", plan: "factory.production.plan", start: "factory.production.progress",
    finish: "factory.production.progress", handover: "factory.production.handover",
  },
};
const all = {
  supplier: ["supplier.manufacturing.read", ...new Set(Object.values(needed.supplier))],
  factory: ["factory.request.read", "factory.attachment.read", ...new Set(Object.values(needed.factory))],
};
const people = {
  "person-buyer": ["shop-s", "supplier", all.supplier],
  "person-watcher": ["shop-s", "supplier", ["supplier.manufacturing.read"]],
  "person-porter": ["shop-s", "supplier", ["supplier.manufacturing.receive"]],
  "person-rival": ["shop-x", "supplier", all.supplier],
  "person-anna": ["fab-a", "factory", all.factory],
  "person-viewer": ["fab-a", "factory", ["factory.request.read"]],
  "person-bob": ["fab-b", "factory", all.factory],
  "person-carl": ["fab-c", "factory", all.factory],
  "person-dora": ["fab-d", "factory", all.factory],
};
const label = (en, ar = `${en} بالعربية`) => ({ ar, en });
const wish = {
  factories: ["maker-a", "maker-b", "maker-c"], category: label("Clothing"), productType: label("Hoodie", "هودي"),
  sku: "sw-987654", quantity: 500, color: label("Navy", "كحلي"), sizes: "S/M/L/XL", print: label("Embroidery"),
  fabric: label("Heavy cotton"), notes: "خامة شتوية ثقيلة\nمع طباعة واضحة", speed: "normal", packaging: "custom",
  requirements: "فحص قبل الشحن",
};
const fileId = () => `f-${randomUUID()}`;

test("manufacturing requests, quotes, production and receipt", async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    CREATE ROLE migrator; CREATE ROLE sq_guest; CREATE ROLE sq_publish; CREATE ROLE sq_member;
    CREATE ROLE sq_shopper; CREATE ROLE sq_accounts; CREATE ROLE sq_app; CREATE ROLE app_login IN ROLE sq_app;
    GRANT sq_guest, sq_member, sq_shopper, sq_accounts TO sq_app WITH INHERIT TRUE, SET FALSE;
    GRANT sq_publish TO migrator WITH INHERIT FALSE, SET TRUE;
    DO $$ BEGIN EXECUTE format('ALTER DATABASE %I OWNER TO migrator', current_database()); END $$;
    SET ROLE migrator`);
  const migrations = new URL("../db/migrations/", import.meta.url);
  const migrationFiles = (await readdir(migrations)).filter(name => name.endsWith(".sql")).sort();
  for (const file of migrationFiles) await db.exec(await readFile(new URL(file, migrations), "utf8"));
  await db.exec("RESET ROLE");
  const stores = [...new Set(Object.values(people).map(([store]) => store))];
  for (const store of stores) await db.query("INSERT INTO souqak.stores (id, active) VALUES ($1,true)", [store]);
  for (const [name, [store, , permissions]] of Object.entries(people)) {
    await db.query("INSERT INTO souqak.identities (user_id) VALUES ($1)", [name]);
    await db.query("INSERT INTO souqak.memberships VALUES ($1,$2,true,$3)", [name, store, permissions]);
    // Who names a factory in a draft must also be allowed to see the factories. tests/supplier-factory-create.mjs is about that.
    if (!permissions.includes("supplier.manufacturing.write")) continue;
    await db.query("INSERT INTO dashboard.entitlements VALUES ($1,$2,'supplier','home')", [name, store]);
    await db.query("INSERT INTO directory.entitlements VALUES ($1,$2,'supplier.factories.read')", [name, store]);
  }
  for (const letter of ["a", "b", "c", "d"])
    await db.query("INSERT INTO directory.profiles (merchant_id,kind,profile,active) VALUES ($1,'factory',$2,true)",
      [`fab-${letter}`, { id: `maker-${letter}`, name: label(`Factory ${letter}`), city: label("Jeddah"),
        products: [], capabilities: [], leadDays: 20, minimumUnits: 200 }]);
  await db.query("INSERT INTO directory.profiles (merchant_id,kind,profile,active) VALUES ('shop-s','supplier',$1,true)",
    [{ id: "trader-s", name: label("Trader S", "تاجر س"), city: label("Najran"), products: [],
      category: label("Clothing"), rating: 4.4, minimumHalalas: 0 }]);
  // The factory of fab-d never agreed to be listed.
  await db.exec("UPDATE directory.profiles SET listed=true, approved_revision=revision WHERE merchant_id<>'fab-d'");

  // What lib/server/db.ts does: one shared login, the person and business set for one transaction.
  async function as(name, sql, values, merchantId = people[name][0]) {
    await db.exec("SET SESSION AUTHORIZATION app_login");
    try {
      return await db.transaction(async tx => {
        await tx.query("SELECT set_config('souqak.person_id',$1,true), set_config('souqak.merchant_id',$2,true)",
          [name, merchantId]);
        const result = await tx.query(sql, values);
        return { rows: result.rows, rowCount: result.affectedRows ?? null };
      });
    } finally {
      await db.exec("SET SESSION AUTHORIZATION postgres");
    }
  }
  // `claims` lets a test lie to the server check, to prove the database refuses by itself.
  function actor(name, claims) {
    const [store, side, permissions] = people[name];
    const merchantId = claims?.merchantId ?? store;
    return {
      side, accountId: name, merchantId,
      memberships: [{ userId: name, merchantId, active: true, permissions: claims?.permissions ?? permissions }],
      query: (sql, values) => as(name, sql, values, merchantId),
    };
  }
  const [buyer, anna, bob, carl] = ["buyer", "anna", "bob", "carl"].map(name => actor(`person-${name}`));
  const one = async (sql, values) => (await db.query(sql, values)).rows[0];
  const day = async after => (await one("SELECT (manufacturing.today() + $1::integer)::text AS day", [after])).day;
  const [yesterday, today, soon, later] = [await day(-1), await day(0), await day(10), await day(40)];

  const tables = ["requests", "offers", "batches", "steps", "events", "keys"];
  const everything = async () => {
    const parts = tables.map(name => `(SELECT jsonb_agg(to_jsonb(x) ORDER BY to_jsonb(x)::text) FROM manufacturing.${name} x) AS ${name}`);
    return one(`SELECT ${parts.join(", ")}`);
  };
  // The version the person sees: of the batch or offer that the action names, otherwise of the page.
  async function version(id, action, fields) {
    if (action === "end") return (await one(`SELECT revision::text AS v FROM manufacturing.offers WHERE request_id=$1
      AND status IN ('accepted','production','completed')`, [id]))?.v ?? "1";
    return (await one(`SELECT revision::text AS v FROM (SELECT id, revision FROM manufacturing.requests
      UNION ALL SELECT id, revision FROM manufacturing.offers
      UNION ALL SELECT id, revision FROM manufacturing.batches) x WHERE id=$1`, [fields.batch ?? fields.offer ?? id]))?.v ?? "1";
  }
  async function input(id, action, fields) {
    return { key: randomUUID(), ...(id && { action, revision: await version(id, action, fields) }), ...fields };
  }
  const send = (who, id, body) => changeManufacturing(who.side, who, id, body);
  // A scanned draft, as piece 7 leaves it after an upload.
  async function upload(by = "person-buyer", store = people[by][0]) {
    const id = fileId();
    await db.query(`INSERT INTO souqak.files (id, merchant_id, purpose, name, media_type, bytes, sha256, storage_key, scan,
      uploaded_by, upload_key) VALUES ($1,$2,'manufacturing-attachment','drawing.pdf','application/pdf',1000,$3,$4,'clean',$5,$6)`,
      [id, store, "a".repeat(64), randomUUID(), by, randomUUID()]);
    return id;
  }
  const files = { picture: await upload(), one: await upload(), two: await upload(), rival: await upload("person-rival"),
    colleague: await upload("person-watcher"), none: fileId() };

  /** One click that works. */
  async function click(who, id, action, fields = {}) {
    const result = await send(who, id, await input(id, action, fields));
    assert.ok(result.ok, `${action}: ${JSON.stringify(result)}`);
    return result.value;
  }
  /** One click that is refused. Whatever the reason, it leaves nothing behind. */
  async function refused(who, id, action, fields, expected) {
    const before = await everything();
    const { ok, ...answer } = await send(who, id, await input(id, action, fields));
    assert.equal(ok, false, `${action} should be refused`);
    assert.deepEqual(answer, expected, action);
    assert.deepEqual(await everything(), before, `${action} left something behind`);
  }
  const state = status => ({ code: "status", details: { status } });
  const wrong = errors => ({ code: "invalid", errors });
  const requestOf = async id => (await readManufacturing("supplier", buyer, id)).value;
  const copyOf = async (who, id) => (await readManufacturing("factory", who, id)).value;
  const copies = request => Object.fromEntries(request.offers.map(offer => [offer.factory.id, offer.id]));
  const quote = { quantity: 500, totalMinor: 2_200_000, currency: "SAR", readyOn: later };
  const steps = [
    { name: label("Cutting"), startsOn: today, endsOn: soon },
    { name: label("Sewing"), startsOn: soon, endsOn: later },
  ];
  /** Sends a request to these factories and returns its page. */
  async function sent(change = {}) {
    const draft = await click(buyer, null, "create", { ...wish, ...change });
    return click(buyer, draft.id, "send");
  }
  /** An agreement with maker-a: [request id, id of the factory's copy]. */
  async function agreed(change) {
    const request = await sent({ factories: ["maker-a"], ...change });
    const copy = request.offers[0].id;
    await click(anna, copy, "quote", quote);
    await click(buyer, request.id, "accept", { offer: copy });
    return [request.id, copy];
  }
  const lastBatch = async copy => (await copyOf(anna, copy)).batches.at(-1);
  /** Plans, makes and hands over one batch. */
  async function made(copy, quantity, handed = quantity) {
    await click(anna, copy, "plan", { quantity, steps: [steps[0]] });
    const batch = (await lastBatch(copy)).id;
    await click(anna, copy, "start", { batch, step: 1 });
    await click(anna, copy, "finish", { batch, step: 1 });
    await click(anna, copy, "handover", { batch, quantity: handed });
    return batch;
  }

  await t.test("the whole path, where each click works once and never by half", async () => {
    await db.exec(`CREATE FUNCTION pg_temp.fail() RETURNS trigger LANGUAGE plpgsql AS
      $$ BEGIN RAISE EXCEPTION 'broken on purpose'; END $$;
      CREATE TRIGGER broken BEFORE INSERT ON manufacturing.keys FOR EACH ROW EXECUTE FUNCTION pg_temp.fail();
      ALTER TABLE manufacturing.keys DISABLE TRIGGER broken`);
    let clicks = 0;
    async function step(who, id, action, fields = {}) {
      clicks++;
      const body = await input(id, action, fields);
      const before = await everything();
      // The key is the last thing an action writes, so a failure there comes after all other writes.
      await db.exec("ALTER TABLE manufacturing.keys ENABLE TRIGGER broken");
      assert.equal((await send(who, id, body)).code, "unavailable");
      await db.exec("ALTER TABLE manufacturing.keys DISABLE TRIGGER broken");
      assert.deepEqual(await everything(), before, `${action} was saved by half`);

      const first = await send(who, id, body);
      assert.ok(first.ok, `${action}: ${JSON.stringify(first)}`);
      const after = await everything();
      assert.notDeepEqual(after, before);
      assert.deepEqual(await send(who, id, body), first, `${action} twice`);
      const other = id === null ? { ...body, quantity: 7 } : { ...body, action: who.side === "supplier" ? "withdraw" : "review" };
      for (const name of Object.keys(other)) if (id !== null && !["action", "key", "revision"].includes(name)) delete other[name];
      if (other.action !== action) assert.equal((await send(who, id, other)).code, "reused", `${action} with another content`);
      assert.deepEqual(await everything(), after, `${action} twice changed something`);
      return first.value;
    }

    const draft = await step(buyer, null, "create", { ...wish, files: [files.one, files.two], picture: files.picture });
    assert.deepEqual([draft.status, draft.revision, draft.offers], ["draft", "1", []]);
    assert.deepEqual(draft.factories.map(factory => [factory.id, factory.available, factory.name.en]),
      [["maker-a", true, "Factory a"], ["maker-b", true, "Factory b"], ["maker-c", true, "Factory c"]]);
    const { factories: _, ...written } = wish;
    assert.deepEqual(draft.specification,
      { ...written, wishedOn: null, files: [files.one, files.two], picture: files.picture });
    const id = draft.id;
    assert.equal((await step(buyer, id, "edit", { ...wish, quantity: 450 })).specification.quantity, 450);
    for (const who of [anna, bob, carl])
      assert.equal((await listManufacturing("factory", who, new URLSearchParams())).value.total, 0, "a draft is nobody's request");

    const copy = copies(await step(buyer, id, "send"));
    assert.deepEqual(Object.keys(copy), ["maker-a", "maker-b", "maker-c"]);
    assert.equal((await step(anna, copy["maker-a"], "review")).status, "review");
    assert.equal((await step(anna, copy["maker-a"], "ready")).status, "ready");
    const priced = await step(anna, copy["maker-a"], "quote", { ...quote, notes: "يشمل التغليف" });
    assert.equal(priced.status, "quoted");
    assert.deepEqual({ ...priced.quote, at: "" }, { ...quote, notes: "يشمل التغليف", at: "", validUntil: null });
    // F003 offers the quote on a new request, and a second quote replaces the first.
    await step(bob, copy["maker-b"], "quote", { ...quote, totalMinor: 3_333_333 });
    assert.equal((await step(bob, copy["maker-b"], "quote", { ...quote, totalMinor: 1_987_654 })).quote.totalMinor, 1_987_654);
    const no = await step(carl, copy["maker-c"], "reject", { reason: "لا توجد طاقة إنتاجية" });
    assert.deepEqual([no.status, no.reason, no.quote], ["rejected", "لا توجد طاقة إنتاجية", null]);

    const chosen = await step(buyer, id, "accept", { offer: copy["maker-a"] });
    assert.deepEqual([chosen.status, ...chosen.offers.map(offer => offer.status)], ["accepted", "accepted", "closed", "rejected"]);

    await step(anna, copy["maker-a"], "plan", { quantity: 500, steps });
    const { id: batch } = await lastBatch(copy["maker-a"]);
    const [arranged] = (await requestOf(id)).offers;
    assert.deepEqual([arranged.unplanned, arranged.remainingUnits, arranged.shortUnitsStayOwed], [0, 500, true]);
    assert.equal(Object.hasOwn(await copyOf(anna, copy["maker-a"]), "remainingUnits"), false);
    for (const number of [1, 2]) for (const action of ["start", "finish"])
      await step(anna, copy["maker-a"], action, { batch, step: number });
    assert.equal((await lastBatch(copy["maker-a"])).status, "ready");
    await step(anna, copy["maker-a"], "handover", { batch, quantity: 500, notes: "٢٠ كرتون" });
    const short = await step(buyer, id, "receive", { batch, accepted: 480, damaged: 15, notes: "كرتون مبلل" });
    const [offer] = short.offers;
    assert.deepEqual([short.status, offer.status, offer.unplanned], ["accepted", "production", 20], "a short delivery stays open");
    assert.deepEqual([offer.batches[0].accepted, offer.batches[0].damaged, offer.batches[0].missing], [480, 15, 5]);
    assert.deepEqual([offer.remainingUnits, offer.shortUnitsStayOwed], [20, true]);

    const second = await made(copy["maker-a"], 20);
    const done = await step(buyer, id, "receive", { batch: second, accepted: 20, damaged: 0 });
    assert.deepEqual([done.status, done.offers[0].status, done.offers[0].unplanned], ["completed", "completed", 0]);
    assert.equal(clicks, 18);
    await db.exec("DROP TRIGGER broken ON manufacturing.keys");

    const story = done.timeline.toReversed();
    assert.deepEqual(story.map(line => line.action), ["create", "edit", "send", "send", "send", "review", "ready", "quote",
      "quote", "quote", "reject", "accept", "close", "plan", "start", "finish", "start", "finish", "handover", "receive",
      "plan", "start", "finish", "handover", "receive", "complete"]);
    for (const line of story) {
      assert.equal(line.actor, line.side === "supplier" ? "person-buyer" : null, line.action);
      assert.match(line.at, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
    }
    assert.deepEqual(story.find(line => line.action === "receive").detail, { batch: 1, accepted: 480, damaged: 15, missing: 5 });
    assert.deepEqual(story.at(-1).detail, { agreed: 500, accepted: 500 });
    // Both quotes of maker-b are still in the timeline.
    assert.deepEqual(story.filter(line => line.offer === copy["maker-b"] && line.action === "quote")
      .map(line => line.detail.totalMinor), [3_333_333, 1_987_654]);
    const theirs = (await copyOf(anna, copy["maker-a"])).timeline.toReversed();
    assert.deepEqual(theirs.map(line => line.action), ["send", "review", "ready", "quote", "accept", "plan", "start", "finish",
      "start", "finish", "handover", "receive", "plan", "start", "finish", "handover", "receive", "complete"]);
    for (const line of theirs) assert.equal(line.actor, line.side === "factory" ? "person-anna" : null, line.action);
  });

  await t.test("a factory finds no trace of the others, and neither side finds ids or people of the other", async () => {
    const request = await sent({ files: [await upload()] });
    const copy = copies(request);
    await click(bob, copy["maker-b"], "quote", { ...quote, totalMinor: 1_987_654 });
    await click(carl, copy["maker-c"], "reject", { reason: "Reason of c" });
    await click(anna, copy["maker-a"], "quote", { ...quote, totalMinor: 2_345_678 });
    const own = { a: [anna, 2_345_678], b: [bob, 1_987_654], c: [carl, 0] };
    async function look(letter) {
      const [who] = own[letter];
      const list = await listManufacturing("factory", who, new URLSearchParams());
      const page = await copyOf(who, copy[`maker-${letter}`]);
      assert.equal(list.value.items.filter(item => item.number === page.number).length, 1);
      return { page, seen: JSON.stringify([list, page]) };
    }
    async function noTrace(expectedActions) {
      for (const letter of Object.keys(own)) {
        const { page, seen } = await look(letter);
        assert.deepEqual(page.timeline.map(({ offer, action }) => [offer, action]),
          expectedActions[letter].map(action => [copy[`maker-${letter}`], action]));
        const others = Object.keys(own).filter(other => other !== letter);
        for (const hidden of ["shop-s", "person-buyer", "asked", "factories", request.id,
          ...others.flatMap(other => [`maker-${other}`, `fab-${other}`, `Factory ${other}`, own[other][0].accountId,
            copy[`maker-${other}`], ...(own[other][1] ? [String(own[other][1])] : []), `Reason of ${other}`])])
          assert.ok(!seen.includes(hidden), `maker-${letter} sees ${hidden}`);
        assert.equal(page.trader.name.ar, "تاجر س");
      }
    }
    await noTrace({ a: ["quote", "send"], b: ["quote", "send"], c: ["reject", "send"] });
    await click(buyer, request.id, "accept", { offer: copy["maker-b"] });
    await noTrace({ a: ["close", "quote", "send"], b: ["accept", "quote", "send"], c: ["reject", "send"] });
    // Not chosen: the copy only says closed, with nothing beside it.
    const { page } = await look("a");
    assert.equal(page.status, "closed");
    const { at: _, ...line } = page.timeline[0];
    assert.deepEqual(line, { offer: copy["maker-a"], side: "supplier", actor: null, action: "close", detail: {} });

    const theirs = JSON.stringify([await requestOf(request.id), await listManufacturing("supplier", buyer, new URLSearchParams())]);
    for (const hidden of ["fab-a", "fab-b", "fab-c", "person-anna", "person-bob", "person-carl"])
      assert.ok(!theirs.includes(hidden), `the supplier sees ${hidden}`);
  });

  await t.test("another business can neither read nor change a request", async () => {
    const request = await sent({ factories: ["maker-a", "maker-b"] });
    const copy = copies(request);
    const draft = await click(buyer, null, "create", wish);
    const before = await everything();
    const strangers = [
      [actor("person-rival"), "missing"], [actor("person-rival", { merchantId: "shop-s" }), "denied"],
    ];
    for (const [who, code] of strangers) {
      assert.equal((await readManufacturing("supplier", who, request.id)).code, code);
      for (const [action, fields] of [["edit", wish], ["delete"], ["send"]])
        assert.equal((await send(who, draft.id, await input(draft.id, action, fields ?? {}))).code, code, action);
      for (const [action, fields] of [["withdraw"], ["accept", { offer: copy["maker-a"] }]])
        assert.equal((await send(who, request.id, await input(request.id, action, fields ?? {}))).code, code, action);
      const list = await listManufacturing("supplier", who, new URLSearchParams());
      assert.ok(code === "denied" ? list.code === "denied" : list.value.total === 0);
    }
    for (const [who, code] of [[bob, "missing"], [actor("person-bob", { merchantId: "fab-a" }), "denied"]]) {
      assert.equal((await readManufacturing("factory", who, copy["maker-a"])).code, code);
      for (const [action, fields] of [["review"], ["ready"], ["quote", quote], ["reject", { reason: "x" }], ["plan", { quantity: 1, steps }]])
        assert.equal((await send(who, copy["maker-a"], await input(copy["maker-a"], action, fields ?? {}))).code, code, action);
    }
    // The page of the other side is not a page of this side.
    assert.equal((await readManufacturing("factory", anna, request.id)).code, "missing");
    assert.equal((await readManufacturing("supplier", buyer, copy["maker-a"])).code, "missing");
    // An offer or a batch of another agreement cannot be named either.
    const [, foreign] = await agreed();
    assert.equal((await send(buyer, request.id, await input(request.id, "accept", { offer: foreign }))).code, "missing");
    const batch = await made(foreign, 10);
    assert.equal((await send(buyer, request.id, await input(request.id, "receive", { batch, accepted: 1, damaged: 0 }))).code, "status");
    const [other, mine] = await agreed();
    assert.equal((await send(buyer, other, await input(other, "receive", { batch, accepted: 1, damaged: 0 }))).code, "missing");
    assert.equal((await send(anna, mine, await input(mine, "handover", { batch, quantity: 1 }))).code, "missing");
    const after = await everything();
    for (const row of before.requests) assert.ok(after.requests.some(now => JSON.stringify(now) === JSON.stringify(row)));
  });

  await t.test("each action needs its own permission, on the server and in the database", async () => {
    await db.exec("INSERT INTO souqak.identities (user_id) VALUES ('person-tester')");
    for (const [side, store] of [["supplier", "shop-s"], ["factory", "fab-a"]]) {
      people["person-tester"] = [store, side, []];
      const fn = side === "supplier" ? "change_request" : "change_offer";
      for (const [action, permission] of Object.entries(needed[side])) {
        const without = [...all.supplier, ...all.factory].filter(name => name !== permission);
        const ask = async permissions => {
          await db.query(`INSERT INTO souqak.memberships VALUES ('person-tester',$1,true,$2)
            ON CONFLICT (user_id, merchant_id) DO UPDATE SET permissions=excluded.permissions`, [store, permissions]);
          const { rows } = await as("person-tester", `SELECT manufacturing.${fn}($1,$2,$3,$4,1,'{}') AS answer`,
            [store, randomUUID(), action === "create" ? null : randomUUID(), action]);
          return rows[0].answer;
        };
        assert.deepEqual(await ask(without), { outcome: "denied" }, `${action} in the database`);
        assert.equal((await ask([permission])).outcome, action === "create" ? "ok" : "missing", `${action} with only its permission`);
        const nobody = { ...actor("person-tester", { permissions: without }), query: () => assert.fail("asked the database") };
        const id = action === "create" ? null : randomUUID();
        assert.equal((await send(nobody, id, { key: randomUUID(), ...(id && { action, revision: "1" }) })).code, "denied", `${action} on the server`);
      }
      const read = side === "supplier" ? ["read_request", "list_requests"] : ["read_offer", "list_offers"];
      await db.query("UPDATE souqak.memberships SET permissions=$1 WHERE user_id='person-tester'",
        [[...all.supplier, ...all.factory].filter(name => name !== all[side][0])]);
      for (const [name, value] of [[read[0], randomUUID()], [read[1], "{}"]])
        assert.deepEqual((await as("person-tester", `SELECT manufacturing.${name}($1,$2) AS answer`, [store, value])).rows[0].answer,
          { outcome: "denied" }, name);
      const blind = { ...actor("person-tester", { permissions: [] }), query: () => assert.fail("asked the database") };
      assert.equal((await readManufacturing(side, blind, randomUUID())).code, "denied");
      assert.equal((await listManufacturing(side, blind, new URLSearchParams())).code, "denied");
      await db.exec("DELETE FROM souqak.memberships WHERE user_id='person-tester'");
    }
    for (const name of tables) await assert.rejects(as("person-buyer", `SELECT * FROM manufacturing.${name}`), { code: "42501" });
    const { rows } = await db.query(`SELECT p.proname AS name FROM pg_proc p
      WHERE p.pronamespace='manufacturing'::regnamespace AND has_function_privilege('app_login', p.oid, 'EXECUTE') ORDER BY 1`);
    assert.deepEqual(rows.map(row => row.name),
      ["change_offer", "change_request", "list_offers", "list_requests", "read_offer", "read_offer_files", "read_request"]);
    assert.equal((await one("SELECT count(*)::integer AS n FROM pg_class WHERE relnamespace='manufacturing'::regnamespace AND relkind='r' AND NOT relrowsecurity")).n, 0);
  });

  await t.test("somebody who may receive but not read learns no price", async () => {
    const [request, copy] = await agreed();
    const batch = await made(copy, 500);
    const porter = actor("person-porter");
    assert.equal((await readManufacturing("supplier", porter, request)).code, "denied");
    const answer = await click(porter, request, "receive", { batch, accepted: 500, damaged: 0 });
    assert.deepEqual(Object.keys(answer).sort(), ["id", "number", "revision", "status"]);
    assert.equal(answer.status, "completed");
  });

  await t.test("a revoked member and an inactive store stop at once", async () => {
    const request = await sent({ factories: ["maker-a"] });
    const copy = request.offers[0].id;
    await db.exec("UPDATE souqak.memberships SET active=false WHERE user_id IN ('person-buyer','person-anna')");
    await refused(buyer, request.id, "withdraw", {}, { code: "denied" });
    await refused(anna, copy, "review", {}, { code: "denied" });
    assert.equal((await readManufacturing("supplier", buyer, request.id)).code, "denied");
    assert.equal((await readManufacturing("factory", anna, copy)).code, "denied");
    await db.exec("UPDATE souqak.memberships SET active=true; UPDATE souqak.stores SET active=false WHERE id IN ('shop-s','fab-a')");
    await refused(buyer, null, "create", wish, { code: "denied" });
    await refused(buyer, request.id, "withdraw", {}, { code: "denied" });
    await refused(anna, copy, "quote", quote, { code: "denied" });
    await db.exec("UPDATE souqak.stores SET active=true");
    // Nobody can agree with a business that has been closed since its quote.
    await click(anna, copy, "quote", quote);
    await db.exec("UPDATE souqak.stores SET active=false WHERE id='fab-a'");
    await refused(buyer, request.id, "accept", { offer: copy }, wrong({ offer: "unavailable" }));
    await db.exec("UPDATE souqak.stores SET active=true");
  });

  await t.test("SUP-019 rejects a stale packaging and notes edit through the HTTP handler", async () => {
    const draft = await click(buyer, null, "create", wish);
    const origin = "http://127.0.0.1:3000";
    const handle = createManufacturing("supplier", async () => buyer, origin);
    const url = `${origin}/api/supplier/manufacturing/${buyer.merchantId}/${draft.id}`;
    const edit = (packaging, notes) => handle(new Request(url, {
      method: "POST",
      headers: { host: new URL(origin).host, origin, "content-type": "application/json" },
      body: JSON.stringify({ ...wish, action: "edit", key: randomUUID(), revision: draft.revision, packaging, notes }),
    }), buyer.merchantId, draft.id);

    const currentNotes = "Keep dry\nStack flat";
    const first = await edit("basic", currentNotes);
    assert.equal(first.status, 200);
    const { result } = await first.json();
    assert.equal(result.revision, "2");
    const before = await everything();

    const stale = await edit("none", "Store outdoors");
    assert.equal(stale.status, 409);
    assert.deepEqual(await stale.json(), { error: "stale", revision: result.revision });
    assert.deepEqual(await everything(), before);

    const saved = await requestOf(draft.id);
    assert.equal(saved.revision, result.revision);
    assert.equal(saved.specification.packaging, "basic");
    assert.equal(saved.specification.notes, currentNotes);
  });

  await t.test("the second of two people gets a conflict with the new version", async () => {
    const draft = await click(buyer, null, "create", wish);
    await click(buyer, draft.id, "edit", { ...wish, quantity: 100 });
    for (const [action, fields] of [["edit", { ...wish, quantity: 200 }], ["send"], ["delete"]])
      await refused(buyer, draft.id, action, { revision: "1", ...fields }, { code: "stale", details: { revision: "2" } });
    assert.equal((await requestOf(draft.id)).specification.quantity, 100);

    const request = await click(buyer, draft.id, "send");
    const copy = request.offers[0].id;
    const first = await click(anna, copy, "quote", quote);
    await click(anna, copy, "quote", { ...quote, totalMinor: 9_900_000 });
    // The supplier still looks at the first price.
    await refused(buyer, request.id, "accept", { offer: copy, revision: first.revision },
      { code: "stale", details: { revision: "3" } });
    await click(buyer, request.id, "accept", { offer: copy });
    await refused(anna, copy, "quote", { ...quote, revision: "3" }, { code: "stale", details: { revision: "4" } });
    // Two planners cannot both plan the same units.
    await click(anna, copy, "plan", { quantity: 300, steps });
    await refused(anna, copy, "plan", { quantity: 200, steps, revision: "4" }, { code: "stale", details: { revision: "5" } });
  });

  await t.test("a draft can be deleted and leaves its history, a sent request cannot", async () => {
    const draft = await click(buyer, null, "create", { notes: "فكرة فقط" });
    const body = await input(draft.id, "delete", {});
    assert.equal((await send(buyer, draft.id, body)).value, null);
    assert.deepEqual(await send(buyer, draft.id, body), { ok: true, value: null });
    assert.equal((await readManufacturing("supplier", buyer, draft.id)).code, "missing");
    const { rows } = await db.query("SELECT action, actor FROM manufacturing.events WHERE request_id=$1 ORDER BY id", [draft.id]);
    assert.deepEqual(rows, [{ action: "create", actor: "person-buyer" }, { action: "delete", actor: "person-buyer" }]);
    const request = await sent();
    for (const [action, fields] of [["edit", wish], ["send", {}], ["delete", {}]])
      await refused(buyer, request.id, action, fields, state("sent"));
  });

  await t.test("a request is sent complete and to all of its factories, or not at all", async () => {
    const empty = await click(buyer, null, "create");
    await refused(buyer, empty.id, "send", {}, wrong({ factories: "required", category: "required",
      productType: "required", quantity: "required", packaging: "required", speed: "required" }));
    // A wished day is enough without a speed, but not one that has passed.
    await click(buyer, empty.id, "edit", { ...wish, speed: null, wishedOn: yesterday });
    await refused(buyer, empty.id, "send", {}, wrong({ wishedOn: "past" }));
    // Not listed, unknown, and the public id of a supplier.
    await click(buyer, empty.id, "edit", { ...wish, factories: ["maker-a", "maker-d", "maker-z", "trader-s"] });
    assert.deepEqual((await requestOf(empty.id)).factories.map(factory => [factory.id, factory.available, "name" in factory]),
      [["maker-a", true, true], ["maker-d", false, false], ["maker-z", false, false], ["trader-s", false, false]]);
    await refused(buyer, empty.id, "send", {},
      wrong({ "factories.1": "unavailable", "factories.2": "unavailable", "factories.3": "unavailable" }));
    await click(buyer, empty.id, "edit", { ...wish, factories: ["maker-b", "maker-c"] });
    await db.exec("UPDATE souqak.stores SET active=false WHERE id='fab-c'");
    await refused(buyer, empty.id, "send", {}, wrong({ "factories.1": "unavailable" }));
    await db.exec("UPDATE souqak.stores SET active=true WHERE id='fab-c'");
    assert.equal((await click(buyer, empty.id, "send")).offers.length, 2);
    // A business with both profiles cannot ask itself.
    await db.query("INSERT INTO directory.profiles (merchant_id,kind,profile,active) VALUES ('shop-s','factory',$1,true)",
      [{ id: "maker-s", name: label("Own"), city: label("Jeddah"), products: [], capabilities: [], leadDays: 1, minimumUnits: 1 }]);
    await db.exec("UPDATE directory.profiles SET listed=true, approved_revision=revision WHERE item->>'id'='maker-s'");
    const own = await click(buyer, null, "create", { ...wish, factories: ["maker-s"] });
    await refused(buyer, own.id, "send", {}, wrong({ "factories.0": "unavailable" }));
  });

  await t.test("a supplier without an approved public profile stays without a name", async () => {
    await db.exec("UPDATE directory.profiles SET listed=false WHERE item->>'id'='trader-s'");
    const request = await sent({ factories: ["maker-a"] });
    assert.equal((await copyOf(anna, request.offers[0].id)).trader, null);
    await db.exec("UPDATE directory.profiles SET listed=true, approved_revision=revision WHERE item->>'id'='trader-s'");
  });

  await t.test("a factory answers forward only, and rejects once", async () => {
    const request = await sent();
    const copy = copies(request);
    await click(anna, copy["maker-a"], "ready");
    await refused(anna, copy["maker-a"], "review", {}, state("ready"));
    await refused(anna, copy["maker-a"], "ready", {}, state("ready"));
    await refused(anna, copy["maker-a"], "plan", { quantity: 1, steps }, state("ready"));
    await refused(anna, copy["maker-a"], "quote", { ...quote, readyOn: yesterday }, wrong({ readyOn: "past" }));
    await click(anna, copy["maker-a"], "quote", { ...quote, readyOn: today });
    for (const action of ["review", "ready"]) await refused(anna, copy["maker-a"], action, {}, state("quoted"));
    await refused(buyer, request.id, "accept", { offer: copy["maker-b"] }, state("new"));

    const no = await click(anna, copy["maker-a"], "reject", { reason: "الخامة غير متوفرة" });
    assert.equal(no.quote, null, "the open quote ends with it");
    assert.deepEqual(no.timeline[0].detail, { reason: "الخامة غير متوفرة", quoteWithdrawn: true });
    for (const [action, fields] of [["reject", { reason: "again" }], ["quote", quote], ["review", {}]])
      await refused(anna, copy["maker-a"], action, fields, state("rejected"));
    await refused(buyer, request.id, "accept", { offer: copy["maker-a"] }, state("rejected"));

    // Withdrawn by the supplier: every open copy closes, the rejected one stays rejected.
    await click(bob, copy["maker-b"], "quote", quote);
    const gone = await click(buyer, request.id, "withdraw");
    assert.deepEqual([gone.status, ...gone.offers.map(offer => offer.status)], ["cancelled", "rejected", "closed", "closed"]);
    await refused(buyer, request.id, "withdraw", {}, state("cancelled"));
    await refused(buyer, request.id, "accept", { offer: copy["maker-b"] }, state("closed"));
    for (const [action, fields] of [["quote", quote], ["reject", { reason: "x" }], ["review", {}]])
      await refused(bob, copy["maker-b"], action, fields, state("closed"));
  });

  await t.test("production moves one step at a time and stays within the agreement", async () => {
    const [request, copy] = await agreed();
    await refused(buyer, request, "withdraw", {}, state("accepted"));
    await refused(buyer, request, "end", {}, { code: "nothing_received" });
    await refused(anna, copy, "plan", { quantity: 501, steps }, wrong({ quantity: "too_high" }));
    await refused(anna, copy, "plan", { quantity: 1, steps: [{ ...steps[0], startsOn: yesterday }, { ...steps[1], startsOn: today }] },
      wrong({ "steps.0.startsOn": "past", "steps.1.startsOn": "order" }));
    const plan = await click(anna, copy, "plan", { quantity: 400, steps: [...steps, { name: label("Packing"), startsOn: later, endsOn: await day(45) }] });
    assert.deepEqual([plan.quote.readyOn, plan.plannedOn, plan.unplanned], [later, await day(45), 100], "agreed and planned day");
    const batch = plan.batches[0].id;
    await refused(anna, copy, "plan", { quantity: 101, steps }, wrong({ quantity: "too_high" }));

    const order = step => ({ code: "order", details: { step } });
    for (const [action, step] of [["finish", 1], ["start", 2], ["start", 3], ["start", 9]])
      await refused(anna, copy, action, { batch, step }, order(1));
    await refused(anna, copy, "handover", { batch, quantity: 400 }, state("planned"));
    assert.equal((await click(anna, copy, "start", { batch, step: 1 })).status, "production");
    for (const [action, step] of [["start", 1], ["start", 2], ["finish", 2]]) await refused(anna, copy, action, { batch, step }, order(1));
    await click(anna, copy, "finish", { batch, step: 1 });
    for (const [action, step] of [["start", 1], ["finish", 1], ["finish", 2]]) await refused(anna, copy, action, { batch, step }, order(2));

    // A new plan for a started batch: the finished step stays, the rest is replaced, the quantity is fixed.
    await refused(anna, copy, "plan", { batch, quantity: 390, steps: [steps[0]] }, wrong({ quantity: "started" }));
    const again = await click(anna, copy, "plan", { batch, quantity: 400, steps: [{ name: label("Printing"), startsOn: today, endsOn: soon }] });
    assert.deepEqual(again.batches[0].steps.map(step => [step.number, step.name.en, step.startedAt !== null]),
      [[1, "Cutting", true], [2, "Printing", false]]);
    assert.equal(again.plannedOn, soon, "the revised day");
    await click(anna, copy, "start", { batch, step: 2 });
    await click(anna, copy, "finish", { batch, step: 2 });
    await refused(anna, copy, "start", { batch, step: 2 }, state("ready"));
    await refused(anna, copy, "plan", { batch, quantity: 400, steps: [steps[0]] }, state("ready"));
    await refused(anna, copy, "handover", { batch, quantity: 401 }, wrong({ quantity: "too_high" }));
    await refused(buyer, request, "receive", { batch, accepted: 1, damaged: 0 }, state("ready"));
    await refused(buyer, request, "end", {}, { code: "under_way" });

    // 390 of 400 handed over, 370 good, 10 damaged, 10 missing: 130 units are open again.
    assert.equal((await click(anna, copy, "handover", { batch, quantity: 390 })).unplanned, 110);
    await refused(anna, copy, "handover", { batch, quantity: 390 }, state("handed_over"));
    await refused(buyer, request, "end", {}, { code: "under_way" });
    await refused(buyer, request, "receive", { batch, accepted: 380, damaged: 11 }, wrong({ accepted: "too_high" }));
    assert.equal((await click(buyer, request, "receive", { batch, accepted: 370, damaged: 10 })).offers[0].unplanned, 130);
    await refused(buyer, request, "receive", { batch, accepted: 370, damaged: 10 }, state("received"));

    // The supplier stops here. The batch that was only planned is dropped.
    await click(anna, copy, "plan", { quantity: 130, steps });
    const ended = await click(buyer, request, "end");
    assert.deepEqual([ended.status, ended.offers[0].status, ended.offers[0].unplanned], ["completed", "completed", 130]);
    assert.deepEqual(ended.offers[0].batches.map(one => one.status), ["received", "dropped"]);
    assert.deepEqual(ended.timeline[0].detail, { agreed: 500, accepted: 370 });
    await refused(buyer, request, "end", {}, state("completed"));
    await refused(anna, copy, "plan", { quantity: 1, steps }, state("completed"));
  });

  await t.test("two requests cannot book the same line on the same day", async () => {
    const on = async (line, from, to) => [{ name: label("Printing"), line, startsOn: await day(from), endsOn: await day(to) }];
    const [, first] = await agreed();
    const [request, second] = await agreed();
    const busy = async after => ({ code: "busy", details: { field: "steps.0.line", line: "line 1", freeOn: await day(after) } });
    await click(anna, first, "plan", { quantity: 100, steps: await on("Line 1", 100, 105) });
    await click(anna, first, "plan", { quantity: 100, steps: await on("Line 1", 108, 110) });
    await refused(anna, second, "plan", { quantity: 100, steps: await on("line 1", 105, 106) }, await busy(106));
    // Three days do not fit between the two bookings, so the first free day is after both.
    await refused(anna, second, "plan", { quantity: 100, steps: await on("line 1", 103, 105) }, await busy(111));
    await click(anna, second, "plan", { quantity: 100, steps: await on("line 1", 106, 107) });
    await click(anna, second, "plan", { quantity: 100, steps: await on("Line 2", 100, 110) });
    // Another factory has its own lines, and a batch does not block itself when it is planned again.
    const other = await sent({ factories: ["maker-b"] });
    await click(bob, other.offers[0].id, "quote", quote);
    await click(buyer, other.id, "accept", { offer: other.offers[0].id });
    await click(bob, other.offers[0].id, "plan", { quantity: 100, steps: await on("Line 1", 100, 110) });
    const { id: batch } = (await copyOf(anna, second)).batches[1];
    await click(anna, second, "plan", { batch, quantity: 90, steps: await on("Line 2", 101, 111) });
    // A step that is late holds its line until today, and a finished one gives it back.
    await db.query("UPDATE manufacturing.steps SET starts_on=$1, ends_on=$1 WHERE batch_id=$2", [yesterday, batch]);
    const now = await on("Line 2", 0, 2);
    await refused(anna, first, "plan", { quantity: 10, steps: now },
      { code: "busy", details: { field: "steps.0.line", line: "Line 2", freeOn: await day(1) } });
    await click(anna, second, "start", { batch, step: 1 });
    await click(anna, second, "finish", { batch, step: 1 });
    await click(anna, first, "plan", { quantity: 10, steps: now });
    // The supplier sees the steps without the name of the line.
    const seen = JSON.stringify(await requestOf(request));
    assert.ok(seen.includes("Printing") && !seen.includes("Line 2") && !seen.includes("line 1"));
  });

  await t.test("files stay with the asked factory, for a member who may open them, while the request is open", async () => {
    await refused(buyer, null, "create", { ...wish, picture: files.rival, files: [await upload(), files.none] },
      wrong({ picture: "unavailable", "files.1": "unavailable" }));
    await refused(buyer, null, "create", { ...wish, files: [files.colleague] }, wrong({ "files.0": "unavailable" }));

    const [picture, one, two] = [await upload(), await upload(), await upload()];
    const draft = await click(buyer, null, "create", { ...wish, factories: ["maker-a", "maker-b"], picture, files: [one] });
    assert.deepEqual([draft.specification.picture, draft.specification.files], [picture, [one]]);
    // Naming the same files again changes nothing, and leaving one out removes nothing.
    const again = await click(buyer, draft.id, "edit", { ...wish, factories: ["maker-a", "maker-b"], picture, files: [two] });
    assert.deepEqual(again.specification.files, [one, two]);
    // Only piece 7 calls the gate. The test lends the app the right for as long as it asks.
    await db.exec("GRANT EXECUTE ON FUNCTION manufacturing.request_files(text,text,text) TO sq_member");
    const gate = async (name, parent, step, store = "shop-s") =>
      (await as(name, "SELECT manufacturing.request_files($1,$2,$3) AS ok", [store, parent, step])).rows[0].ok;
    for (const step of ["read", "add", "change"]) assert.equal(await gate("person-buyer", draft.id, step), true, step);
    assert.equal(await gate("person-buyer", null, "add"), true);
    assert.equal(await gate("person-anna", draft.id, "read"), false, "a draft is nobody's request");

    const request = await click(buyer, draft.id, "send");
    const copy = copies(request);
    const viewer = actor("person-viewer");
    const seen = async who => {
      const page = await copyOf(who, copy["maker-a"]);
      const { items } = (await listManufacturing("factory", who, new URLSearchParams({ q: page.number }))).value;
      return [page.specification.picture, page.specification.files, items[0].picture];
    };
    assert.deepEqual(await seen(anna), [picture, [one, two], picture]);
    assert.deepEqual(await seen(viewer), [null, null, null]);
    // Through piece 7 itself: what the download route asks.
    const open = async (name, id) => (await as(name, "SELECT souqak.open_file($1) AS answer", [id])).rows[0].answer.outcome;
    for (const file of [picture, one]) {
      assert.equal(await open("person-anna", file), "ok");
      assert.equal(await open("person-buyer", file), "ok");
      for (const name of ["person-viewer", "person-carl", "person-dora", "person-rival", "person-porter"])
        assert.equal(await open(name, file), "missing", name);
    }
    assert.equal(await gate("person-anna", draft.id, "read", "shop-x"), false, "the request is not that store's");
    for (const step of ["add", "change"]) {
      assert.equal(await gate("person-buyer", draft.id, step), false, `${step} after sending`);
      assert.equal(await gate("person-anna", draft.id, step), false, step);
    }
    assert.equal(await gate("person-buyer", "not-an-id", "read"), false);
    await db.exec("REVOKE EXECUTE ON FUNCTION manufacturing.request_files(text,text,text) FROM sq_member");

    await click(bob, copy["maker-b"], "quote", quote);
    await click(buyer, request.id, "accept", { offer: copy["maker-b"] });
    assert.deepEqual(await seen(anna), [null, null, null], "not chosen");
    assert.equal(await open("person-anna", one), "missing");
    assert.equal(await open("person-bob", one), "ok");

    const gone = await upload();
    const thrown = await click(buyer, null, "create", { files: [gone] });
    await click(buyer, thrown.id, "delete");
    assert.equal((await db.query("SELECT id FROM souqak.files WHERE id=$1", [gone])).rows.length, 0);
    assert.equal((await db.query("SELECT 1 FROM souqak.file_leftovers")).rows.length > 0, true);
  });

  await t.test("a person with two stores reads and changes only the one they are connected for", async () => {
    const request = await sent({ factories: ["maker-a"] });
    await db.query("INSERT INTO souqak.memberships VALUES ('person-buyer','shop-x',true,$1)", [all.supplier]);
    for (const [call, value] of [["read_request($1,$2::uuid)", request.id], ["list_requests($1,$2::jsonb)", "{}"]]) {
      const ask = merchant => as("person-buyer", `SELECT manufacturing.${call} AS answer`, ["shop-s", value], merchant);
      assert.equal((await ask("shop-s")).rows[0].answer.outcome, "ok");
      assert.deepEqual((await ask("shop-x")).rows[0].answer, { outcome: "denied" }, call);
    }
    const changed = await as("person-buyer", "SELECT manufacturing.change_request($1,$2,$3,'withdraw',2,'{}') AS answer",
      ["shop-s", randomUUID(), request.id], "shop-x");
    assert.deepEqual(changed.rows[0].answer, { outcome: "denied" });
    await db.exec("DELETE FROM souqak.memberships WHERE user_id='person-buyer' AND merchant_id='shop-x'");
  });

  await t.test("each step tells the other side once", async () => {
    await db.exec("DELETE FROM souqak.simulated_outbox; DELETE FROM souqak.notifications");
    const request = await sent({ factories: ["maker-a", "maker-b", "maker-c"] });
    const copy = copies(request);
    const told = async () => (await db.query(`SELECT person_id AS person, kind, subject_id AS subject, vals->>'number' AS number
      FROM souqak.notifications ORDER BY person_id COLLATE "C", kind`)).rows.map(row => {
      assert.equal(row.number, request.number);
      return `${row.person.slice(7)} ${row.kind}`;
    });
    const fresh = async () => { const rows = await told(); await db.exec("DELETE FROM souqak.simulated_outbox; DELETE FROM souqak.notifications"); return rows; };
    // person-viewer may read the factory's requests, so it is told as well.
    assert.deepEqual(await fresh(), ["anna factory.request.new", "bob factory.request.new", "carl factory.request.new",
      "viewer factory.request.new"]);
    const buyerAndWatcher = kind => [`buyer ${kind}`, `watcher ${kind}`];
    const body = await input(copy["maker-a"], "quote", quote);
    await send(anna, copy["maker-a"], body);
    await send(anna, copy["maker-a"], body);
    assert.deepEqual(await fresh(), buyerAndWatcher("supplier.production.quoted"), "a double click tells once");
    await click(bob, copy["maker-b"], "quote", quote);
    await click(carl, copy["maker-c"], "reject", { reason: "no" });
    assert.deepEqual((await fresh()).filter(line => line.includes("declined")), buyerAndWatcher("supplier.production.declined"));
    await click(buyer, request.id, "accept", { offer: copy["maker-a"] });
    assert.deepEqual(await fresh(), ["anna factory.quote.accepted", "bob factory.quote.declined",
      "viewer factory.quote.accepted"]);
    await click(anna, copy["maker-a"], "plan", { quantity: 500, steps });
    const batch = (await lastBatch(copy["maker-a"])).id;
    await click(anna, copy["maker-a"], "start", { batch, step: 1 });
    assert.deepEqual(await told(), buyerAndWatcher("supplier.production.started"));
    await click(anna, copy["maker-a"], "finish", { batch, step: 1 });
    await click(anna, copy["maker-a"], "start", { batch, step: 2 });
    assert.deepEqual(await fresh(), buyerAndWatcher("supplier.production.started"), "started is said once");
    await click(anna, copy["maker-a"], "finish", { batch, step: 2 });
    await click(anna, copy["maker-a"], "handover", { batch, quantity: 500 });
    assert.deepEqual(await fresh(), buyerAndWatcher("supplier.production.handed-over"));
    await click(buyer, request.id, "receive", { batch, accepted: 500, damaged: 0 });
    assert.deepEqual(await fresh(), ["anna factory.batch.received", "anna factory.production.finished",
      "viewer factory.batch.received", "viewer factory.production.finished"]);

    const withdrawn = await sent({ factories: ["maker-b"] });
    await db.exec("DELETE FROM souqak.simulated_outbox; DELETE FROM souqak.notifications");
    await click(buyer, withdrawn.id, "withdraw");
    assert.deepEqual((await db.query("SELECT person_id, kind FROM souqak.notifications")).rows,
      [{ person_id: "person-bob", kind: "factory.request.cancelled" }]);
  });

  await t.test("lists filter, count and turn pages", async () => {
    const list = async (who, query = {}) => (await listManufacturing(who.side, who, new URLSearchParams(query))).value;
    const start = await list(anna);
    const request = await sent({ factories: ["maker-a"], sku: "only-one", productType: label("Cap", "قبعة") });
    const copy = request.offers[0].id;
    const { items: [row], ...rest } = await list(anna, { status: "new", sku: "only-one", month: today.slice(0, 7), q: ` #${request.number} ` });
    assert.deepEqual([rest.total, rest.page, rest.counts.new, rest.skus.includes("only-one")], [1, 1, start.counts.new + 1, true]);
    assert.deepEqual({ ...row, sentAt: "", trader: row.trader.name.en }, { id: copy, number: request.number, status: "new", group: "new",
      revision: "1", trader: "Trader S", productType: label("Cap", "قبعة"), sku: "only-one", sizes: "S/M/L/XL",
      color: label("Navy", "كحلي"), picture: null, quantity: 500, minimumUnits: 200, totalMinor: null, currency: "SAR", sentAt: "" });
    for (const query of [{ status: "progress" }, { sku: "only" }, { month: "2020-01" === today.slice(0, 7) ? "2100-01" : "2100-01" }, { q: "nobody" }, { page: "2" }])
      assert.equal((await list(anna, { q: request.number, ...query })).items.length, 0, JSON.stringify(query));
    assert.equal((await list(anna, { q: "تاجر س", sku: "only-one" })).total, 1);
    await click(anna, copy, "review");
    assert.deepEqual([(await list(anna, { status: "progress", sku: "only-one" })).total, (await list(anna, { status: "review", sku: "only-one" })).total], [1, 1]);

    const [mine] = (await list(buyer, { status: "sent", q: "قبعة" })).items;
    assert.deepEqual([mine.id, mine.asked, mine.quotes, mine.factory], [request.id, 1, 0, null]);
    await click(anna, copy, "quote", quote);
    assert.equal((await list(buyer, { q: request.number })).items[0].quotes, 1);
    await click(buyer, request.id, "accept", { offer: copy });
    assert.equal((await list(buyer, { q: request.number, status: "accepted" })).items[0].factory.id, "maker-a");

    // Accepted ten days ago and received now: ten days of production, and nothing else is completed at fab-b.
    const done = await sent({ factories: ["maker-b"] });
    const theirs = done.offers[0].id;
    await click(bob, theirs, "quote", { ...quote, quantity: 1 });
    await click(buyer, done.id, "accept", { offer: theirs });
    assert.equal((await list(bob)).averageDays, null);
    await click(bob, theirs, "plan", { quantity: 1, steps: [steps[0]] });
    const batch = (await copyOf(bob, theirs)).batches[0].id;
    for (const [action, fields] of [["start", { step: 1 }], ["finish", { step: 1 }], ["handover", { quantity: 1 }]])
      await click(bob, theirs, action, { batch, ...fields });
    await click(buyer, done.id, "receive", { batch, accepted: 1, damaged: 0 });
    await db.query("UPDATE manufacturing.offers SET accepted_at=finished_at - interval '10 days' WHERE id=$1", [theirs]);
    assert.equal((await list(bob)).averageDays, 10);

    const before = (await list(buyer, { status: "draft" })).total;
    for (let count = 0; count < 21; count++) await click(buyer, null, "create", { sku: "many" });
    const pages = [await list(buyer, { q: "many" }), await list(buyer, { q: "many", page: "2" })];
    assert.deepEqual(pages.map(page => [page.total, page.items.length]), [[21, 20], [21, 1]]);
    assert.equal(new Set(pages.flatMap(page => page.items.map(item => item.id))).size, 21);
    assert.equal(pages[0].counts.draft, before + 21);
  });

  await t.test("the starting values are settings, and each one works both ways", async () => {
    const set = sql => db.exec(`UPDATE manufacturing.settings SET ${sql}`);
    assert.deepEqual(await one("SELECT * FROM manufacturing.settings"),
      { only_row: true, short_units_stay_owed: true, withdraw_after_accept: false, quote_valid_days: null });
    await assert.rejects(db.exec("INSERT INTO manufacturing.settings (only_row) VALUES (false)"), /check/);

    const request = await sent({ factories: ["maker-c"] });
    const copy = request.offers[0].id;
    await click(carl, copy, "quote", quote);
    await db.query("UPDATE manufacturing.offers SET quoted_at=quoted_at - interval '8 days' WHERE id=$1", [copy]);
    await set("quote_valid_days=7");
    await refused(buyer, request.id, "accept", { offer: copy }, { code: "expired" });
    await click(carl, copy, "quote", quote);
    assert.ok((await copyOf(carl, copy)).quote.validUntil > new Date().toISOString());
    await click(buyer, request.id, "accept", { offer: copy });
    await set("quote_valid_days=NULL");

    await click(carl, copy, "plan", { quantity: 500, steps });
    await refused(buyer, request.id, "withdraw", {}, state("accepted"));
    await set("withdraw_after_accept=true");
    const gone = await click(buyer, request.id, "withdraw");
    assert.deepEqual([gone.status, gone.offers[0].status, gone.offers[0].batches[0].status], ["cancelled", "closed", "dropped"]);
    const [started, begun] = await agreed();
    await click(anna, begun, "plan", { quantity: 500, steps });
    await click(anna, begun, "start", { batch: (await lastBatch(begun)).id, step: 1 });
    await refused(buyer, started, "withdraw", {}, state("accepted"));
    await set("withdraw_after_accept=false");

    await set("short_units_stay_owed=false");
    const [settled, whole] = await agreed();
    const batch = await made(whole, 500, 450);
    const done = await click(buyer, settled, "receive", { batch, accepted: 400, damaged: 50 });
    assert.deepEqual([done.status, done.offers[0].batches[0].missing], ["completed", 0], "one receipt settles the batch");
    assert.deepEqual([done.offers[0].remainingUnits, done.offers[0].shortUnitsStayOwed], [0, false]);
    await set("short_units_stay_owed=true");
  });

  await t.test("past the server check, the tables still refuse a wrong row, and nobody received a new permission", async () => {
    const before = await everything();
    const raw = (fn, target, action, revision, fields) => as(fn === "change_offer" ? "person-anna" : "person-buyer",
      `SELECT manufacturing.${fn}($1,$2,$3,$4,$5,$6::jsonb) AS result`,
      [fn === "change_offer" ? "fab-a" : "shop-s", randomUUID(), target, action, revision, JSON.stringify(fields)]);
    for (const [color, errors] of [
      [{ ar: "x" }, { "color.en": "required" }],
      [{ ar: "x", en: " " }, { "color.en": "required" }],
      ["navy", { color: "invalid" }],
    ]) {
      const { rows } = await raw("change_request", null, "create", null, { color });
      assert.deepEqual(rows, [{ result: { outcome: "invalid", errors } }]);
      await assert.rejects(db.query("INSERT INTO manufacturing.requests (merchant_id, color) VALUES ($1,$2::jsonb)",
        ["shop-s", JSON.stringify(color)]), { code: "23514", constraint: "requests_color_check" });
    }
    for (const fields of [{ quantity: 0 },
      { color: { ar: "x", en: "y", extra: "z" } }, { speed: "now" }, { factories: Array(11).fill("maker-a") }])
      await assert.rejects(raw("change_request", null, "create", null, fields), /check constraint/, JSON.stringify(fields));
    assert.deepEqual(await everything(), before);
    const request = await sent({ factories: ["maker-a"] });
    const middle = await everything();
    for (const fields of [{ ...quote, totalMinor: 0 }, { ...quote, currency: "USD" }, { ...quote, quantity: -1 }])
      await assert.rejects(raw("change_offer", request.offers[0].id, "quote", 1, fields), /check constraint/);
    assert.deepEqual(await everything(), middle);
    assert.ok(before.requests.length + 1 === middle.requests.length);
    // Even the owner of the tables cannot choose two factories for one request.
    const two = await sent({ factories: ["maker-a", "maker-b"] });
    await db.query("UPDATE manufacturing.offers SET quantity=1,total_minor=1,ready_on=$1,quoted_at=now(),accepted_at=now(),status='accepted' WHERE id=$2",
      [today, two.offers[0].id]);
    await assert.rejects(db.query("UPDATE manufacturing.offers SET quantity=1,total_minor=1,ready_on=$1,quoted_at=now(),accepted_at=now(),status='accepted' WHERE id=$2",
      [today, two.offers[1].id]), /one_chosen_factory/);
    const sql = await readFile(new URL(migrationFiles.find(name => name.endsWith("-manufacturing.sql")), migrations), "utf8");
    assert.doesNotMatch(sql, /(INSERT INTO|UPDATE) souqak\.memberships/i);
  });
});
