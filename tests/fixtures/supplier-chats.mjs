// Invented chats of a supplier's store, for the tests and the screen check. They join the people of supplier-people.mjs.
// Every message is written by the app's own functions, about real quotes and a real listing in the directory.
import { randomUUID } from "node:crypto";
import { markConversation, sendMessage, startConversation } from "../../lib/server/messages.ts";

export const read = "business.message.read", send = "business.message.send";
const good = result => { if (!result.ok) throw Error("Test chat: " + JSON.stringify(result)); return result.value; };

/** First of all, so that people can work there. */
export const addStores = admin =>
  admin("INSERT INTO souqak.stores (id, active, kind, label) VALUES ('sup-blank',true,'supplier','مورد بلا رسائل'), ('mill',true,'supplier','مورد آخر')");

/** `sup-one` has three chats: with 3, 1 and 0 unread messages for each of `readers`. `sup-empty` has one with trader-4, and
 * trader-5 has one with `mill`, a supplier where none of these people works. `sup-blank` has none. */
export async function addChats({ admin, database, world, readers }) {
  const actor = (accountId, merchantId, permissions = [read, send]) => ({ accountId, merchantId,
    memberships: [{ userId: accountId, merchantId, active: true, permissions }],
    query: (sql, values) => database.query({ personId: accountId, businessId: merchantId }, sql, values) });
  const trader = world.people.trader.accountId, seller = world.people.supplier.accountId;
  await admin("UPDATE souqak.memberships SET permissions = permissions || $2::text[] WHERE user_id = ANY($1)", [[trader, seller], [read, send]]);
  for (const [store, kind, id] of [["sup-empty", "supplier", "new-supply"], ["mill", "supplier", "test-mill"]]) {
    await admin("INSERT INTO directory.profiles (merchant_id, kind, profile, active) VALUES ($1,$2,$3,true)", [store, kind, JSON.stringify({ id,
      name: { ar: "جهة تجريبية " + id, en: "Test " + id }, city: { ar: "جدة", en: "Jeddah" }, category: { ar: "أثاث", en: "Furniture" }, products: [], rating: 4, minimumHalalas: 0 })]);
    await admin("UPDATE directory.profiles SET listed = true, approved_revision = revision WHERE merchant_id = $1", [store]);
  }
  const start = async (n, subject, text) => good(await startConversation(actor(trader, `trader-${n}`), { subject, key: randomUUID(), text })).conversation;
  const say = async (who, chat, text) => good(await sendMessage(who, chat, { key: randomUUID(), text }));
  const about = async n => ({ kind: "quote", id: await world.quote("requested", n - 1) });

  // The oldest first, so that the list is in the order three, one, none.
  const none = await start(3, await about(3), "شكرًا، وصلت الكمية كاملة.");
  const one = await start(2, await about(2), "Can the delivery be split into two dates?");
  const three = await start(1, await about(1), "السلام عليكم، نحتاج 12 كرسيًا.");
  await say(actor(trader, "trader-1"), three, "هل السعر شامل الضريبة؟");
  await say(actor(seller, "sup-one"), three, "وعليكم السلام، استلمنا طلبك.");
  await say(actor(trader, "trader-1"), three, "Great, waiting for the offer.");
  const otherStore = await start(4, { kind: "directory", id: "new-supply" }, "SECRET-OTHER-STORE");
  const noPart = await start(5, { kind: "directory", id: "test-mill" }, "SECRET-NO-PART");
  for (const { accountId } of readers) good(await markConversation(actor(accountId, "sup-one"), none, { read: 1 }));
  return { actor, trader, seller, say, chats: { three, one, none, otherStore, noPart } };
}
