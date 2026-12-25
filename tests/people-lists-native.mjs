// What only two real connections can show: two changes of one person at the very same moment.
// The rest is in tests/addresses.mjs and tests/profile.mjs, where everybody waits for one connection.
//
// Starts its own disposable PostgreSQL 17, so it runs on GitHub's machine and not on the demo PC:
//   SOUQAK_PG_BIN=<PostgreSQL 17 bin folder> node --test tests/people-lists-native.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { addAddress, addressLimit, changeAddress } from "../lib/server/addresses.ts";
import { setWatched } from "../lib/server/lists.ts";
import { confirmPhone, requestPhoneCode } from "../lib/server/profile.ts";
import { startServer } from "./fixtures/native-server.mjs";

const home = {
  country: "SA", firstName: "Sample", lastName: "Shopper", region: "riyadh", city: "Riyadh",
  buildingType: "villa", postalCode: "00000", phone: "0500000000", fullAddress: "Sample street",
};

test("two changes of one person at the same moment", { timeout: 90_000 }, async t => {
  const { a, db, admin } = await startServer(t);
  const person = {
    accountId: a.id,
    query: (sql, values) => db.query({ personId: a.id }, sql, values),
  };
  const together = (...work) => Promise.all(work);
  const count = async table => (await admin(`SELECT count(*)::int AS n FROM souqak.${table}`))[0].n;

  // The same key twice: one address.
  const key = randomUUID();
  const clicks = await together(addAddress(person, key, home), addAddress(person, key, home));
  assert.deepEqual(clicks.map(answer => answer.ok), [true, true]);
  assert.equal(await count("shopper_addresses"), 1);

  // Two edits of the same version: one is saved.
  const edits = await together(...["Abha", "Dammam"].map(city =>
    changeAddress(person, key, "edit", "1", { ...home, city })));
  assert.deepEqual(edits.map(answer => answer.ok ? "saved" : answer.code).sort(), ["saved", "stale"]);

  // Two more for the last free place: one is added.
  for (let held = 1; held < addressLimit - 1; held++) assert.ok((await addAddress(person, randomUUID(), home)).ok);
  const last = await together(addAddress(person, randomUUID(), home), addAddress(person, randomUUID(), home));
  assert.deepEqual(last.map(answer => answer.ok ? "added" : answer.code).sort(), ["added", "full"]);
  assert.equal(await count("shopper_addresses"), addressLimit);

  // A double click on "send me a code": one message. A double click on the code: saved once.
  const sent = [];
  const send = async (_phone, code) => { sent.push(code); };
  const asked = randomUUID();
  const requests = await together(requestPhoneCode(person, send, asked, "0500000001"),
    requestPhoneCode(person, send, asked, "0500000001"));
  assert.deepEqual(requests.map(answer => answer.ok), [true, true]);
  assert.equal(sent.length, 1);
  const confirmed = await together(confirmPhone(person, asked, sent[0]), confirmPhone(person, asked, sent[0]));
  assert.deepEqual(confirmed.map(answer => answer.value?.profile.phone), ["+966500000001", "+966500000001"]);

  // Two hearts for the last free place of the 500: one is kept.
  await admin("UPDATE souqak.memberships SET permissions = ARRAY['investor.watchlist.own'] WHERE user_id=$1", [a.id]);
  await admin("INSERT INTO souqak.stores (id, active) SELECT 'many-' || n, true FROM generate_series(1, 501) n");
  // An investor sees only a store that agreed.
  await admin(`INSERT INTO souqak.investor_consent
    SELECT unnest(ARRAY['many-500', 'many-501']), true, true, true, true, 1, now()`);
  await admin(`INSERT INTO souqak.business_hearts (account_id, merchant_id, kind, target_id)
    SELECT $1, 'shop-a', 'investment', 'many-' || n FROM generate_series(1, 499) n`, [a.id]);
  const member = {
    accountId: a.id, merchantId: "shop-a",
    memberships: [{ userId: a.id, merchantId: "shop-a", active: true, permissions: ["investor.watchlist.own"] }],
    query: (sql, values) => db.query({ personId: a.id, businessId: "shop-a" }, sql, values),
  };
  const hearts = await together(setWatched(member, "many-500", true), setWatched(member, "many-501", true));
  assert.deepEqual(hearts.map(answer => answer.ok ? "kept" : answer.code).sort(), ["full", "kept"]);
  assert.equal(await count("business_hearts"), 500);
});
