// Two people open a store at the same moment, on a real PostgreSQL 17. Synthetic data only.
//   SOUQAK_PG_BIN=<PostgreSQL 17 bin folder> node --test tests/store-opening-native.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { openStore, readOpening } from "../lib/server/opening.ts";
import { publishSitePage, saveSitePage } from "../lib/server/site.ts";
import { savePage } from "../lib/server/store-settings.ts";
import { startServer } from "./fixtures/native-server.mjs";

const permissions = ["vendor.store.read", "vendor.store.write", "vendor.store.publish", "vendor.setup.read", "vendor.store.open"];
const good = result => { assert.ok(result.ok, JSON.stringify(result)); return result.value; };
const rounds = 20;

test("opening at the same moment", { timeout: 120_000 }, async t => {
  const { a, b, db, admin } = await startServer(t);
  await admin("UPDATE souqak.memberships SET permissions = permissions || $1::text[] WHERE merchant_id='shop-a'", [permissions]);
  await admin("INSERT INTO souqak.memberships VALUES ($1,'shop-a',true,$2)", [b.id, permissions]);
  const [one, two] = [a, b].map(person => ({ accountId: person.id, merchantId: "shop-a",
    memberships: [{ userId: person.id, merchantId: "shop-a", active: true, permissions }],
    query: (sql, values) => db.query({ personId: person.id, businessId: "shop-a" }, sql, values) }));

  // Everything the store needs, as the pages and Souqak's approval leave it.
  good(await savePage(one, "0", { profile: { handle: "cedar", name: { ar: "", en: "Cedar" } } }));
  good(await saveSitePage(one, "home", "0", { root: { props: {} }, content: [{ type: "Heading", props: { id: "t", value: "Hi" } }] }));
  good(await publishSitePage(one, "home", "1", "1"));
  await admin(`INSERT INTO service_private.applications (person, kind, status, steps, sent_steps, sent_at, store_id)
    VALUES ($1, 'vendor', 'approved', '{"store":{"link":"shop-a"}}', '{"store":{"link":"shop-a"}}', now(), 'shop-a')`, [a.id]);
  await admin(`INSERT INTO souqak.store_zones (id, merchant_id, revision, created_at, updated_at, country, price_minor)
    VALUES ('zone-1', 'shop-a', 1, now(), now(), 'SA', 1500)`);
  await admin(`INSERT INTO money.subscriptions (merchant_id, plan_id, period, anchor, period_start, period_end)
    VALUES ('shop-a', 'vendor-basic', 'month', current_date, current_date, current_date + 30)`);
  await admin("UPDATE souqak.products SET published = true WHERE merchant_id = 'shop-a'");
  const close = () => admin("UPDATE souqak.stores SET is_open = false, opened_at = NULL WHERE id = 'shop-a'");
  const lines = async () => (await admin("SELECT count(*)::int AS n FROM souqak.setting_history WHERE subject = 'opening'"))[0].n;

  await t.test(`two openings, ${rounds} times: both are answered, and the store opens once`, async () => {
    for (let round = 1; round <= rounds; round++) {
      await close();
      assert.deepEqual(good(await readOpening(one)).missing, []);
      const [first, second] = (await Promise.all([openStore(one), openStore(two)])).map(good);
      assert.equal(first.open, true);
      assert.deepEqual(first, second, "the same moment of opening");
      assert.equal(await lines(), round);
    }
  });

  await t.test(`an opening while the last product is hidden, ${rounds} times: open only when it was still there`, async () => {
    const hide = () => admin(`WITH held AS (SELECT id FROM souqak.stores WHERE id = 'shop-a' FOR SHARE)
      UPDATE souqak.products SET published = false WHERE merchant_id IN (SELECT id FROM held)`);
    for (let round = 0; round < rounds; round++) {
      await close();
      await admin("UPDATE souqak.products SET published = true WHERE merchant_id = 'shop-a'");
      const steps = [() => openStore(one), hide];
      const answers = await Promise.all((round % 2 ? steps.toReversed() : steps).map(step => step()));
      const opened = answers[round % 2];
      if (!opened.ok) assert.deepEqual(opened, { ok: false, code: "not_ready", missing: ["product"] });
      assert.equal(good(await readOpening(one)).open, opened.ok);
    }
  });
});
