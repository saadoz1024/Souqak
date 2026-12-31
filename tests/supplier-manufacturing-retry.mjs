// Saving a manufacturing draft through the app's own routes, signed in: lost answers, what people type, and who may keep the page open.
// Run with: node --test tests/supplier-manufacturing-retry.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { test } from "node:test";
import { askAccess, behind, checkDraft, draftInput, formOf, saveDraft, unsettled } from "../lib/supplier-manufacturing-draft.ts";
import { addManufacturing, factoryWork, noWork, otherShop, rights, shop } from "./fixtures/manufacturing-stores.mjs";
import { openTestPeople } from "./fixtures/test-people.mjs";

const origin = "http://127.0.0.1:3000", base = { host: "127.0.0.1:3000", origin };
const day = { today: "2026-12-29", savedWish: null };

test("saving through the routes", async t => {
  const migrations = new URL("../db/migrations/", import.meta.url);
  const labelMigration = "2026-12-31-supplier-manufacturing-draft-labels.sql";
  const earlier = (await readdir(migrations)).filter(file => file.endsWith(".sql") && file < labelMigration).sort().at(-1);
  const { as, addPerson, close, database, migrate } = await openTestPeople({ origin, through: earlier });
  t.after(close);
  const admin = (sql, values) => as(null, sql, values), { join } = await addManufacturing(admin);
  const signIn = (await import("../app/api/account/sign-in/route.ts")).POST;
  const list = await import("../app/api/supplier/manufacturing/[store]/route.ts"), one = await import("../app/api/supplier/manufacturing/[store]/[request]/route.ts");
  const door = await import("../app/api/supplier/manufacturing/[store]/access/route.ts");
  const enter = async name => {
    const person = await addPerson(name);
    const answer = await signIn(new Request(origin, { method: "POST", headers: { ...base, "content-type": "application/json" }, body: JSON.stringify({ email: person.email, password: person.password }) }));
    return { ...person, cookie: answer.headers.get("set-cookie").split(";")[0] };
  };
  const [maker, colleague] = [await enter("maker"), await enter("colleague")];
  await join(maker.accountId); await join(colleague.accountId);
  const category = { ar: "\u200f", en: "\u200e" }, productType = { ar: "هودي", en: "\u200e" };
  const legacyKey = randomUUID();
  const writeDraftDirectly = async (key, input) => (await database.query(
    { personId: maker.accountId, businessId: shop },
    "SELECT manufacturing.change_request($1,$2,NULL,'create',NULL,$3) AS answer",
    [shop, key, JSON.stringify(input)])).rows[0].answer;
  const stored = { factories: [], category, productType, quantity: 5 };
  // An older app committed this draft before the database checked label visibility.
  assert.equal((await writeDraftDirectly(legacyKey, stored)).outcome, "ok");
  await migrate(await readFile(new URL(labelMigration, migrations), "utf8"));
  /** The network between the page and the routes, for the person whose cookie the browser has. */
  const network = cookie => async (address, init = {}) => {
    const { pathname } = new URL(address, origin), [store, last] = pathname.split("/").slice(4);
    const request = new Request(origin + address, { method: init.method ?? "GET", body: init.body, headers: { ...base, ...init.headers, ...(cookie && { cookie }) } });
    if (last === "access") return door.GET(request, { params: Promise.resolve({ store }) });
    return last ? one.POST(request, { params: Promise.resolve({ store, request: last }) }) : list.POST(request, { params: Promise.resolve({ store }) });
  };
  const send = network(maker.cookie);
  const lost = async (...sent) => { await send(...sent); throw new TypeError("the answer was lost"); };
  const never = async () => { throw new TypeError("offline"); };
  const busy = async () => Response.json({ error: "unavailable" }, { status: 503 });
  const drafts = async () => (await admin("SELECT count(*)::int AS n FROM manufacturing.requests"))[0].n;

  /** What the page keeps between two presses of "Save", as save() does it. */
  function page(saved = null, typed = {}) {
    const at = { saved, form: { ...formOf(saved), ...typed }, open: null, said: null };
    at.press = async through => {
      const attempt = at.open ?? { id: at.saved?.id ?? null, input: draftInput(at.form, at.saved), key: randomUUID(), ...(at.saved && { revision: at.saved.revision }) };
      const answer = await saveDraft(maker.accountId, shop, attempt, through);
      if (answer.ok) { Object.assign(at, { saved: answer.request, form: formOf(answer.request), open: null, said: "saved" }); return at.said; }
      const still = unsettled(answer.refusal, !!at.open);
      at.open = still ? attempt : null;
      if (answer.now && !at.saved) at.saved = behind(answer.now);
      return at.said = still ?? answer.refusal;
    };
    return at;
  }
  /** Somebody else saves the draft as it is now, with another quantity. */
  const meddle = async (id, quantity) => {
    const now = (await (await one.GET(new Request(`${origin}/x`, { headers: { ...base, cookie: colleague.cookie, "x-souqak-account": colleague.accountId } }), { params: Promise.resolve({ store: shop, request: id }) })).json()).result;
    const answer = await saveDraft(colleague.accountId, shop, { id, input: { ...draftInput(formOf(now), now), quantity }, key: randomUUID(), revision: now.revision }, network(colleague.cookie));
    assert.ok(answer.ok);
  };
  const quantity = async id => (await admin("SELECT quantity FROM manufacturing.requests WHERE id=$1", [id]))[0]?.quantity;

  await t.test("a lost answer, then 503, then a success is one draft", async () => {
    for (const first of [lost, never]) {
      const before = await drafts(), at = page(null, { sku: "ONE", quantity: "5" });
      assert.deepEqual([await at.press(first), await at.press(busy), await at.press(busy), await at.press(send)], ["unconfirmed", "unconfirmed", "unconfirmed", "saved"]);
      assert.equal(await drafts(), before + 1);
    }
    // Without a lost answer before it, 503 means that nothing was saved.
    const before = await drafts(), at = page(null, { sku: "TWO" });
    assert.deepEqual([await at.press(busy), at.open], ["failed", null]);
    assert.equal(await drafts(), before);
  });

  await t.test("the same for an edit: it is done once", async () => {
    const at = page(null, { quantity: "5" });
    await at.press(send);
    const was = at.saved.revision, before = await drafts();
    at.form.quantity = "6";
    assert.deepEqual([await at.press(lost), await at.press(busy), await at.press(send)], ["unconfirmed", "unconfirmed", "saved"]);
    assert.deepEqual([Number(at.saved.revision), await quantity(at.saved.id), await drafts()], [Number(was) + 1, 6, before]);
  });

  await t.test("legacy bilingual labels survive a create replay and a quantity edit replay", async () => {
    const at = page(), before = await drafts();
    const input = { ...draftInput(at.form, null), category, productType, quantity: 5 };
    const key = randomUUID();
    assert.deepEqual(await writeDraftDirectly(key, stored), { outcome: "invalid", errors: {
      "category.ar": "required", "category.en": "required", "productType.en": "required",
    } });
    at.open = { id: null, key, input };
    assert.equal(await at.press(send), "invalid");
    assert.equal(await drafts(), before);

    at.open = { id: null, key: legacyKey, input };
    assert.equal(await at.press(lost), "unconfirmed");
    assert.equal(await at.press(send), "saved");
    assert.deepEqual([at.form.category, at.form.productType], [category, productType]);

    const { id, revision } = at.saved;
    at.form.quantity = "6";
    assert.deepEqual(checkDraft(at.form, day, at.saved), {});
    assert.equal(await at.press(lost), "unconfirmed");
    assert.equal(await at.press(send), "saved");
    assert.deepEqual([at.saved.id, Number(at.saved.revision), at.saved.specification.quantity, await drafts()],
      [id, Number(revision) + 1, 6, before]);
    assert.deepEqual([at.saved.specification.category, at.saved.specification.productType], [category, productType]);
    assert.deepEqual(checkDraft({ ...at.form, productType: { ...productType, ar: "قميص" } }, day, at.saved),
      { "productType.en": "required" });
  });

  await t.test("a committed factory draft can be replayed after the listing and directory access change", async () => {
    const before = await drafts(), at = page(null, { factories: ["sand-loom"], sku: "REPLAY-1", quantity: "5" });
    assert.equal(await askAccess(maker.accountId, shop, "sand-loom", send), null);
    assert.equal(await at.press(lost), "unconfirmed");
    const [{ id }] = await admin("SELECT id FROM manufacturing.requests WHERE sku='REPLAY-1'");
    await admin("UPDATE directory.profiles SET listed=false WHERE merchant_id='fab-sand-loom'");
    await admin("DELETE FROM directory.entitlements WHERE user_id=$1", [maker.accountId]);
    try {
      assert.equal(await askAccess(maker.accountId, shop, "sand-loom", send), "denied");
      assert.equal(await askAccess(maker.accountId, shop, null, send), null);
      assert.equal(await at.press(send), "saved");
      assert.deepEqual([at.saved.id, at.saved.factories, await drafts()], [id, [{ id: "sand-loom", available: false }], before + 1]);
      const fresh = page(null, { factories: ["sand-loom"], sku: "REPLAY-2" });
      assert.equal(await fresh.press(send), "denied");
      assert.equal(await drafts(), before + 1);
    } finally {
      await admin("INSERT INTO directory.entitlements VALUES ($1,$2,'supplier.factories.read')", [maker.accountId, shop]);
      await admin("UPDATE directory.profiles SET listed=true, approved_revision=revision WHERE merchant_id='fab-sand-loom'");
    }
  });

  await t.test("every other answer to a retry settles it, and never makes a second draft or replaces a change", async () => {
    // Saved, then changed by somebody else before the retry.
    let at = page(null, { quantity: "5" }), before = await drafts();
    await at.press(lost);
    const [{ id }] = await admin("SELECT id FROM manufacturing.requests ORDER BY number DESC LIMIT 1");
    await meddle(id, 77);
    assert.deepEqual([await at.press(send), at.open, at.saved.id], ["stale", null, id]);
    assert.deepEqual([await at.press(send), await quantity(id), await drafts()], ["stale", 77, before + 1], "pressing again changes nothing");

    // An edit that never arrived, and somebody else was faster.
    at = page(null, { quantity: "5" }); await at.press(send);
    at.form.quantity = "6"; await at.press(never); await meddle(at.saved.id, 78);
    assert.deepEqual([await at.press(send), at.open, await quantity(at.saved.id)], ["stale", null, 78]);

    // Saved, and deleted since.
    at = page(null, { quantity: "5" }); await at.press(lost);
    const [last] = await admin("SELECT id, revision FROM manufacturing.requests ORDER BY number DESC LIMIT 1");
    const gone = await one.POST(new Request(origin + "/x", { method: "POST", headers: { ...base, cookie: colleague.cookie, "x-souqak-account": colleague.accountId, "content-type": "application/json" },
      body: JSON.stringify({ action: "delete", key: randomUUID(), revision: String(last.revision) }) }), { params: Promise.resolve({ store: shop, request: last.id }) });
    assert.equal(gone.status, 200);
    assert.deepEqual([await at.press(send), at.open], ["missing", null]);

    // The key was used for something else: the attempt stays open, so no new key goes out.
    at = page(null, { quantity: "5" }); before = await drafts(); await at.press(lost);
    at.open = { ...at.open, input: { ...at.open.input, quantity: 9 } };
    assert.deepEqual([await at.press(send), !!at.open, await drafts()], ["reused", true, before + 1]);
  });

  await t.test("what a person types is never called somebody else's change", async () => {
    const odd = { ...formOf(null), factories: ["sand-loom", "palm-stitch"], category: { ar: "  ملابس ", en: "\tClothing\u00a0" }, productType: { ar: "هودي", en: "Hoodie  XL" }, fabric: { ar: "قطن\u200f", en: "Cotton" },
      sku: " HD-1 ", quantity: " ١٬٥٠٠ ", sizes: " S, M ", notes: "\r\n سطر أول\r\n\r\nLine two\rthree \n", wishedOn: "2027-03-01", speed: "economy", packaging: "none", requirements: " صناديق\r\nBoxes " };
    assert.deepEqual(checkDraft(odd, day), {});
    const at = page(null, odd);
    assert.equal(await at.press(send), "saved");
    assert.deepEqual([at.saved.specification.quantity, at.saved.specification.notes, at.saved.factories.map(factory => factory.id)], [1500, "سطر أول\n\nLine two\nthree", ["sand-loom", "palm-stitch"]]);
    assert.equal(await at.press(send), "saved", "saved again as it is");
    // Factories in another order, and one that closed meanwhile.
    at.form.factories = ["palm-stitch", "sand-loom"]; at.form.quantity = "۲۰";
    assert.equal(await at.press(send), "saved");
    await admin("UPDATE directory.profiles SET listed=false WHERE merchant_id='fab-sand-loom'");
    at.form.notes = "";
    assert.equal(await at.press(send), "saved");
    assert.deepEqual(at.saved.factories.map(({ id, available }) => [id, available]), [["palm-stitch", true], ["sand-loom", false]]);
  });

  await t.test("the open page closes for the right reasons only", async () => {
    const ask = (account = maker.accountId, store = shop, cookie = maker.cookie) => askAccess(account, store, null, network(cookie));
    assert.equal(await ask(), null);
    assert.equal((await network(maker.cookie)(`/api/supplier/manufacturing/${shop}/access`, { headers: { "X-Souqak-Account": maker.accountId } })).status, 200);
    assert.equal(await ask(maker.accountId, shop, ""), "signed_out");
    assert.equal(await ask(maker.accountId, shop, colleague.cookie), "other_account");
    assert.equal(await ask(maker.accountId, otherShop), "denied");
    for (const right of rights) {
      await admin("UPDATE souqak.memberships SET permissions=$2 WHERE user_id=$1", [maker.accountId, [right]]);
      assert.equal(await ask(), "denied", "only " + right);
    }
    await admin("UPDATE souqak.memberships SET permissions=$2 WHERE user_id=$1", [maker.accountId, rights]);
    assert.equal(await ask(), null);
    await admin("UPDATE souqak.stores SET active=false WHERE id=$1", [shop]);
    assert.equal(await ask(), "denied");
    await admin("UPDATE souqak.stores SET active=true WHERE id=$1", [shop]);
  });

  // The one step is the colleague's own delete above, in the supplier's history.
  assert.deepEqual((await admin(factoryWork))[0], { ...noWork, steps: 1 });
  assert.deepEqual(await admin("SELECT DISTINCT action FROM manufacturing.events WHERE offer_id IS NOT NULL OR action NOT IN ('create','edit','delete')"), []);
});
