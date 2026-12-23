// The owner agrees to a profile while a colleague changes it, on a real PostgreSQL 17. Synthetic data only.
//   SOUQAK_PG_BIN=<PostgreSQL 17 bin folder> node --test tests/business-profile-native.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { listPartners, listProfile, readProfile, saveProfile } from "../lib/server/business-profile.ts";
import { startServer } from "./fixtures/native-server.mjs";

const permissions = ["supplier.profile.read", "supplier.profile.write", "supplier.profile.list"];
const good = result => { assert.ok(result.ok, JSON.stringify(result)); return result.value; };
const rounds = 20;

test("agreeing and changing at the same moment", { timeout: 120_000 }, async t => {
  const { a, b, db, admin } = await startServer(t);
  await admin("INSERT INTO souqak.stores (id, active, kind, label) VALUES ('maker',true,'supplier','Maker')");
  for (const { id } of [a, b]) await admin("INSERT INTO souqak.memberships VALUES ($1,'maker',true,$2)", [id, permissions]);
  await admin("UPDATE souqak.memberships SET permissions = permissions || '{vendor.supplier.read}' WHERE merchant_id='shop-a'");
  const member = (person, store, held) => ({ accountId: person.id, merchantId: store,
    memberships: [{ userId: person.id, merchantId: store, active: true, permissions: held }],
    query: (sql, values) => db.query({ personId: person.id, businessId: store }, sql, values) });
  const [owner, colleague] = [a, b].map(person => member(person, "maker", permissions));
  const vendor = member(a, "shop-a", ["vendor.supplier.read"]);
  const both = word => ({ ar: word, en: word });
  good(await saveProfile(owner, "supplier", "1", { name: both("Maker"), city: both("Riyadh"), category: both("Cups"), minimumHalalas: 1 }));

  await t.test(`a yes and a change, ${rounds} times: never listed with words the owner did not see`, async () => {
    let yes = 0;
    for (let round = 1; round <= rounds; round++) {
      const seen = good(await readProfile(owner, "supplier"));
      const steps = [() => listProfile(owner, "supplier", seen.revision),
        () => saveProfile(colleague, "supplier", seen.revision, { minimumHalalas: 1 + round })];
      const answers = await Promise.all((round % 2 ? steps : steps.toReversed()).map(step => step()));
      const [agreed, changed] = round % 2 ? answers : answers.toReversed();
      good(changed);
      if (agreed.ok) yes++; else assert.equal(agreed.code, "stale");
      assert.equal(good(await listPartners(vendor, "supplier", {})).total, 0, "the change came after the yes, or stopped it");
      assert.equal(good(await readProfile(owner, "supplier")).listed, false);
    }
    t.diagnostic(`${yes} times the yes came first`);
  });

  await t.test(`two people agree at once, ${rounds} times: listed once, one line`, async () => {
    const lines = async () => (await admin("SELECT count(*)::int AS n FROM souqak.setting_history WHERE subject='profile' AND action='list'"))[0].n;
    for (let round = 1; round <= rounds; round++) {
      const { revision } = good(await saveProfile(owner, "supplier",
        good(await readProfile(owner, "supplier")).revision, { minimumHalalas: 1000 + round }));
      const before = await lines();
      const [one, two] = (await Promise.all([owner, colleague].map(who => listProfile(who, "supplier", revision)))).map(good);
      assert.deepEqual([one.listed, two], [true, one]);
      assert.equal(await lines(), before + 1);
      assert.equal(good(await listPartners(vendor, "supplier", {})).items[0].minimumHalalas, 1000 + round);
    }
  });
});
