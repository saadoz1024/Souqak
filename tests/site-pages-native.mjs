// Two people at the same moment, on a real PostgreSQL 17. The embedded database has one connection and
// cannot show this. Synthetic data only.
//   SOUQAK_PG_BIN=<PostgreSQL 17 bin folder> node --test tests/site-pages-native.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { chooseTemplate, publicSitePage, publishSitePage, readSitePage, saveSitePage, showSiteVersion } from "../lib/server/site.ts";
import { savePage } from "../lib/server/store-settings.ts";
import { startServer } from "./fixtures/native-server.mjs";

process.env.SOUQAK_PUBLIC_STORES = "1";
const permissions = ["vendor.store.read", "vendor.store.write", "vendor.store.publish"];
const page = (value, ...more) => ({ root: { props: {} }, content: [{ type: "Heading", props: { id: "t", value } }, ...more] });
const good = result => { assert.ok(result.ok, JSON.stringify(result)); return result.value; };
const rounds = 20;

test("a website at the same moment", { timeout: 120_000 }, async t => {
  const { a, b, db, admin } = await startServer(t);
  await admin("UPDATE souqak.memberships SET permissions = permissions || $1::text[]", [permissions]);
  // Both people work for shop-a. `b` is also the member of shop-b.
  await admin("INSERT INTO souqak.memberships VALUES ($1,'shop-a',true,$2)", [b.id, permissions]);
  const member = (person, merchantId) => ({ accountId: person.id, merchantId,
    memberships: [{ userId: person.id, merchantId, active: true, permissions }],
    query: (sql, values) => db.query({ personId: person.id, businessId: merchantId }, sql, values) });
  const [one, two, foreign] = [member(a, "shop-a"), member(b, "shop-a"), member(b, "shop-b")];
  const guest = (sql, values) => db.query(null, sql, values);
  const count = async (table, where) => (await admin(`SELECT count(*)::int AS n FROM appearance_private.${table} WHERE ${where}`))[0].n;
  const codes = answers => answers.map(answer => answer.ok ? "ok" : answer.code).sort();
  const now = async () => good(await readSitePage(one, "home"));

  await t.test("two first saves: one draft, the other is told", async () => {
    const answers = await Promise.all([saveSitePage(one, "home", "0", page("a")), saveSitePage(two, "home", "0", page("b"))]);
    assert.deepEqual(codes(answers), ["ok", "stale"]);
    assert.equal((await now()).revision, "1");
  });

  await t.test(`two saves of the same draft, ${rounds} times: exactly one wins and its text stays`, async () => {
    for (let round = 0; round < rounds; round++) {
      const { revision } = await now();
      const texts = [`a${round}`, `b${round}`];
      const answers = await Promise.all([one, two].map((who, n) => saveSitePage(who, "home", revision, page(texts[n]))));
      assert.deepEqual(codes(answers), ["ok", "stale"]);
      const after = await now();
      assert.equal(after.revision, String(Number(revision) + 1));
      assert.equal(after.data.content[0].props.value, texts[answers.findIndex(answer => answer.ok)]);
    }
  });

  await t.test("the first publication twice at once makes one version, with the store's name", async () => {
    good(await savePage(one, "0", { profile: { handle: "cedar", name: { ar: "", en: "Cedar" } } }));
    const { revision } = await now();
    assert.deepEqual(codes(await Promise.all([one, two].map(who => publishSitePage(who, "home", revision)))), ["ok", "ok"]);
    assert.deepEqual([await count("site_versions", "published"), await count("site_live", "true"), await count("live_versions", "true")], [1, 1, 1]);
    assert.deepEqual(good(await publicSitePage(guest, "cedar", "home")).data, (await now()).data);
  });

  await t.test(`publishing while somebody saves, ${rounds} times: shoppers see a whole draft that somebody chose`, async () => {
    for (let round = 0; round < rounds; round++) {
      const { revision, data } = await now();
      const [published, saved] = await Promise.all([publishSitePage(one, "home", revision), saveSitePage(two, "home", revision, page(`c${round}`))]);
      assert.ok(saved.ok);
      const live = good(await publicSitePage(guest, "cedar", "home"));
      if (published.ok) assert.deepEqual([live.revision, live.data], [revision, data]);
      else assert.equal(published.code, "stale");
    }
  });

  await t.test("a template against a save, and two people who show different versions", async () => {
    const { revision } = await now();
    const answers = await Promise.all([chooseTemplate(one, "home", revision, "calm"), saveSitePage(two, "home", revision, page("mine"))]);
    assert.deepEqual(codes(answers), ["ok", "stale"]);
    good(await publishSitePage(one, "home", (await now()).revision));
    good(await saveSitePage(one, "home", (await now()).revision, page("last")));
    good(await publishSitePage(one, "home", (await now()).revision));
    const { live, versions } = await now();
    const [x, y] = versions.filter(version => version.published && version.revision !== live);
    assert.ok(x && y);
    assert.deepEqual(codes(await Promise.all([showSiteVersion(one, "home", live, x.revision), showSiteVersion(two, "home", live, y.revision)])), ["ok", "stale"]);
  });

  await t.test("products, rights and unchanging versions on the real server", async () => {
    const list = (...ids) => ({ type: "Products", props: { id: "p", pick: "chosen", products: ids.map(product => ({ product })) } });
    const { revision } = await now();
    assert.deepEqual((await saveSitePage(one, "home", revision, page("x", list("shop-b-cup")))).errors, { "product.shop-b-cup": "invalid" });
    good(await saveSitePage(one, "home", revision, page("x", list("shop-a-draft", "shop-a-cup"))));
    good(await publishSitePage(one, "home", (await now()).revision));
    const shown = good(await publicSitePage(guest, "cedar", "home"));
    assert.deepEqual([shown.data.content[1].props.products, shown.products.map(product => product.id)], [[{ product: "shop-a-cup" }], ["shop-a-cup"]]);
    await assert.rejects(admin("UPDATE appearance_private.site_versions SET data = '{}'"), /never changes/);

    await admin("DELETE FROM souqak.memberships WHERE user_id=$1 AND merchant_id='shop-a'", [b.id]);
    const last = (await now()).revision;
    for (const step of [readSitePage(two, "home"), saveSitePage(two, "home", last, page("y")), publishSitePage(two, "home", last),
      chooseTemplate(two, "home", last, "calm"), showSiteVersion(two, "home", last, "1")]) assert.equal((await step).code, "denied");
    assert.equal(good(await readSitePage(foreign, "home")).data, null);
  });
});
