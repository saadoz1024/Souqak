// Messages on embedded PostgreSQL. Run with: node --test tests/messages.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import {
  countUnread, listConversations, lookUp, markConversation, readConversation, sendMessage, startConversation,
} from "../lib/server/messages.ts";
import { listNotices, openNotice, subjectChecks } from "../lib/server/notifications.ts";

const [read, send] = ["business.message.read", "business.message.send"];
const memberships = [
  ["amal", "shop-a", [read, send]], ["badr", "shop-a", [read, send]], ["viewer", "shop-a", [read]],
  ["packer", "shop-a", ["vendor.catalog.read"]], ["dana", "shop-b", [read, send]], ["faris", "mill", [read, send]],
];
const label = text => ({ ar: text, en: text });
const mill = {
  id: "north-mill", name: { ar: "مطحنة الشمال", en: "North Mill" }, city: label("Riyadh"), products: [],
  category: label("Flour"), rating: 4, minimumHalalas: 100,
};

test("messages between two sides about one subject", async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    CREATE ROLE migrator; CREATE ROLE sq_guest; CREATE ROLE sq_publish; CREATE ROLE sq_member;
    CREATE ROLE sq_shopper; CREATE ROLE sq_accounts; CREATE ROLE sq_app; CREATE ROLE app_login IN ROLE sq_app;
    GRANT sq_guest, sq_member, sq_shopper TO sq_app WITH INHERIT TRUE, SET FALSE;
    GRANT sq_publish TO migrator WITH INHERIT FALSE, SET TRUE;
    DO $$ BEGIN EXECUTE format('ALTER DATABASE %I OWNER TO migrator', current_database()); END $$;
    SET ROLE migrator`);
  const folder = new URL("../db/migrations/", import.meta.url);
  const migrations = (await readdir(folder)).filter(name => name.endsWith(".sql")).sort();
  for (const name of migrations) await db.exec(await readFile(new URL(name, folder), "utf8"));

  // What another piece adds in its own migration. 'sample' stands for an order, a quote or a request.
  await db.exec(`
    CREATE TABLE souqak.samples (id text PRIMARY KEY, customer text, store text, contact text DEFAULT 'open');
    CREATE FUNCTION messaging.sample_subject(ref text, person text, business text) RETURNS messaging.subject
    LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
      SELECT s.customer, NULL::text, s.store, s.contact, 'طلب ' || s.id, 'Order ' || s.id
      FROM souqak.samples s WHERE s.id = ref AND (s.customer = person OR s.store = business)
    $$;
    -- A piece with a mistake: it names two sides that did not ask.
    CREATE FUNCTION messaging.careless_subject(ref text, person text, business text) RETURNS messaging.subject
    LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
      SELECT 'noura', NULL::text, 'shop-a', 'open', NULL::text, NULL::text
    $$;
    REVOKE ALL ON FUNCTION messaging.sample_subject(text,text,text), messaging.careless_subject(text,text,text) FROM PUBLIC;
    RESET ROLE;
    INSERT INTO souqak.stores VALUES ('shop-a',true),('shop-b',true),('mill',true);
    INSERT INTO souqak.samples VALUES ('SQ-1','noura','shop-a'),('SQ-2','sami','shop-a')`);
  for (const name of ["noura", "sami", ...memberships.map(([person]) => person)])
    await db.query("INSERT INTO souqak.identities (user_id) VALUES ($1)", [name]);
  for (const row of memberships) await db.query("INSERT INTO souqak.memberships VALUES ($1,$2,true,$3)", row);
  for (const [slug, store, published, ar, en] of [
    ["cup", "shop-a", true, "كوب", "Cup"], ["lamp", "shop-a", true, "مصباح", "Lamp"],
    ["secret", "shop-a", false, "سر", "Secret"], ["plate", "shop-b", true, "صحن", "Plate"],
  ]) await db.query(`INSERT INTO souqak.products
      VALUES ($1,$2,$1,$3,$4,$5,'c','d','home','brand',100,100,4,$6,50)`, [slug, store, published, ar, en, `The ${store}`]);
  await db.query("INSERT INTO directory.profiles (merchant_id, kind, profile, active) VALUES ('mill','supplier',$1,true)",
    [mill]);
  // A new listing is hidden until somebody approves exactly what it says.
  await db.exec("UPDATE directory.profiles SET listed = true, approved_revision = revision");

  // What lib/server/db.ts does: one shared login, the person and business set for one transaction.
  async function as(name, business, sql, values) {
    await db.exec("SET SESSION AUTHORIZATION app_login");
    try {
      return await db.transaction(async tx => {
        await tx.query("SELECT set_config('souqak.person_id',$1,true), set_config('souqak.merchant_id',$2,true)",
          [name, business]);
        const { rows } = await tx.query(sql, values);
        return { rows, rowCount: rows.length };
      });
    } finally {
      await db.exec("SET SESSION AUTHORIZATION postgres");
    }
  }
  const person = name => ({ accountId: name, query: (sql, values) => as(name, "", sql, values) });
  // The server is told that everybody may do everything, so each refusal here comes from the database.
  const member = (name, business) => ({
    accountId: name, merchantId: business, query: (sql, values) => as(name, business, sql, values),
    memberships: [{ userId: name, merchantId: business, active: true, permissions: [read, send] }],
  });
  const dana = () => member("dana", "shop-b");
  const [noura, sami, amal, badr] = [person("noura"), person("sami"), member("amal", "shop-a"), member("badr", "shop-a")];

  const about = (kind, id, text) => ({ subject: { kind, id }, key: randomUUID(), text });
  const words = text => ({ key: randomUUID(), text });
  const good = async pending => {
    const result = await pending;
    assert.ok(result.ok, JSON.stringify(result));
    return result.value;
  };
  const refusal = async pending => {
    const result = await pending;
    assert.ok(!result.ok, "It was allowed");
    return result.code;
  };
  const count = async (table, where = "true") =>
    Number((await db.query(`SELECT count(*) FROM ${table} WHERE ${where}`)).rows[0].count);
  const unread = async who => (await good(countUnread(who))).messages;

  let cup;
  await t.test("a question about a product reaches the store, and the answer comes back", async () => {
    const asked = await good(startConversation(noura, about("product", "cup", "  هل يوجد لون أزرق؟\r\nشكرًا \n")));
    cup = asked.conversation;
    const { at } = asked.message;
    assert.match(at, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
    assert.deepEqual(asked, { conversation: cup, repeated: false,
      message: { number: 1, direction: "outgoing", text: "هل يوجد لون أزرق؟\nشكرًا", files: [], at } });

    const inbox = await good(listConversations(amal));
    assert.deepEqual(inbox, {
      conversations: [{
        id: cup, unread: 1, favorite: false,
        subject: { kind: "product", id: "cup", title: { ar: "كوب", en: "Cup" } },
        counterparty: { kind: "person", name: null },
        last: { text: "هل يوجد لون أزرق؟ شكرًا", files: 0, direction: "incoming", at },
      }],
      next: null, counts: { all: 1, unread: 1, favorite: 0, messages: 1 },
    });

    await good(sendMessage(amal, cup, words("نعم")));
    const page = await good(readConversation(noura, cup));
    assert.deepEqual(page.messages.map(m => [m.number, m.direction, m.text]),
      [[1, "outgoing", "هل يوجد لون أزرق؟\nشكرًا"], [2, "incoming", "نعم"]]);
    assert.deepEqual(page.conversation.counterparty, { kind: "business", name: label("The shop-a") });
    assert.equal(page.canSend, true);
    for (const id of ["noura", "amal"]) assert.ok(!JSON.stringify([inbox, page]).includes(id), "An account id is shown");
  });

  await t.test("a double click sends once, and a used key takes no other words", async () => {
    const first = about("product", "cup", "One lamp please");
    const started = await good(startConversation(sami, first));
    assert.deepEqual(await good(startConversation(sami, first)), { ...started, repeated: true });
    assert.equal(await refusal(startConversation(sami, { ...first, text: "Two" })), "conflict");

    const reply = words("Coming");
    const sent = await good(sendMessage(amal, started.conversation, reply));
    assert.deepEqual(await good(sendMessage(amal, started.conversation, reply)), { ...sent, repeated: true });
    assert.equal(await refusal(sendMessage(amal, started.conversation, { ...reply, text: "Later" })), "conflict");
    // The key belongs to one person: a colleague who happens to use the same one is not mixed up.
    assert.equal((await good(sendMessage(badr, started.conversation, reply))).message.number, 3);
    assert.equal(await count("messaging.messages", `conversation_id = '${started.conversation}'`), 3);

    // Another start about the same subject goes on in the same conversation.
    const again = await good(startConversation(sami, about("product", "cup", "And one cup")));
    assert.deepEqual([again.conversation, again.message.number], [started.conversation, 4]);
  });

  await t.test("each person has their own unread count, and reading never goes back", async () => {
    const { conversation } = await good(startConversation(noura, about("product", "lamp", "First")));
    const [amalBefore, badrBefore, nouraBefore] = [await unread(amal), await unread(badr), await unread(noura)];
    await good(sendMessage(noura, conversation, words("Second")));
    assert.deepEqual([await unread(amal), await unread(badr)], [amalBefore + 1, badrBefore + 1]);
    assert.equal(await unread(noura), nouraBefore, "Own words are not unread");

    await good(markConversation(amal, conversation, { read: 2 }));
    assert.deepEqual([await unread(amal), await unread(badr)], [amalBefore - 1, badrBefore + 1]);
    await good(markConversation(amal, conversation, { read: 1 }));
    assert.equal(await unread(amal), amalBefore - 1, "An old tab made a message unread again");

    await good(sendMessage(amal, conversation, words("Answer")));
    assert.equal(await unread(badr), badrBefore + 1, "The words of a colleague are not unread");
    assert.equal(await unread(noura), nouraBefore + 1);

    // A number from the future does not hide what comes next.
    await good(markConversation(noura, conversation, { read: 999 }));
    await good(sendMessage(amal, conversation, words("One more")));
    assert.equal(await unread(noura), nouraBefore + 1);
  });

  await t.test("favourites and the tabs of the list belong to one person", async () => {
    await good(markConversation(amal, cup, { favorite: true }));
    const shown = async (who, show) => (await good(listConversations(who, { show }))).conversations.map(c => c.id);
    assert.deepEqual(await shown(amal, "favorite"), [cup]);
    assert.deepEqual(await shown(badr, "favorite"), []);
    await good(markConversation(amal, cup, { read: 2 }));
    assert.equal((await good(listConversations(amal, { show: "favorite" }))).conversations[0].favorite, true);
    const { conversations, counts } = await good(listConversations(amal, { show: "unread" }));
    assert.ok(conversations.length > 0 && conversations.every(c => c.unread > 0 && c.id !== cup));
    assert.deepEqual(counts, { all: 3, unread: conversations.length, favorite: 1,
      messages: conversations.reduce((sum, c) => sum + c.unread, 0) });
    await good(markConversation(amal, cup, { favorite: false }));
    assert.deepEqual(await shown(amal, "favorite"), []);
  });

  await t.test("older messages come page by page, and polling misses nothing", async () => {
    const { conversation } = await good(startConversation(sami, about("product", "plate", "Message 1")));
    await db.exec(`
      INSERT INTO messaging.messages (conversation_id, number, by_asker, asked, sender, request_key, body)
      SELECT '${conversation}', n, true, n, 'sami', gen_random_uuid(), 'Message ' || n FROM generate_series(2, 120) n;
      UPDATE messaging.conversations SET last_number = 120, asked = 120 WHERE id = '${conversation}'`);
    const numbers = async asked => {
      const page = await good(readConversation(sami, conversation, asked));
      return [page.messages.map(m => m.number), page.more];
    };
    const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
    assert.deepEqual(await numbers({}), [range(71, 120), true]);
    assert.deepEqual(await numbers({ before: "71" }), [range(21, 70), true]);
    assert.deepEqual(await numbers({ before: "21" }), [range(1, 20), false]);
    assert.deepEqual(await numbers({ after: "120" }), [[], false]);
    await good(sendMessage(member("dana", "shop-b"), conversation, words("Answer")));
    assert.deepEqual(await numbers({ after: "120" }), [[121], false]);
    // A page that slept for long catches up in steps.
    assert.deepEqual(await numbers({ after: "0" }), [range(1, 50), true]);
    assert.deepEqual(await numbers({ after: "50" }), [range(51, 100), true]);
    assert.deepEqual(await numbers({ after: "100" }), [range(101, 121), false]);
    // Search in this chat.
    assert.deepEqual(await numbers({ find: "message 11" }), [[11, ...range(110, 119)], false]);
    assert.deepEqual(await numbers({ find: "message 11", before: "110" }), [[11], false]);
  });

  await t.test("the list comes page by page, the newest first", async () => {
    const people = Array.from({ length: 65 }, (_, i) => `buyer-${i}`);
    for (const name of people) {
      await db.query("INSERT INTO souqak.identities (user_id) VALUES ($1)", [name]);
      await good(startConversation(person(name), about("product", "plate", `From ${name}`)));
    }
    const dana = member("dana", "shop-b");
    const found = [];
    const sizes = [];
    let next;
    do {
      const page = await good(listConversations(dana, next ? { before: next } : {}));
      found.push(...page.conversations);
      sizes.push(page.conversations.length);
      ({ next } = page);
    } while (next);
    assert.deepEqual(sizes, [30, 30, 6]);
    assert.equal(new Set(found.map(c => c.id)).size, 66);
    assert.deepEqual(found.slice(0, 65).map(c => c.last.text), people.toReversed().map(name => `From ${name}`));
    // An answer brings an old conversation to the top.
    await good(sendMessage(dana, found[64].id, words("Hello")));
    assert.equal((await good(listConversations(dana))).conversations[0].id, found[64].id);
  });

  await t.test("equal timestamps keep every conversation on exactly one page", async () => {
    const { rows } = await db.query(`
      UPDATE messaging.conversations
      SET last_at = '2026-12-24 10:00:00.123456+00', search = 'equal time paging test'
      WHERE asker_person LIKE 'buyer-%'
      RETURNING id`);
    const expected = rows.map(({ id }) => id).sort().reverse();
    assert.equal(expected.length, 65);

    const dana = member("dana", "shop-b");
    const first = await good(listConversations(dana, { find: "equal time paging test" }));
    assert.equal(first.conversations.length, 30);
    assert.ok(first.next);
    const second = await good(listConversations(dana, { find: "equal time paging test", before: first.next }));
    assert.equal(second.conversations.length, 30);
    assert.ok(second.next);
    const third = await good(listConversations(dana, { find: "equal time paging test", before: second.next }));
    assert.deepEqual([first, second, third].flatMap(page => page.conversations.map(({ id }) => id)), expected);
    assert.equal(third.next, null);
  });

  await t.test("search finds names, titles and last messages, however they are typed", async () => {
    const { conversation } = await good(startConversation(amal, about("directory", "north-mill", "نُريد عيّنة من الدقيق")));
    const search = async (who, find) => (await good(listConversations(who, { find }))).conversations.map(c => c.id);
    for (const find of ["مطحنه", "الشمال", "NORTH mill", "عينة", "نريد  عينه"])
      assert.deepEqual(await search(amal, find), [conversation], find);
    assert.deepEqual(await search(noura, "كوب"), [cup]);
    assert.deepEqual(await search(amal, "%"), []);
    assert.equal((await good(listConversations(amal, { find: "nothing" }))).counts.all, 4, "The tabs keep their counts");
  });

  await t.test("nobody else finds, reads, answers or marks a conversation", async () => {
    const saved = [await count("messaging.messages"), await count("messaging.readers")];
    const outsiders = [
      [sami, "missing"], [member("dana", "shop-b"), "missing"], [member("faris", "mill"), "missing"],
      [person("amal"), "missing"], [member("packer", "shop-a"), "denied"], [member("dana", "shop-a"), "denied"],
      [member("noura", "shop-a"), "denied"], [person("nobody"), "denied"],
    ];
    for (const [who, answer] of outsiders) {
      const name = `${who.accountId} ${who.merchantId}`;
      assert.equal(await refusal(readConversation(who, cup)), answer, name);
      assert.equal(await refusal(sendMessage(who, cup, words("Let me in"))), answer, name);
      assert.equal(await refusal(markConversation(who, cup, { read: 1, favorite: true })), answer, name);
      if (answer === "denied") {
        assert.equal(await refusal(listConversations(who)), "denied", name);
        assert.equal(await refusal(countUnread(who)), "denied", name);
        assert.equal(await refusal(lookUp(who, { kind: "product", id: "cup" })), "denied", name);
        assert.equal(await refusal(startConversation(who, about("product", "cup", "Hi"))), "denied", name);
      } else assert.ok(!(await good(listConversations(who))).conversations.some(c => c.id === cup), name);
    }
    // Reading alone does not allow writing or typing.
    const viewer = member("viewer", "shop-a");
    assert.equal((await good(readConversation(viewer, cup))).canSend, false);
    assert.equal(await refusal(sendMessage(viewer, cup, words("Hi"))), "denied");
    assert.equal(await refusal(markConversation(viewer, cup, { typing: true })), "denied");
    assert.deepEqual([await count("messaging.messages"), await count("messaging.readers")], saved);
  });

  await t.test("the app reaches the tables and the inner functions only through the functions for the app", async () => {
    for (const table of ["conversations", "messages", "readers", "presence"])
      for (const sql of [`SELECT FROM messaging.${table}`, `DELETE FROM messaging.${table}`])
        await assert.rejects(as("amal", "shop-a", sql), /permission denied/, sql);
    const open = (await db.query(`SELECT p.proname AS name FROM pg_proc p
      WHERE p.pronamespace = 'messaging'::regnamespace AND has_function_privilege('app_login', p.oid, 'EXECUTE')
      ORDER BY 1`)).rows.map(row => row.name);
    // A new subject function that forgets its REVOKE is found here too.
    assert.deepEqual(open, ["count_unread", "list_conversations", "list_conversations", "look_up", "mark_conversation", "read_conversation",
      "send_message", "start_conversation"]);
    const overloads = (await db.query(`SELECT oidvectortypes(p.proargtypes) AS signature
      FROM pg_proc p WHERE p.pronamespace = 'messaging'::regnamespace AND p.proname = 'list_conversations'
        AND has_function_privilege('app_login', p.oid, 'EXECUTE')
      ORDER BY 1`)).rows.map(({ signature }) => signature);
    assert.deepEqual(overloads, ["text, text, bigint, integer", "text, text, bigint, uuid, integer"]);
  });

  await t.test("a person who loses access stops seeing everything at once", async () => {
    await good(readConversation(badr, cup));
    const change = (sql, values) => db.query(`UPDATE souqak.memberships SET ${sql} WHERE user_id = 'badr'`, values);
    for (const [take, back] of [
      ["permissions = '{business.message.send}'", "permissions = '{business.message.read,business.message.send}'"],
      ["active = false", "active = true"],
    ]) {
      await change(take);
      for (const attempt of [readConversation(badr, cup, { after: "2" }), listConversations(badr), countUnread(badr),
        lookUp(badr, { kind: "sample", id: "SQ-1" }), markConversation(badr, cup, { read: 2 })])
        assert.equal(await refusal(attempt), "denied", take);
      await change(back);
      await good(readConversation(badr, cup));
    }
    // A closed business reads its past and writes nothing. Nobody writes to it.
    await db.exec("UPDATE souqak.stores SET active = false WHERE id = 'shop-a'");
    assert.equal((await good(readConversation(amal, cup))).messages.length, 2);
    assert.equal(await refusal(sendMessage(amal, cup, words("Hi"))), "denied");
    assert.equal((await good(readConversation(noura, cup))).canSend, false);
    assert.equal(await refusal(sendMessage(noura, cup, words("Hi"))), "closed");
    await db.exec("UPDATE souqak.stores SET active = true WHERE id = 'shop-a'");
    await good(sendMessage(noura, cup, words("Hi")));
  });

  await t.test("a subject decides who may start, go on or only read", async () => {
    const before = await count("messaging.conversations");
    for (const [who, kind, id] of [
      // A draft looks like nothing, for everybody.
      [noura, "product", "secret"], [noura, "product", "none"], [amal, "product", "plate"],
      // Only the two sides of a record.
      [noura, "sample", "SQ-2"], [member("dana", "shop-b"), "sample", "SQ-1"], [person("amal"), "sample", "SQ-1"],
      // Not to oneself, not as a shopper, not to a store that sells nothing.
      [member("faris", "mill"), "directory", "north-mill"], [noura, "directory", "north-mill"], [noura, "store", "mill"],
      // A kind that no piece has added, and one that names strangers.
      [noura, "unknown", "1"], [sami, "careless", "1"], [member("dana", "shop-b"), "careless", "1"],
    ]) {
      const name = `${who.accountId} ${kind} ${id}`;
      assert.equal(await refusal(startConversation(who, about(kind, id, "Hi"))), "missing", name);
      assert.equal(await refusal(lookUp(who, { kind, id })), "missing", name);
    }
    assert.equal(await count("messaging.conversations"), before);

    // A store may write first about a record with its customer, who answers in the same conversation.
    const { conversation } = await good(startConversation(amal, about("sample", "SQ-1", "Your order is ready")));
    assert.equal(await unread(noura) > 0, true);
    assert.equal((await good(startConversation(noura, about("sample", "SQ-1", "Thank you")))).conversation, conversation);
    const contact = value => db.query("UPDATE souqak.samples SET contact = $1 WHERE id = 'SQ-1'", [value]);
    await contact("reply");
    await good(sendMessage(noura, conversation, words("Still here")));
    await good(startConversation(amal, about("sample", "SQ-1", "Me too")));
    await contact("closed");
    for (const who of [noura, amal]) {
      assert.equal(await refusal(sendMessage(who, conversation, words("Hi"))), "closed");
      assert.equal(await refusal(startConversation(who, about("sample", "SQ-1", "Hi"))), "closed");
      const page = await good(readConversation(who, conversation));
      assert.deepEqual([page.canSend, page.messages.length], [false, 4]);
    }
    // A record that moves to another store takes nothing along and shows nothing to the new one.
    await db.exec("UPDATE souqak.samples SET contact = 'open', store = 'shop-b' WHERE id = 'SQ-1'");
    assert.equal(await refusal(sendMessage(amal, conversation, words("Hi"))), "closed");
    assert.equal(await refusal(readConversation(member("dana", "shop-b"), conversation)), "missing");
  });

  await t.test("a product or listing that is taken back closes the door at once", async () => {
    await db.exec("UPDATE souqak.products SET published = false WHERE slug = 'lamp'");
    const { conversations } = await good(listConversations(noura));
    const lamp = conversations.find(c => c.subject.id === "lamp").id;
    await good(sendMessage(noura, lamp, words("Is it gone?")));
    assert.equal(await refusal(startConversation(sami, about("product", "lamp", "Hi"))), "missing");
    assert.deepEqual((await good(lookUp(noura, { kind: "product", id: "lamp" }))).conversation, lamp);

    const faris = member("faris", "mill");
    const { conversations: [asked] } = await good(listConversations(faris));
    assert.deepEqual(asked.counterparty, { kind: "business", name: label("The shop-a") });
    await good(sendMessage(faris, asked.id, words("بكل سرور")));
    await db.exec("UPDATE directory.profiles SET listed = false, approved_revision = NULL");
    assert.equal(await refusal(sendMessage(amal, asked.id, words("Hi"))), "closed");
    assert.equal(await refusal(sendMessage(faris, asked.id, words("Hi"))), "closed");
    assert.equal((await good(readConversation(amal, asked.id))).messages.length, 2);
  });

  await t.test("a button that opens a chat learns the other side first", async () => {
    assert.deepEqual(await good(lookUp(noura, { kind: "store", id: "shop-b" })), {
      conversation: null, canSend: true, subject: { kind: "store", id: "shop-b", title: null },
      counterparty: { kind: "business", name: label("The shop-b") },
    });
    const { conversation } = await good(startConversation(noura, about("store", "shop-b", "Where are you?")));
    assert.equal((await good(lookUp(noura, { kind: "store", id: "shop-b" }))).conversation, conversation);
    assert.deepEqual(await good(lookUp(amal, { kind: "sample", id: "SQ-2" })), {
      conversation: null, canSend: true, counterparty: { kind: "person", name: null },
      subject: { kind: "sample", id: "SQ-2", title: { ar: "طلب SQ-2", en: "Order SQ-2" } },
    });
    assert.equal((await good(lookUp(member("viewer", "shop-a"), { kind: "sample", id: "SQ-2" }))).canSend, false);
  });

  await t.test("the other side is seen here and typing, for a short time", async () => {
    const seen = async () => {
      const { online, typing } = await good(readConversation(noura, cup));
      return [online, typing];
    };
    const wait = seconds => db.exec(`UPDATE messaging.presence SET seen_at = seen_at - interval '${seconds} seconds';
      UPDATE messaging.readers SET typing_at = typing_at - interval '${seconds} seconds'`);
    await wait(60);
    assert.deepEqual(await seen(), [false, false]);
    await good(countUnread(badr));
    await good(markConversation(badr, cup, { typing: true }));
    assert.deepEqual(await seen(), [true, true]);
    await good(markConversation(badr, cup, { read: 1 }));
    assert.deepEqual(await seen(), [true, true], "Another mark does not stop the typing");
    await wait(10);
    assert.deepEqual(await seen(), [true, false]);
    await good(markConversation(badr, cup, { typing: true }));
    await good(sendMessage(badr, cup, words("Done")));
    assert.deepEqual(await seen(), [true, false], "A sent message ends the typing");
    // Somebody who works for the store and shops for themselves is not the store.
    await wait(60);
    await good(countUnread(person("badr")));
    assert.deepEqual(await seen(), [false, false]);
    assert.equal((await good(readConversation(amal, cup))).online, true, "Noura has just looked");
  });

  await t.test("the other side is told once about each new message", async () => {
    const told = async () => (await db.query(`SELECT person_id, merchant_id, kind, subject_id, step
      FROM souqak.notifications WHERE kind LIKE '%.message.new' ORDER BY person_id`)).rows;
    await db.exec("DELETE FROM souqak.simulated_outbox; DELETE FROM souqak.notifications");
    const input = words("Is it blue?");
    const { message } = await good(sendMessage(noura, cup, input));
    await good(sendMessage(noura, cup, input));
    // Everybody at the store who may read, and nobody else.
    assert.deepEqual(await told(), ["amal", "badr", "viewer"].map(person_id =>
      ({ person_id, merchant_id: "shop-a", kind: "vendor.message.new", subject_id: cup, step: String(message.number) })));
    await db.exec("DELETE FROM souqak.simulated_outbox; DELETE FROM souqak.notifications");
    const answer = await good(sendMessage(amal, cup, words("Yes")));
    assert.deepEqual(await told(), [{ person_id: "noura", merchant_id: null, kind: "shop.message.new",
      subject_id: cup, step: String(answer.message.number) }]);
    // The notice leads to the conversation, for the two sides only.
    const [notice] = (await good(listNotices(noura))).items;
    assert.deepEqual(await good(openNotice(noura, notice.id)), { type: "conversation", id: cup });
    const sees = who => subjectChecks.conversation(who, cup);
    assert.deepEqual([await sees(amal), await sees(sami), await sees(member("dana", "shop-b")), await sees(person("amal"))],
      [true, false, false, false]);
  });

  await t.test("a store goes by its approved name, and its id is never shown as one", async () => {
    const name = async () => (await good(readConversation(noura, cup))).conversation.counterparty.name;
    await db.exec("UPDATE souqak.stores SET label = 'Approved name' WHERE id = 'shop-a'");
    assert.deepEqual(await name(), label("Approved name"));
    await db.exec("UPDATE souqak.stores SET label = NULL WHERE id = 'shop-a'; UPDATE souqak.products SET published = false WHERE merchant_id = 'shop-a'");
    assert.equal(await name(), null);
    await db.exec("UPDATE souqak.products SET published = true WHERE merchant_id = 'shop-a' AND id <> 'secret'");
    assert.deepEqual(await name(), label("The shop-a"));
  });

  await t.test("a store that does not sell to the public is not reached by shoppers", async () => {
    // A supplier shows its products to traders, never to shoppers.
    await db.exec(`INSERT INTO souqak.stores (id, active, kind) VALUES ('maker', true, 'supplier');
      INSERT INTO souqak.products VALUES ('drum','maker','drum',true,'برميل','Drum','c','d','home','brand',100,100,4,'The maker',50)`);
    for (const [kind, id] of [["store", "maker"], ["product", "drum"]]) {
      assert.equal(await refusal(lookUp(sami, { kind, id })), "missing");
      assert.equal(await refusal(startConversation(sami, about(kind, id, "Hi"))), "missing");
    }
  });

  await t.test("a supplier and one factory write about their manufacturing request", async () => {
    await db.exec(`INSERT INTO souqak.stores (id, active, kind) VALUES ('trader', true, 'supplier'), ('plant', true, 'factory'), ('rival', true, 'factory');
      INSERT INTO souqak.identities (user_id) VALUES ('tariq'), ('fadi'), ('rami');
      INSERT INTO souqak.memberships VALUES ('tariq','trader',true,'{business.message.read,business.message.send}'),
        ('fadi','plant',true,'{business.message.read,business.message.send}'), ('rami','rival',true,'{business.message.read,business.message.send}')`);
    const { rows: [request] } = await db.query(`INSERT INTO manufacturing.requests (merchant_id, status, sent_at, factories, category, product_type, quantity, packaging, speed)
      VALUES ('trader','sent',now(),'{plant}',$1,$1,100,'none','fast') RETURNING id`, [label("Shirt")]);
    const copy = async factory => (await db.query(
      "INSERT INTO manufacturing.offers (request_id, factory_id, factory) VALUES ($1,$2,'{}') RETURNING id", [request.id, factory])).rows[0].id;
    const [id, other] = [await copy("plant"), await copy("rival")];
    const [tariq, fadi, rami] = [member("tariq", "trader"), member("fadi", "plant"), member("rami", "rival")];
    const subject = { kind: "manufacturing", id };
    assert.equal(await refusal(startConversation(fadi, about("manufacturing", id, "Hello"))), "missing", "The supplier did not show its name");
    assert.equal(await refusal(lookUp(fadi, subject)), "missing");
    const { conversation } = await good(startConversation(tariq, about("manufacturing", id, "Which fabric?")));
    await good(sendMessage(fadi, conversation, words("Cotton")));
    assert.equal(await refusal(readConversation(rami, conversation)), "missing");
    for (const stranger of [rami, dana()]) assert.equal(await refusal(lookUp(stranger, subject)), "missing");
    await db.query("UPDATE manufacturing.requests SET requester = '{}' WHERE id = $1", [request.id]);
    await good(startConversation(rami, about("manufacturing", other, "We can do it")));
    await db.query("UPDATE manufacturing.offers SET status = 'closed' WHERE id = $1", [id]);
    assert.equal(await refusal(sendMessage(fadi, conversation, words("Still there?"))), "closed");
    assert.equal((await good(readConversation(tariq, conversation))).messages.length, 2, "Both may still read");
  });

  await t.test("nothing stays behind when a step fails", async () => {
    const state = async () => JSON.stringify([
      (await db.query("SELECT * FROM messaging.conversations ORDER BY id")).rows, await count("messaging.messages"),
    ]);
    const before = await state();
    // Breaks the very last write of a message, after the conversation and the message are there.
    await db.exec(`CREATE FUNCTION souqak.fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE 'stop'; END $$;
      CREATE TRIGGER fail BEFORE UPDATE ON messaging.conversations FOR EACH ROW EXECUTE FUNCTION souqak.fail()`);
    const first = about("store", "shop-a", "Hello");
    assert.equal(await refusal(startConversation(sami, first)), "unavailable");
    assert.equal(await refusal(sendMessage(noura, cup, words("Hello"))), "unavailable");
    assert.equal(await state(), before);
    await db.exec("DROP TRIGGER fail ON messaging.conversations; DROP FUNCTION souqak.fail()");
    assert.equal((await good(startConversation(sami, first))).message.number, 1, "The same key works after the failure");
  });

  await t.test("a file goes with one message and opens for its two sides only", async () => {
    const draft = async owner => {
      const id = `f-${randomUUID()}`;
      await db.query(`INSERT INTO souqak.files (id, person_id, purpose, name, media_type, bytes, sha256, storage_key,
          uploaded_by, upload_key)
        VALUES ($1,$2,'message-attachment','عرض السعر.pdf','application/pdf',2048,repeat('a',64),gen_random_uuid(),$2,
          gen_random_uuid())`, [id, owner]);
      return id;
    };
    const answer = async (name, business, sql, values) =>
      (await as(name, business, `SELECT souqak.${sql} AS answer`, values)).rows[0].answer;
    // Seen: the name and the state of the scan. The content waits for a clean scan.
    const sees = async (name, business, id) => {
      const opened = await answer(name, business, "open_file($1)", [id]);
      assert.ok(!("storageKey" in opened), "The content is offered before the scan");
      return opened.outcome !== "missing";
    };
    const [mine, second, stranger] = [await draft("noura"), await draft("noura"), await draft("sami")];
    assert.deepEqual([await sees("noura", "", mine), await sees("amal", "shop-a", mine)], [true, false], "A draft is private");

    const conversations = await count("messaging.conversations");
    for (const files of [[stranger], [mine, stranger], [`f-${randomUUID()}`]])
      assert.deepEqual(await startConversation(noura, { ...about("store", "shop-a", "Look"), files }),
        { ok: false, code: "invalid", errors: { files: "missing" } });
    assert.equal(await count("messaging.conversations"), conversations, "A refused file leaves no empty conversation");

    const input = { ...about("store", "shop-a", ""), files: [second, mine] };
    const sent = await good(startConversation(noura, input));
    assert.deepEqual(sent.message.files.map(file => [file.id, file.name, file.bytes, file.scan]),
      [second, mine].map(id => [id, "عرض السعر.pdf", 2048, "waiting"]));
    assert.equal((await good(startConversation(noura, input))).repeated, true);
    assert.deepEqual((await good(listConversations(amal))).conversations[0].last,
      { text: "", files: 2, direction: "incoming", at: sent.message.at });

    for (const [name, business, expected] of [["noura", "", true], ["amal", "shop-a", true], ["viewer", "shop-a", true],
      ["sami", "", false], ["amal", "", false], ["dana", "shop-b", false], ["packer", "shop-a", false]])
      assert.equal(await sees(name, business, mine), expected, `${name} ${business}`);
    // Sent is sent: not into a second message, and not taken back.
    assert.equal((await sendMessage(noura, cup, { ...words("Again"), files: [mine] })).errors?.files, "missing");
    assert.notEqual((await answer("noura", "", "delete_file($1,2)", [mine])).outcome, "ok");
    assert.equal((await good(readConversation(amal, sent.conversation))).messages[0].files.length, 2);
    // The record can come from a request, in any form.
    for (const record of ["not-a-message", `${randomUUID()}-1`])
      assert.notEqual((await answer("noura", "", "read_files(NULL,'message-attachment',$1)", [record])).outcome, "ok");
  });
});
