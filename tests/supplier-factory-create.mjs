// SUP-016: the write itself, through the app's own routes and signed in. A new draft that names a factory, and an edit that adds one,
// need the right to the factories at that moment. Side by side with a withdrawal: tests/supplier-factory-create-native.mjs. Run with: node --test tests/supplier-factory-create.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { addManufacturing, factoryWork, noWork, otherShop, rights, shop } from "./fixtures/manufacturing-stores.mjs";
import { openTestPeople } from "./fixtures/test-people.mjs";

const origin = "http://127.0.0.1:3000", base = { host: "127.0.0.1:3000", origin, "content-type": "application/json" };

test("a draft for a factory is created only with a confirmed right to the factories", async t => {
  const { as, addPerson, close } = await openTestPeople({ origin });
  t.after(close);
  const admin = (sql, values) => as(null, sql, values), { join, addFile } = await addManufacturing(admin);
  const signIn = (await import("../app/api/account/sign-in/route.ts")).POST;
  const list = await import("../app/api/supplier/manufacturing/[store]/route.ts"), one = await import("../app/api/supplier/manufacturing/[store]/[request]/route.ts");
  const enter = async name => {
    const person = await addPerson(name);
    const answer = await signIn(new Request(origin, { method: "POST", headers: base, body: JSON.stringify({ email: person.email, password: person.password }) }));
    return { ...person, cookie: answer.headers.get("set-cookie").split(";")[0] };
  };
  const maker = await enter("maker"), blind = await enter("blind"), writer = await enter("writer");
  await join(maker.accountId);
  await join(blind.accountId, shop, rights, false);
  await join(writer.accountId, shop, ["supplier.manufacturing.write"]);
  const headers = person => ({ ...base, ...(person && { cookie: person.cookie, "x-souqak-account": person.accountId }) });
  const answered = async response => { const { result, error } = await response.json(); return { status: response.status, error, result }; };
  const post = async (person, input, store = shop) => answered(await list.POST(new Request(`${origin}/x`,
    { method: "POST", headers: headers(person), body: JSON.stringify({ key: randomUUID(), ...input }) }), { params: Promise.resolve({ store }) }));
  const written = async () => (await admin("SELECT (SELECT count(*)::int FROM manufacturing.requests) AS drafts, (SELECT count(*)::int FROM manufacturing.keys) AS keys, (SELECT count(*)::int FROM manufacturing.events) AS events"))[0];
  /** Every row that a save touches, whole: the drafts with their version, the clicks, the timeline and the files. */
  const everything = async () => (await admin(`SELECT ${[["requests", "manufacturing.requests"], ["keys", "manufacturing.keys"], ["events", "manufacturing.events"], ["files", "souqak.files"]]
    .map(([name, table]) => `(SELECT jsonb_agg(to_jsonb(x) ORDER BY to_jsonb(x)::text) FROM ${table} x) AS ${name}`).join()}`))[0];
  /** The answer, and that nothing at all was written. */
  const refused = async (work, status, error) => {
    const before = await everything(), answer = await work();
    assert.deepEqual([answer.status, answer.error, answer.result], [status, error, undefined]);
    assert.deepEqual(await everything(), before);
  };
  const bound = { factories: ["sand-loom"], sku: "ONE" };
  /** Nobody can say meanwhile who may see the factories: the question ends in an error of the database. */
  const broken = async work => {
    await admin("ALTER TABLE directory.entitlements RENAME TO entitlements_away");
    try { return await work(); } finally { await admin("ALTER TABLE directory.entitlements_away RENAME TO entitlements"); }
  };
  const change = async (person, draft, input) => answered(await one.POST(new Request(`${origin}/x`, { method: "POST", headers: headers(person),
    body: JSON.stringify({ action: "edit", key: randomUUID(), revision: draft.revision, ...input }) }), { params: Promise.resolve({ store: shop, request: draft.id }) }));
  const withdraw = person => admin("DELETE FROM directory.entitlements WHERE user_id=$1", [person.accountId]);
  const giveBack = person => admin("INSERT INTO directory.entitlements VALUES ($1,$2,'supplier.factories.read')", [person.accountId, shop]);

  await t.test("page access reports confirmed, denied and unavailable directory rights", async () => {
    const door = await import("../app/api/supplier/manufacturing/[store]/access/route.ts");
    const access = async (person, query = "?factory=sand-loom") => (await door.GET(new Request(`${origin}/x${query}`, {
      headers: headers(person),
    }), { params: Promise.resolve({ store: shop }) })).status;
    assert.equal(await access(maker), 200);
    assert.equal(await access(blind), 403);
    await admin("ALTER FUNCTION directory.snapshot(text,text,text) RENAME TO snapshot_away");
    try {
      assert.equal(await access(maker), 503);
      assert.equal(await access(maker, ""), 200);
    } finally {
      await admin("ALTER FUNCTION directory.snapshot_away(text,text,text) RENAME TO snapshot");
    }
    assert.equal(await access(maker), 200);
    await withdraw(maker);
    try {
      assert.equal(await access(maker), 403);
      await refused(() => post(maker, bound), 403, "denied");
    } finally {
      await giveBack(maker);
    }
  });

  await t.test("with the right: one draft, and the same click again is the same draft", async () => {
    const key = randomUUID(), before = await written();
    const first = await post(maker, { ...bound, key }), again = await post(maker, { ...bound, key });
    assert.deepEqual([first.status, again.status, again.result.id], [201, 201, first.result.id]);
    assert.deepEqual(first.result.factories.map(({ id, available }) => [id, available]), [["sand-loom", true]]);
    assert.equal((await written()).drafts, before.drafts + 1);
  });

  await t.test("a failed read of the directory is no yes: nothing is written, and the same click works later", async () => {
    const key = randomUUID();
    await broken(async () => {
      await refused(() => post(maker, { ...bound, key }), 503, "unavailable");
      assert.equal((await post(maker, { sku: "FREE" })).status, 201, "a draft without a factory needs no directory");
      assert.equal((await post(maker, { sku: "EMPTY", factories: [] })).status, 201);
    });
    const before = await written();
    assert.equal((await post(maker, { ...bound, key })).status, 201);
    assert.equal((await written()).drafts, before.drafts + 1);
  });

  await t.test("without the right to the factories only a draft without one can be created", async () => {
    await refused(() => post(blind, bound), 403, "denied");
    await refused(() => post(blind, { factories: ["quiet-kiln"] }), 403, "denied");
    assert.equal((await post(blind, { sku: "FREE" })).status, 201);
  });

  await t.test("a right withdrawn since the last write counts at once", async () => {
    await withdraw(maker);
    await refused(() => post(maker, bound), 403, "denied");
    await giveBack(maker);
    // The directory opens only together with the store's home page.
    await admin("DELETE FROM dashboard.entitlements WHERE user_id=$1", [maker.accountId]);
    await refused(() => post(maker, bound), 403, "denied");
    await admin("INSERT INTO dashboard.entitlements VALUES ($1,$2,'supplier','home')", [maker.accountId, shop]);
  });

  await t.test("a click that was already saved gets its draft again, also after the right is gone", async () => {
    const key = randomUUID(), first = await post(maker, { ...bound, key }), before = await written();
    await withdraw(maker);
    const again = await post(maker, { ...bound, key });
    assert.deepEqual([again.status, again.result.id], [201, first.result.id]);
    assert.deepEqual(await written(), before);
    await refused(() => post(maker, { ...bound, key, sku: "OTHER" }), 409, "reused");
    await giveBack(maker);
  });

  await t.test("a closed or unlisted factory may be named with the right, and is shown as not available", async () => {
    const { status, result } = await post(maker, { factories: ["quiet-kiln"] });
    assert.deepEqual([status, result.factories], [201, [{ id: "quiet-kiln", available: false }]]);
  });

  await t.test("the refusals from before stay: signed out, another store, no right to write", async () => {
    await refused(() => post(null, bound), 401, "signed_out");
    await refused(() => post(maker, bound, otherShop), 403, "denied");
    await admin("UPDATE souqak.memberships SET permissions=$2 WHERE user_id=$1", [maker.accountId, ["supplier.manufacturing.read"]]);
    await refused(() => post(maker, bound), 403, "denied");
    await admin("UPDATE souqak.memberships SET permissions=$2 WHERE user_id=$1", [maker.accountId, rights]);
    const own = await post(writer, bound);
    assert.deepEqual([own.status, own.result.specification], [201, undefined], "who may only write still learns no more than the number");
  });

  await t.test("an edit asks for the right only when it adds a factory", async () => {
    let { result: draft } = await post(maker, { ...bound, factories: ["sand-loom", "palm-stitch"] });
    const edited = async (person, input) => { const answer = await change(person, draft, input); assert.equal(answer.status, 200, JSON.stringify(answer)); return draft = answer.result; };
    const names = () => draft.factories.map(({ id }) => id);
    const without = async (person, status, error) => {
      // Unrelated fields, another order, and one factory less.
      assert.equal((await edited(person, { factories: ["sand-loom", "palm-stitch"], sku: "TWO" })).specification.sku, "TWO");
      await edited(person, { factories: ["palm-stitch", "sand-loom"], sku: "TWO" });
      await edited(person, { factories: ["sand-loom"], sku: "TWO" });
      assert.deepEqual(names(), ["sand-loom"]);
      for (const factories of [["sand-loom", "palm-stitch"], ["palm-stitch"], ["quiet-kiln"]]) await refused(() => change(person, draft, { factories, sku: "LOST" }), status, error);
      await edited(maker, { factories: ["sand-loom"], sku: "TWO" });
    };
    await without(blind, 403, "denied");
    await edited(maker, { factories: ["sand-loom", "palm-stitch"] });
    assert.deepEqual(names(), ["sand-loom", "palm-stitch"], "with the right one is added");
    const key = randomUUID();
    await broken(async () => {
      await without(maker, 503, "unavailable");
      await refused(() => change(maker, draft, { key, factories: ["sand-loom", "palm-stitch"] }), 503, "unavailable");
    });
    await edited(maker, { key, factories: ["sand-loom", "palm-stitch"] });
    await edited(blind, { factories: [], sku: "NONE" });
    assert.deepEqual(names(), []);
    // An edit that cannot be written anyway is answered as before, whoever asks and whether or not the directory can be read.
    await admin(`UPDATE manufacturing.requests SET status='cancelled', sent_at=now(), factories='{palm-stitch}', quantity=5, speed='normal', packaging='none',
      category='{"ar":"ا","en":"A"}', product_type='{"ar":"ا","en":"A"}' WHERE id=$1`, [(await edited(maker, { factories: [] })).id]);
    const [{ revision }] = await admin("SELECT revision::text FROM manufacturing.requests WHERE id=$1", [draft.id]);
    const { result: open } = await post(maker, { sku: "OPEN" }), foreign = randomUUID();
    await admin("INSERT INTO manufacturing.requests (id, merchant_id) VALUES ($1,$2)", [foreign, otherShop]);
    const late = async person => {
      for (const wrong of [1, 7].map(more => String(Number(open.revision) + more))) await refused(() => change(person, { id: open.id, revision: wrong }, { factories: ["sand-loom"] }), 409, "stale");
      await refused(() => change(person, { id: draft.id, revision }, { factories: ["sand-loom"] }), 409, "status");
      for (const id of [randomUUID(), foreign]) await refused(() => change(person, { id, revision: "1" }, { factories: ["sand-loom"] }), 404, "missing");
    };
    for (const person of [maker, blind]) { await late(person); await broken(() => late(person)); }
  });

  await t.test("several factories are bound all together or not at all, with everything else of the same save", async () => {
    const [first, second] = [await addFile(blind.accountId), await addFile(blind.accountId)], whole = { sku: "WHOLE", quantity: 5, notes: "Keep" };
    let { result: draft } = await post(maker, { ...whole, factories: ["sand-loom"] });
    // One known and two new ones, with other fields and a file in the same save.
    const all = { ...whole, factories: ["sand-loom", "palm-stitch", "quiet-kiln"], sku: "MORE", files: [first] };
    await refused(() => change(blind, draft, all), 403, "denied");
    await broken(() => refused(() => change(blind, draft, all), 503, "unavailable"));
    await refused(() => post(blind, { ...all, files: [second] }), 403, "denied");
    // The same save without a new factory goes through, with its file.
    const kept = await change(blind, draft, { ...all, factories: ["sand-loom"] });
    assert.deepEqual([kept.status, kept.result.specification.sku, kept.result.specification.files, kept.result.factories.map(({ id }) => id)], [200, "MORE", [first], ["sand-loom"]]);
    const more = await change(maker, kept.result, { ...all, factories: ["palm-stitch", "quiet-kiln", "sand-loom"] });
    assert.deepEqual([more.status, more.result.factories.map(({ id, available }) => [id, available])], [200, [["palm-stitch", true], ["quiet-kiln", false], ["sand-loom", true]]]);
    // A bound factory that is not available stands in the way of nothing, and can be taken out.
    const other = await change(blind, more.result, { ...whole, factories: ["palm-stitch", "quiet-kiln", "sand-loom"] });
    assert.equal(other.status, 200);
    for (const factories of [["quiet-kiln"], null]) { const less = await change(blind, (draft = (await post(maker, { factories: ["sand-loom", "quiet-kiln"] })).result), { factories }); assert.deepEqual([less.status, less.result.factories.map(({ id }) => id)], [200, factories ?? []]); }
  });

  assert.deepEqual((await admin(factoryWork))[0], noWork);
});
