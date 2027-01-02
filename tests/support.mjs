// Support cases and disputes on embedded PostgreSQL. Run with: node --test tests/support.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import {
  answerCase, changeCase, listCases, listStaffCases, openCase, openStaffCase, readCase, staffCases, writeCase,
} from "../lib/server/support.ts";
import { openDatabase } from "./fixtures/service-database.mjs";

const staffRights = ["staff.support.read", "staff.support.answer", "staff.support.assign",
  "staff.dispute.read", "staff.dispute.decide", "staff.dispute.assign"];
const storeRights = ["business.support.read", "business.support.write", "business.dispute.read", "business.dispute.write"];
const paid = "ord-261223-aaaaaaaa", unpaid = "ord-261223-bbbbbbbb";
const returned = "ord-261223-cccccccc";

test("support cases and disputes", async t => {
  const app = await openDatabase();
  t.after(() => app.close());
  const { db, count } = app;
  for (const name of ["buyer", "other", "owner", "helper", "rival", "judge", "second", "both"]) await app.addPerson(name);
  await db.exec(`INSERT INTO souqak.stores (id, active) VALUES ('shop',true),('stall',true);
    INSERT INTO souqak.basket_merchant_identities (merchant_id) VALUES ('shop'),('stall') ON CONFLICT DO NOTHING`);
  for (const [name, store, rights] of [["owner", "shop", storeRights], ["helper", "shop", ["business.support.read", "business.dispute.read"]],
    ["rival", "stall", storeRights], ["both", "shop", storeRights]])
    await db.query("INSERT INTO souqak.memberships VALUES ($1,$2,true,$3)", [name, store, rights]);
  for (const name of ["judge", "second", "both"])
    await db.query("INSERT INTO souqak.staff VALUES ($1,true,$2)", [name, staffRights]);
  const delivery = "standard";
  for (const [id, part] of [[paid, "new"], [unpaid, "unpaid"], [returned, "new"]]) {
    const state = part === "unpaid" ? "awaiting_payment" : "paid";
    await db.query(`INSERT INTO souqak.shopper_orders (id, account_id, request_key, request_digest, basket_revision,
      status, held_until, delivery, ship_to, bill_to, items_minor, savings_minor, discount_minor, shipping_minor,
      tax_minor, total_minor, paid_at) VALUES ($1,'buyer',$2,'x',1,$3,now(),$4,'{}','{}',100,0,0,0,0,100,
      CASE WHEN $3='paid' THEN now() END)`, [id, randomUUID(), state, delivery]);
    await db.query(`INSERT INTO souqak.shopper_order_stores (order_id, merchant_id, store_name_ar, store_name_en, status,
      items_minor, savings_minor, discount_minor, shipping_minor, tax_minor, total_minor, expected_on, placed_at)
      VALUES ($1,'shop','متجر','Shop',$2,100,0,0,0,0,100,now(),now())`, [id, part]);
  }

  const good = result => { assert.ok(result.ok, JSON.stringify(result)); return result.value; };
  const why = result => { assert.equal(result.ok, false, JSON.stringify(result)); return result.errors ?? result.code; };
  const [buyer, other] = [app.person("buyer"), app.person("other")];
  const [owner, helper, rival] = [await app.member("owner", "shop"), await app.member("helper", "shop"),
    await app.member("rival", "stall")];
  const [judge, second, both] = [await app.staff("judge"), await app.staff("second"), await app.staff("both")];
  const first = (words, extra = {}) => ({ topic: "shipping", words, key: randomUUID(), ...extra });
  const rows = async () => [await count("service_private.cases"), await count("service_private.case_messages"),
    await count("service_private.history")];

  async function upload(name) {
    const who = app.person(name), keys = [randomUUID(), randomUUID()], id = `f-${randomUUID()}`;
    const ask = async (sql, values) => (await who.query(sql, values)).rows[0].answer;
    assert.equal((await ask("SELECT souqak.begin_upload($1,$2,NULL,'case-attachment',NULL,9) AS answer", keys)).outcome, "ok");
    const content = { mediaType: "image/png", width: 9, height: 9, name: `${name}.png`, bytes: 9, sha256: "a".repeat(64) };
    assert.equal((await ask("SELECT souqak.finish_upload($1,$2,NULL,'case-attachment',NULL,$3,$4::jsonb) AS answer",
      [...keys, id, JSON.stringify(content)])).outcome, "ok");
    return id;
  }
  const opened = async (who, id) => (await who.query("SELECT souqak.open_file($1) AS answer", [id])).rows[0].answer.outcome;

  await t.test("a customer and a store each open a support case that staff answer and close", async () => {
    for (const [who, stranger, side] of [[buyer, other, "customer"], [owner, rival, "business"]]) {
      const input = first("Where is it?");
      const made = good(await openCase(who, "support", input));
      assert.deepEqual(good(await openCase(who, "support", input)).id, made.id, "a double click opens one");
      assert.equal(why(await openCase(who, "support", { ...input, words: "Something else" })), "reused");
      assert.deepEqual([made.messages.length, made.messages[0].side, made.outcome], [1, side, null]);
      assert.ok(made.waitingSince);
      assert.equal(good(await listCases(who, "support")).some(one => one.id === made.id), true);
      assert.equal(why(await readCase(stranger, "support", made.id)), "missing");
      assert.equal(why(await writeCase(stranger, "support", made.id, "mine now", randomUUID())), "missing");
      assert.equal(good(await listCases(stranger, "support")).some(one => one.id === made.id), false);

      assert.equal(why(await openStaffCase(judge, "support", made.id)), "denied", "not assigned yet");
      const taken = good(await changeCase(judge, "support", made.id, { action: "take", revision: made.revision }));
      assert.equal(good(await changeCase(judge, "support", made.id, { action: "take", revision: made.revision })).revision,
        taken.revision, "a double click");
      assert.equal(why(await changeCase(second, "support", made.id, { action: "take", revision: taken.revision })), "taken");
      assert.equal(why(await openStaffCase(second, "support", made.id)), "denied");
      const key = randomUUID();
      const answered = good(await answerCase(judge, "support", made.id, "We are looking.", key));
      good(await answerCase(judge, "support", made.id, "We are looking.", key));
      assert.deepEqual([answered.messages.length, answered.waitingSince], [2, null]);
      const seen = good(await readCase(who, "support", made.id));
      assert.ok(!("author" in seen.messages[1]) && !("assignee" in seen) && !("history" in seen));

      // A new message raises the version, so nobody closes without having read it.
      const more = good(await writeCase(who, "support", made.id, "Thank you", randomUUID()));
      assert.equal(why(await changeCase(judge, "support", made.id, { action: "solved", revision: answered.revision, words: "Sent" })), "stale");
      const closed = good(await changeCase(judge, "support", made.id, { action: "solved", revision: more.revision, words: "Sent today" }));
      assert.equal(closed.outcome, "solved");
      assert.equal(good(await readCase(who, "support", made.id)).decision.words, "Sent today");
      assert.equal(why(await writeCase(who, "support", made.id, "again", randomUUID())), "closed");
      assert.deepEqual(why(await changeCase(judge, "support", made.id, { action: "reopen", revision: closed.revision, words: "x" })),
        { action: "invalid" });
    }
  });

  await t.test("a dispute holds the customer, the store and the decision", async () => {
    const about = { orderId: paid, storeId: "shop" };
    const before = await rows();
    assert.deepEqual(why(await openCase(other, "dispute", first("x", about))), { orderId: "invalid" });
    assert.deepEqual(why(await openCase(buyer, "dispute", first("x", { orderId: unpaid, storeId: "shop" }))), { orderId: "invalid" });
    assert.deepEqual(why(await openCase(rival, "dispute", first("x", { orderId: paid }))), { orderId: "invalid" });
    assert.equal(why(await openCase(helper, "dispute", first("x", { orderId: paid }))), "denied", "may only read");
    assert.deepEqual(await rows(), before);

    const made = good(await openCase(buyer, "dispute", first("Broken", { ...about, orderId: paid.toUpperCase() })));
    assert.equal(why(await openCase(owner, "dispute", first("x", { orderId: paid }))), "taken");
    assert.equal(good(await listCases(helper, "dispute"))[0].id, made.id);
    assert.equal(why(await readCase(rival, "dispute", made.id)), "missing");
    assert.equal(why(await readCase(other, "dispute", made.id)), "missing");
    assert.equal(why(await readCase(buyer, "support", made.id)), "missing");
    const replied = good(await writeCase(owner, "dispute", made.id, "It left whole", randomUUID()));
    assert.deepEqual(replied.messages.map(line => line.side), ["customer", "business"]);

    // Who belongs to the store takes no part for Souqak.
    for (const call of [
      changeCase(both, "dispute", made.id, { action: "take", revision: replied.revision }),
      openStaffCase(both, "dispute", made.id), answerCase(both, "dispute", made.id, "x", randomUUID()),
    ]) assert.equal(why(await call), "own");
    assert.deepEqual(why(await changeCase(judge, "dispute", made.id,
      { action: "assign", revision: replied.revision, personId: "both", words: "x" })), { personId: "invalid" });

    const taken = good(await changeCase(judge, "dispute", made.id, { action: "take", revision: replied.revision }));
    good(await openStaffCase(judge, "dispute", made.id));
    const moved = good(await changeCase(judge, "dispute", made.id,
      { action: "assign", revision: taken.revision, personId: "second", words: "Away" }));
    assert.equal(why(await openStaffCase(judge, "dispute", made.id)), "denied", "the earlier one is out");
    assert.equal(why(await changeCase(judge, "dispute", made.id, { action: "business", revision: moved.revision, words: "x" })), "denied");
    const decided = good(await changeCase(second, "dispute", made.id,
      { action: "customer", revision: moved.revision, words: "Refund it" }));
    assert.equal(good(await readCase(owner, "dispute", made.id)).decision.words, "Refund it");
    assert.equal(good(await listStaffCases(judge, "dispute", "true")).length, 1);
    const open = good(await changeCase(judge, "dispute", made.id, { action: "reopen", revision: decided.revision, words: "New photo" }));
    assert.deepEqual([open.outcome, open.assignee], [null, null]);
    assert.equal(good(await listStaffCases(judge, "dispute")).length, 1);
    assert.ok(good(await readCase(buyer, "dispute", made.id)).waitingSince);
  });

  await t.test("files travel with a message and open for both sides and the assignee", async () => {
    const [mine, theirs] = [await upload("buyer"), await upload("other")];
    const before = await rows();
    assert.deepEqual(why(await openCase(buyer, "support", first("x", { files: [theirs] }))), { files: "invalid" });
    assert.deepEqual(await rows(), before, "no case without its file");
    const input = first("See the picture", { files: [mine] });
    const made = good(await openCase(buyer, "support", input));
    assert.deepEqual(made.messages[0].files, [{ id: mine, name: "buyer.png", bytes: 9 }]);
    assert.equal(good(await openCase(buyer, "support", input)).id, made.id);
    assert.equal(why(await openCase(buyer, "support", { ...input, files: [] })), "reused");
    assert.deepEqual(why(await writeCase(buyer, "support", made.id, "again", randomUUID(), [mine])), { files: "invalid" });
    assert.deepEqual(why(await writeCase(buyer, "support", made.id, "x", randomUUID(), "f")), { files: "invalid" });

    assert.equal(await opened(buyer, mine), "waiting");
    for (const who of [other, rival, app.person("judge")]) assert.equal(await opened(who, mine), "missing");
    const taken = good(await changeCase(judge, "support", made.id, { action: "take", revision: made.revision }));
    assert.equal(await opened(app.person("judge"), mine), "missing", "no look yet");
    good(await openStaffCase(judge, "support", made.id));
    assert.equal(await opened(app.person("judge"), mine), "waiting");
    assert.equal(await opened(app.person("second"), mine), "missing");
    good(await changeCase(judge, "support", made.id, { action: "assign", revision: taken.revision, personId: "second", words: "Away" }));
    assert.equal(await opened(app.person("judge"), mine), "missing", "the earlier one is out");

    const shops = good(await openCase(owner, "support", first("Ours", { files: [await upload("owner")] })));
    assert.equal(await opened(helper, shops.messages[0].files[0].id), "waiting", "the store's readers");
    assert.equal(await opened(rival, shops.messages[0].files[0].id), "missing");
  });

  await t.test("OPS-009: a staff request escalates a disputed return with evidence and preserves decisions", async () => {
    const right = "staff.dispute.escalate";
    const evidence = await upload("buyer");
    const draft = await upload("buyer");
    const outside = await upload("other");
    good(await openCase(other, "support", first("Elsewhere", { files: [outside] })));
    const made = good(await openCase(buyer, "dispute",
      first("Disputed return", { topic: "returns", orderId: returned, storeId: "shop", files: [evidence] })));
    const taken = good(await changeCase(second, "dispute", made.id, { action: "take", revision: made.revision }));
    good(await openStaffCase(second, "dispute", made.id));
    const moved = good(await changeCase(second, "dispute", made.id,
      { action: "assign", revision: taken.revision, personId: "judge", words: "Initial review" }));
    const decided = good(await changeCase(judge, "dispute", made.id,
      { action: "business", revision: moved.revision, words: "First decision" }));
    const input = { action: "escalate", revision: decided.revision, personId: "second",
      words: "Review the receipt", files: [evidence] };
    const origin = "http://127.0.0.1:3000";
    async function route(actor, body, id = made.id) {
      const request = new Request(`${origin}/api/staff/cases/dispute/${id}`, {
        headers: { host: "127.0.0.1:3000", ...(body !== undefined && { origin, "content-type": "application/json" }) },
        ...(body !== undefined && { method: "POST", body: JSON.stringify(body) }),
      });
      const response = await staffCases({ origin, who: { staff: async () => actor } }, request, "dispute", id);
      const answer = await response.json();
      return [response.status, response.ok ? answer.result : answer];
    }

    assert.deepEqual(await route(judge, input), [403, { error: "denied" }], "disabled by default");
    const claimed = await app.staff("judge", [...staffRights, right]);
    assert.deepEqual(await route(claimed, input), [403, { error: "denied" }], "database checks the grant");
    await db.query("UPDATE souqak.staff SET permissions = array_append(permissions, $1) WHERE user_id IN ('judge','second')", [right]);
    const [escalator, reviewer] = [await app.staff("judge"), await app.staff("second")];
    assert.deepEqual(await route(escalator, input), [403, { error: "denied" }], "must open under the current assignment");
    assert.equal((await route(escalator))[0], 200);
    const before = await rows();
    assert.deepEqual(await route(reviewer, input), [403, { error: "denied" }], "a former assignee cannot escalate");
    const shipping = good(await listCases(owner, "dispute")).find(item => item.topic === "shipping");
    assert.equal((await route(escalator, input, shipping.id))[0], 404);
    for (const files of [[evidence], [outside], [draft], [evidence, evidence]]) {
      const [status, body] = await route(escalator, { ...input, files });
      assert.equal(status, 400);
      assert.deepEqual(body.fields, { files: "invalid" });
    }
    assert.equal((await route(escalator, { ...input, revision: moved.revision }))[0], 409);
    assert.equal((await route(escalator, { ...input, personId: "both" }))[0], 400);
    assert.deepEqual(await rows(), before);
    assert.equal(good(await readCase(buyer, "dispute", made.id)).decision.words, "First decision");

    for (const id of [evidence, outside, draft]) {
      await db.query("SELECT souqak.set_scan_result(storage_key, 'clean') FROM souqak.files WHERE id = $1", [id]);
    }
    for (const id of [outside, draft]) {
      const [status, body] = await route(escalator, { ...input, files: [id] });
      assert.equal(status, 400);
      assert.deepEqual(body.fields, { files: "invalid" });
    }
    assert.equal(await opened(escalator, evidence), "ok");
    const [status, result] = await route(escalator, input);
    assert.equal(status, 200);
    assert.deepEqual(result, { id: made.id, revision: String(Number(decided.revision) + 1), outcome: null, assignee: "second" });
    assert.deepEqual(await route(escalator, input), [200, result], "a repeat only confirms the handoff");
    assert.equal(await opened(escalator, evidence), "missing");
    assert.equal(await opened(reviewer, evidence), "missing", "a look under the first assignment is insufficient");
    assert.equal(await opened(other, evidence), "missing");
    const [openedStatus, detail] = await route(reviewer);
    assert.equal(openedStatus, 200);
    assert.equal(await opened(reviewer, evidence), "ok");
    const entries = detail.history.filter(line => line.action === "escalate");
    assert.equal(entries.length, 1);
    assert.deepEqual(entries[0], { action: "escalate", actor: "judge", assignee: "second",
      revision: result.revision, note: input.words, files: [evidence], at: entries[0].at });
    assert.ok(Number.isFinite(Date.parse(entries[0].at)));
    assert.ok(detail.history.some(line => line.action === "business" && line.note === "First decision"));
    assert.equal(good(await readCase(buyer, "dispute", made.id)).history, undefined);
    assert.equal((await route(reviewer, { action: "customer", revision: result.revision, words: "Second decision" }))[0], 200);
    const [, closed] = await route(reviewer);
    assert.deepEqual(closed.history.filter(line => ["customer", "business"].includes(line.action)).map(line => line.note),
      ["Second decision", "First decision"]);
  });

  await t.test("staff take no part in a case of their own", async () => {
    const made = good(await openCase(app.person("judge"), "support", first("My own question")));
    assert.equal(why(await changeCase(judge, "support", made.id, { action: "take", revision: made.revision })), "own");
    assert.equal(why(await answerCase(judge, "support", made.id, "Fine", randomUUID())), "own");
    good(await changeCase(second, "support", made.id, { action: "take", revision: made.revision }));
  });

  await t.test("a right the server believes but the database does not hold opens nothing", async () => {
    const lying = await app.staff("other", staffRights);
    assert.equal(why(await listStaffCases(lying, "support")), "denied");
    assert.equal(why(await openCase(await app.member("helper", "shop", storeRights), "support", first("x"))), "denied");
    assert.equal(why(await readCase({ ...app.person(null), accountId: "buyer" }, "support", "c-1")), "denied");
  });

  await t.test("a case that cannot be saved whole leaves nothing behind", async () => {
    const before = await rows();
    await db.exec("ALTER TABLE service_private.history ADD CONSTRAINT no_opening CHECK (action <> 'open') NOT VALID");
    assert.equal(why(await openCase(buyer, "support", first("x"))), "unavailable");
    await db.exec("ALTER TABLE service_private.history DROP CONSTRAINT no_opening");
    assert.deepEqual(await rows(), before);
  });

  await t.test("wrong fields are named before anything is saved", async () => {
    const before = await rows();
    assert.deepEqual(why(await openCase(buyer, "support", { topic: "cars" })), { topic: "invalid" });
    assert.deepEqual(why(await openCase(buyer, "support", first(" "))), { words: "required" });
    assert.deepEqual(why(await openCase(buyer, "support", { ...first("x"), key: "1" })), { key: "invalid" });
    assert.deepEqual(why(await openCase(buyer, "support", first("x", { orderId: paid }))), { orderId: "not_supported" });
    assert.deepEqual(why(await openCase(owner, "dispute", first("x", { orderId: paid, storeId: "shop" }))), { storeId: "not_supported" });
    assert.deepEqual(why(await changeCase(judge, "dispute", "c-1", { action: "solved", revision: "1" })), { action: "invalid" });
    assert.equal(why(await openCase(buyer, "chat", first("x"))), "missing");
    assert.deepEqual(await rows(), before);
  });
});
