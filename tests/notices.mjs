// The notices that real steps raise. Run with: node --test tests/notices.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { listNotices, openNotice } from "../lib/server/notifications.ts";
import { answerCase, changeCase, openCase } from "../lib/server/support.ts";
import { openDatabase } from "./fixtures/service-database.mjs";

const staffRights = ["staff.support.read", "staff.support.answer"];
const storeRights = ["business.support.read", "business.support.write"];
const good = result => { assert.ok(result.ok, JSON.stringify(result)); return result.value; };

test("notices of real steps", async t => {
  const app = await openDatabase();
  t.after(() => app.close());
  const { db } = app;
  for (const name of ["buyer", "other", "owner", "rival", "judge"]) await app.addPerson(name);
  await db.exec("INSERT INTO souqak.stores (id, active) VALUES ('shop',true),('stall',true)");
  for (const [name, store] of [["owner", "shop"], ["rival", "stall"]])
    await db.query("INSERT INTO souqak.memberships VALUES ($1,$2,true,$3)", [name, store, storeRights]);
  await db.query("INSERT INTO souqak.staff VALUES ('judge',true,$1)", [staffRights]);
  const [buyer, other] = [app.person("buyer"), app.person("other")];
  const [owner, rival] = [await app.member("owner", "shop"), await app.member("rival", "stall")];
  const judge = await app.staff("judge");

  /** A case that staff have answered. */
  async function answered(who) {
    const made = good(await openCase(who, "support", { topic: "shipping", words: "Where is it?", key: randomUUID() }));
    good(await changeCase(judge, "support", made.id, { action: "take", revision: made.revision }));
    good(await answerCase(judge, "support", made.id, "We are looking.", randomUUID()));
    return made.id;
  }
  const notices = async who => good(await listNotices(who)).items.filter(item => item.kind === "account.support.replied");

  await t.test("a support notice opens for the customer and for the store, and for nobody else", async () => {
    const mine = await answered(buyer);
    const stores = await answered(owner);
    for (const [person, subject] of [["buyer", mine], ["owner", stores], ["other", mine], ["rival", stores]])
      await db.query("SELECT souqak.notify('account.support.replied', $2, person => $1, step => 'test')",
        [person, subject]);
    const noticeOf = async who => (await notices(who))[0].id;
    const missing = { ok: false, code: "missing" };

    assert.deepEqual(good(await openNotice(buyer, await noticeOf(buyer))), { type: "support-request", id: mine });
    assert.deepEqual(good(await openNotice(owner, await noticeOf(owner))), { type: "support-request", id: stores });
    // Somebody else's notice, and an own notice about somebody else's case.
    assert.deepEqual(await openNotice(other, await noticeOf(buyer)), missing);
    assert.deepEqual(await openNotice(other, await noticeOf(other)), missing);
    assert.deepEqual(await openNotice(rival, await noticeOf(rival)), missing);
  });
});
