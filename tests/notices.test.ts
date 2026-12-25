import assert from "node:assert/strict";
import { test } from "node:test";
import { badge, countUnread, failedWords, markThrough, openNotice, own, placeOf, readNotices, whose, wordsOf, type Code, type Notice, type Send } from "../lib/notices.ts";

/** Answers once, and keeps what was asked. */
function server(status: number, body: unknown) {
  const asked: { address: string; init: RequestInit }[] = [];
  const send: Send = async (address, init) => { asked.push({ address, init }); return new Response(typeof body === "string" ? body : JSON.stringify(body), { status }); };
  return { asked, send };
}
const header = (init: RequestInit) => new Headers(init.headers).get("X-Souqak-Account");
const notice: Notice = { id: "invented-1", topic: "offers", important: false, titleAr: "", titleEn: "Invented title", textAr: "نص مختلق", textEn: "", at: "2026-12-25T10:00:00Z", read: false };

test("a private read says for which account it is, and a write is a POST with the same account", async () => {
  const read = server(200, { result: { items: [notice], next: null, unread: 1 } });
  const answer = await readNotices("offers", "invented-0", { account: "account-invented", send: read.send });
  assert.ok(answer.ok && answer.value.items.length === 1);
  assert.equal(read.asked[0]!.address, "/api/notifications?size=20&topic=offers&before=invented-0");
  assert.equal(header(read.asked[0]!.init), "account-invented");
  const write = server(200, { result: { marked: 1 } });
  assert.ok((await markThrough("all", "invented-1", { account: "account-invented", send: write.send })).ok);
  assert.equal(write.asked[0]!.init.method, "POST");
  assert.equal(header(write.asked[0]!.init), "account-invented");
  assert.deepEqual(JSON.parse(String(write.asked[0]!.init.body)), { through: "invented-1" });
});

test("a refusal keeps its reason, and an unknown one is not shown as something else", async () => {
  for (const [error, code] of [["other_account", "other_account"], ["signed_out", "signed_out"], ["invented", "unavailable"]]) {
    assert.deepEqual(await countUnread({ send: server(409, { error }).send }), { ok: false, code });
  }
});

test("a lost answer: a read failed, a write may have been saved", async () => {
  const gone: Send = async () => { throw Error("invented: no network"); };
  assert.deepEqual(await countUnread({ send: gone }), { ok: false, code: "unavailable" });
  assert.deepEqual(await own("/invented", () => true, { body: {}, send: gone }), { ok: false, code: "unconfirmed" });
});

test("a 200 that is not our answer is a failure", async () => {
  for (const body of ["<html>invented</html>", {}, { result: { items: [], next: null } }, { result: { items: "x", next: null, unread: 0 } }]) {
    assert.deepEqual(await readNotices("all", null, { send: server(200, body).send }), { ok: false, code: "unavailable" });
  }
});

test("the page's own account is used without asking, otherwise the signed-in one is asked for", async () => {
  const { asked, send } = server(200, { result: { accountId: "asked-invented" } });
  assert.deepEqual(await whose("page-invented", send), { ok: true, value: { accountId: "page-invented" } });
  assert.equal(asked.length, 0);
  assert.deepEqual(await whose(null, send), { ok: true, value: { accountId: "asked-invented" } });
});

test("a notice leads only to a page that exists, and its id cannot leave that address", async () => {
  assert.equal(placeOf({ type: "order", id: "a/../b" }), "/account/orders/a%2F..%2Fb");
  assert.equal(placeOf({ type: "review", id: "x" }), null);
  const { asked, send } = server(404, { error: "missing" });
  assert.deepEqual(await openNotice("a/b", { send }), { ok: false, code: "missing" });
  assert.equal(asked[0]!.address, "/api/notifications/a%2Fb");
});

test("words: one language is enough and is never mixed up, every failure has a sentence in both", () => {
  assert.deepEqual(wordsOf(notice, "ar"), { title: "Invented title", text: "نص مختلق" });
  for (const code of ["signed_out", "other_account", "denied", "missing", "unconfirmed", "unavailable"] as Code[]) {
    assert.match(failedWords(code, "ar"), /[\u0600-\u06ff]/);
    assert.doesNotMatch(failedWords(code, "en"), /[\u0600-\u06ff]/);
  }
  assert.deepEqual([badge(1), badge(99), badge(100)], ["1", "99", "99+"]);
});
