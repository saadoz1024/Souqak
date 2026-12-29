// What a supplier's store may read of the stored chats. Embedded PostgreSQL. Run with: node --test tests/supplier-messages.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { countUnread, listConversations, markConversation, readConversation } from "../lib/server/messages.ts";
import { embeddedApp } from "./fixtures/embedded-app.mjs";
import { addChats, addStores, read } from "./fixtures/supplier-chats.mjs";
import { addSuppliers } from "./fixtures/supplier-people.mjs";

const good = async result => { const answer = await result; assert.equal(answer.ok, true, JSON.stringify(answer)); return answer.value; };
const refused = async (result, code) => assert.deepEqual(await result, { ok: false, code });

test("a supplier's store reads its own chats with its true unread counts", async t => {
  const { admin, db } = await embeddedApp(t);
  const world = await addSuppliers({ as: (_identity, sql, values) => admin(sql, values), database: db });
  await addStores(admin);
  const held = { reader: [read, "supplier.quote.read"], colleague: [read, "supplier.quote.read"], alerts: ["supplier.quote.read", "supplier.order.read"] };
  for (const [name, permissions] of Object.entries(held)) {
    await admin("INSERT INTO souqak.identities (user_id) VALUES ($1)", ["chat-" + name]);
    await admin("INSERT INTO souqak.memberships VALUES ($1,'sup-one',true,$2)", ["chat-" + name, permissions]);
  }
  await admin("INSERT INTO souqak.memberships VALUES ('chat-reader','sup-empty',true,$1), ('chat-reader','sup-blank',true,$1)", [held.reader]);
  const { actor, chats } = await addChats({ admin, database: db, world, readers: [{ accountId: "chat-reader" }, { accountId: "chat-colleague" }] });
  const reader = actor("chat-reader", "sup-one", held.reader);
  const unread = async who => Object.fromEntries((await good(listConversations(who))).conversations.map(({ id, unread }) => [id, unread]));

  await t.test("list, count and thread say the same", async () => {
    assert.deepEqual(await unread(reader), { [chats.three]: 3, [chats.one]: 1, [chats.none]: 0 });
    assert.deepEqual((await good(listConversations(reader))).counts, { all: 3, unread: 2, favorite: 0, messages: 4 });
    assert.deepEqual(await good(countUnread(reader)), { conversations: 2, messages: 4 });
    for (const [id, count] of [[chats.three, 3], [chats.one, 1], [chats.none, 0]]) assert.equal((await good(readConversation(reader, id))).conversation.unread, count);
    assert.deepEqual(await good(countUnread(reader)), { conversations: 2, messages: 4 }, "the server's reading alone marks nothing");
  });

  await t.test("a chat of another store, and one without this store, are in no list, count or thread", async () => {
    for (const id of [chats.otherStore, chats.noPart]) {
      await refused(readConversation(reader, id), "missing");
      await refused(markConversation(reader, id, { read: 1 }), "missing");
    }
    assert.deepEqual(await unread(actor("chat-reader", "sup-empty", held.reader)), { [chats.otherStore]: 1 });
    assert.deepEqual(await good(countUnread(actor("chat-reader", "sup-empty", held.reader))), { conversations: 1, messages: 1 });
    await refused(readConversation(actor("chat-reader", "sup-empty", held.reader), chats.three), "missing");
    assert.deepEqual((await good(listConversations(actor("chat-reader", "sup-blank", held.reader)))).counts, { all: 0, unread: 0, favorite: 0, messages: 0 });
    // A store in which the person does not work, whatever the app believes.
    for (const asked of [listConversations, countUnread]) await refused(asked(actor("chat-colleague", "sup-empty", held.reader)), "denied");
  });

  await t.test("the right to alerts opens nothing, even with a stored alert about the chat", async () => {
    // Nobody without the right is told, so the alert is written for them as if something had gone wrong before.
    assert.deepEqual(await admin("SELECT id FROM souqak.notifications WHERE person_id = 'chat-alerts' AND kind = 'supplier.message.new'"), []);
    const copied = await admin(`INSERT INTO souqak.notifications (person_id, merchant_id, permission, kind, subject_id, vals, step, caused_by, at)
      SELECT 'chat-alerts', merchant_id, 'supplier.quote.read', kind, subject_id, vals, step, caused_by, at FROM souqak.notifications
      WHERE person_id = 'chat-reader' AND merchant_id = 'sup-one' AND subject_id = $1 LIMIT 1 RETURNING id`, [chats.three]);
    assert.equal(copied.length, 1);
    // Once with the rights that the app knows, and once as if the app were wrong: the database refuses as well.
    for (const permissions of [held.alerts, held.reader]) {
      const alerts = actor("chat-alerts", "sup-one", permissions);
      for (const asked of [listConversations(alerts), countUnread(alerts), readConversation(alerts, chats.three), markConversation(alerts, chats.three, { read: 4 })]) await refused(asked, "denied");
    }
  });

  await t.test("reading counts for one person, and for list, count and thread alike", async () => {
    await good(markConversation(reader, chats.three, { read: 4 }));
    assert.deepEqual(await unread(reader), { [chats.three]: 0, [chats.one]: 1, [chats.none]: 0 });
    assert.deepEqual(await good(countUnread(reader)), { conversations: 1, messages: 1 });
    assert.equal((await good(readConversation(reader, chats.three))).conversation.unread, 0);
    assert.deepEqual((await good(listConversations(reader, { show: "unread" }))).conversations.map(({ id }) => id), [chats.one]);
    assert.deepEqual(await good(countUnread(actor("chat-colleague", "sup-one", held.colleague))), { conversations: 2, messages: 4 }, "not for a colleague");
  });

  await t.test("without the right everything closes at once", async () => {
    await admin("UPDATE souqak.memberships SET permissions = array_remove(permissions, $1) WHERE user_id = 'chat-reader' AND merchant_id = 'sup-one'", [read]);
    for (const asked of [listConversations(reader), countUnread(reader), readConversation(reader, chats.one)]) await refused(asked, "denied");
  });
});
