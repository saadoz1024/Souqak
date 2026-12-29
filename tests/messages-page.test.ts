// The chats (V036, S008, I006) without a browser: the address, the calls, the files and the words.
import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  chatAddress, dropFile, fileAddress, fileWords, filesWords, isPicture, isWaiting, lastWords, listChats, lookUpChat, markChat, merge, misfit, nameOf,
  problemWords, readAddress, readChat, readFileRules, renew, scanWords, sendLetter, sizeWords, subjectWords, timeWords, touch, unreadWords, uploadFile,
  type FileProblem, type Limits, type Problem,
} from "../lib/messages.ts";
import type { Conversation, List, Message } from "../lib/server/messages.ts";
import { openVendorChats, readChats } from "../lib/server/messages-page.ts";
import { component } from "./fixtures/draw.ts";

const arabic = /[\u0600-\u06ff]/;
const desk = { account: "person-1", business: "rose-store" };
const at = "2026-12-25T07:32:00.000Z";

const chat = (id: string, more: Partial<Conversation> = {}): Conversation => ({ id, subject: { kind: "quote", id: "q-1", title: null }, counterparty: { kind: "business", name: { ar: "مصنع النور", en: null } },
  unread: 0, favorite: false, last: { text: "Hello", files: 0, direction: "incoming", at }, ...more });
const file = (more = {}) => ({ id: "f-1", name: "Offer.pdf", mediaType: "application/pdf", bytes: 2_516_582, scan: "clean", revision: "1", ...more });
const message = (number: number, more: Partial<Message> = {}): Message => ({ number, direction: "outgoing", text: "Text " + number, files: [], at, ...more });
const opened = { conversation: chat("c-1"), messages: [message(1)], more: false, canSend: true, online: false, typing: false };

/** A server that gives one answer and remembers what it was asked. */
function server(body: unknown, status = 200) {
  const asked: { path: string; query: Record<string, string>; method: string; headers: Record<string, string>; body: unknown }[] = [];
  const send = async (address: string, init: RequestInit = {}) => {
    const url = new URL(address, "https://souqak.test");
    asked.push({ path: url.pathname, query: Object.fromEntries(url.searchParams), method: init.method ?? "GET", headers: init.headers as Record<string, string>,
      body: typeof init.body === "string" ? JSON.parse(init.body) : init.body });
    return typeof body === "string" ? new Response(body, { status }) : Response.json(body, { status });
  };
  return { send, asked };
}
const broken = async () => { throw new TypeError("no network"); };

test("the address says which chat is open, and the same page always has the same address", () => {
  const read = (query: string) => readAddress(new URLSearchParams(query));
  assert.deepEqual(read(""), { show: "all", find: "", chat: "", about: null });
  assert.deepEqual(read("show=unread&find=cup&chat=c-1"), { show: "unread", find: "cup", chat: "c-1", about: null });
  assert.equal(read("show=deleted").show, "all", "a wrong list is the whole list");
  assert.equal(read("find=" + "a".repeat(300)).find.length, 100);
  assert.equal(read("find=" + encodeURIComponent("a\n" + "b".repeat(97) + "😀")).find, "a " + "b".repeat(97), "nothing that the server refuses, such as half a sign");
  assert.equal(read("chat=" + encodeURIComponent("../orders/1?x=")).chat, "", "no address can send the calls somewhere else");
  assert.deepEqual(read("about=quote&id=q-1").about, { kind: "quote", id: "q-1" });
  assert.equal(read("about=quote").about, null, "half a subject is none");

  const write = (query: string, change = {}) => chatAddress("/vendor/conversations", "rose-store", read(query), change);
  assert.equal(write(""), "/vendor/conversations?store=rose-store");
  assert.equal(write("chat=c-1&find=a+b&show=favorite"), "/vendor/conversations?store=rose-store&show=favorite&find=a+b&chat=c-1");
  assert.equal(write("about=quote&id=q-1"), "/vendor/conversations?store=rose-store&about=quote&id=q-1");
  assert.equal(write("about=quote&id=q-1", { chat: "c-2" }), "/vendor/conversations?store=rose-store&chat=c-2", "the chat it became stands in the address, not the subject");
  assert.equal(write("show=unread&chat=c-1", { chat: "", show: "all" }), "/vendor/conversations?store=rose-store");
});

test("every call says for which account and which business it is", async () => {
  const lists = server({ result: { conversations: [chat("c-1")], next: null, counts: { all: 1, unread: 0, favorite: 0, messages: 0 } } });
  assert.equal((await listChats(desk, { show: "unread", find: "", before: "b-1" }, lists.send)).value?.conversations.length, 1);
  const pages = server({ result: opened });
  await readChat(desk, "c-1", {}, pages.send);
  await readChat(desk, "c-1", { before: 51 }, pages.send);
  await readChat(desk, "c-1", { after: 0 }, pages.send);
  await readChat(desk, "c-1", { find: "cup" }, pages.send);
  const marks = server({ result: {} });
  assert.ok((await markChat(desk, "c-1", { read: 7 }, marks.send)).value);
  const subjects = server({ result: { conversation: null, subject: { kind: "quote", id: "q-1", title: null }, counterparty: { kind: "business", name: null }, canSend: true } });
  assert.equal((await lookUpChat(desk, { kind: "quote", id: "q-1" }, subjects.send)).value?.canSend, true);

  assert.deepEqual(lists.asked.map(({ path, query }) => [path, query]), [["/api/messages", { business: "rose-store", show: "unread", before: "b-1" }]], "nothing empty is sent");
  assert.deepEqual(pages.asked.map(({ path, query }) => [path, query]), [
    ["/api/messages/c-1", { business: "rose-store" }], ["/api/messages/c-1", { business: "rose-store", before: "51" }],
    ["/api/messages/c-1", { business: "rose-store", after: "0" }], ["/api/messages/c-1", { business: "rose-store", find: "cup" }]]);
  assert.deepEqual([marks.asked[0].method, marks.asked[0].path, marks.asked[0].body], ["PATCH", "/api/messages/c-1", { read: 7 }]);
  assert.deepEqual(subjects.asked[0].query, { business: "rose-store", kind: "quote", id: "q-1" });
  for (const { headers } of [...lists.asked, ...pages.asked, ...marks.asked, ...subjects.asked]) assert.equal(headers["X-Souqak-Account"], "person-1");
});

test("a message is sent with its own key, into a chat or about a subject", async () => {
  const sent = server({ result: { conversation: "c-1", message: message(2), repeated: false } });
  const letter = { key: "k-1", text: "Hello", files: ["f-1"] };
  assert.equal((await sendLetter(desk, { chat: "c-1" }, letter, sent.send)).value?.message.number, 2);
  // What else the page knows about the subject is not for the server.
  await sendLetter(desk, { about: { kind: "quote", id: "q-1", title: "Cups" } as never }, letter, sent.send);
  assert.deepEqual(sent.asked.map(({ method, path, query, body }) => [method, path, query, body]), [
    ["POST", "/api/messages/c-1", { business: "rose-store" }, letter],
    ["POST", "/api/messages", { business: "rose-store" }, { ...letter, subject: { kind: "quote", id: "q-1" } }]]);
  assert.equal(sent.asked[0].headers["Content-Type"], "application/json");
});

test("only our own server's answer counts, and a lost answer is not called a failure", async () => {
  const letter = { key: "k-1", text: "Hello", files: [] };
  const problem = async (body: unknown, status: number) => (await sendLetter(desk, { chat: "c-1" }, letter, server(body, status).send)).problem;
  assert.equal((await sendLetter(desk, { chat: "c-1" }, letter, broken)).problem, "lost");
  assert.equal(await problem("<p>Sign in to the hotel</p>", 200), "lost");
  assert.equal(await problem({ hello: "from somebody else" }, 200), "lost");
  assert.equal(await problem("Bad gateway", 502), "lost");
  assert.equal(await problem({ error: "unconfirmed" }, 503), "lost", "our server itself does not know");
  assert.equal(await problem({ error: "unavailable" }, 503), "failed", "our server says that nothing was saved");
  assert.equal(await problem({ error: "rate_limited" }, 429), "failed");
  for (const code of ["messages_closed", "signed_out", "other_account", "denied", "missing", "closed", "conflict", "invalid"]) assert.equal(await problem({ error: code }, 409), code);
  assert.deepEqual(await sendLetter(desk, { chat: "c-1" }, letter, server({ error: "invalid", fields: { text: "too_long" } }, 422).send), { problem: "invalid", fields: { text: "too_long" } });

  // Nothing is lost when something was only read.
  assert.equal((await readChat(desk, "c-1", {}, broken)).problem, "failed");
  assert.equal((await listChats(desk, { show: "all", find: "" }, server("<p></p>").send)).problem, "failed");
  assert.equal((await listChats(desk, { show: "all", find: "" }, server({ result: {} }).send)).problem, "failed");
});

const limits: Limits = { mediaTypes: ["application/pdf", "image/jpeg", "image/png", "image/gif"], maxBytes: 10_485_760, maxFiles: 10 };

test("a file is looked at first, then sent once with its name and its key", async () => {
  const fits = (type: string, size: number) => misfit({ type, size }, limits);
  assert.deepEqual([fits("application/pdf", 10_485_760), fits("application/pdf", 10_485_761), fits("application/zip", 5), fits("image/png", 0), fits("", 5)],
    [null, "too_large", "wrong_type", "empty", null], "a file without a type is left to the server");

  const saved = server({ result: file() }, 201);
  const pdf = new File(["%PDF-"], "عرض السعر.pdf", { type: "application/pdf" });
  assert.deepEqual(await uploadFile(desk, "k-2", pdf, saved.send), { file: file() });
  const [{ path, query, method, headers, body }] = saved.asked;
  assert.deepEqual([method, path, query, body], ["POST", "/api/files/mine/message-attachment", { as: "rose-store" }, pdf]);
  assert.deepEqual([headers["Content-Type"], headers["X-File-Name"], headers["X-Upload-Key"], headers["X-Souqak-Account"]],
    ["application/pdf", encodeURIComponent("عرض السعر.pdf"), "k-2", "person-1"]);

  const problem = async (answer: unknown, status: number) => await uploadFile(desk, "k-2", pdf, server(answer, status).send);
  assert.deepEqual(await uploadFile(desk, "k-2", pdf, broken), { problem: "failed" });
  assert.deepEqual(await problem({ error: "invalid", fields: { file: "wrong_type" } }, 422), { problem: "wrong_type" });
  assert.deepEqual(await problem({ error: "full" }, 409), { problem: "full" });
  assert.deepEqual(await problem({ error: "closed" }, 503), { problem: "closed" });
  assert.deepEqual(await problem({ error: "something new" }, 500), { problem: "failed" });

  const gone = server({ result: {} });
  await dropFile(desk, { id: "f-1", revision: "3" }, gone.send);
  assert.deepEqual([gone.asked[0].method, gone.asked[0].path, gone.asked[0].query], ["DELETE", "/api/files/f-1", { as: "rose-store", revision: "3" }]);
  assert.equal(fileAddress(desk, { id: "f-1" }), "/api/files/f-1?as=rose-store");
  assert.deepEqual((await readFileRules(desk, server({ result: { open: false, limits } }).send)).value, { open: false, limits });
  assert.equal((await readFileRules(desk, server({ result: { open: true } }).send)).problem, "failed");
  assert.ok(isPicture({ mediaType: "image/png" }) && !isPicture({ mediaType: "application/pdf" }));
});

test("what comes in later joins what is known", () => {
  const waiting = message(2, { files: [file({ scan: "waiting" })] }), clean = message(2, { files: [file()] });
  const all = merge([message(1), waiting], [message(4), clean, message(3)]);
  assert.deepEqual(all.map(({ number }) => number), [1, 2, 3, 4]);
  assert.equal(all[1], clean, "the newer answer about a file wins");
  assert.ok(isWaiting(waiting) && !isWaiting(clean) && !isWaiting(message(1)));

  const list = [chat("a"), chat("b"), chat("c")], later = { ...chat("b").last, at: "2026-12-25T08:00:00.000Z" };
  assert.deepEqual(touch(list, chat("b", { last: later })).map(({ id }) => id), ["b", "a", "c"], "something new was said: it moves up");
  const starred = touch(list, chat("b", { favorite: true }));
  assert.deepEqual(starred.map(({ id, favorite }) => [id, favorite]), [["a", false], ["b", true], ["c", false]], "a star does not move it");
  assert.deepEqual(touch(list, chat("d")).map(({ id }) => id), ["d", "a", "b", "c"]);
});

test("the list read again keeps the older chats that were loaded, and the one that is open", () => {
  const one = (id: string, minute: number) => chat(id, { last: { text: id, files: 0, direction: "incoming", at: `2026-12-25T07:${minute}:00Z` } });
  const list = (conversations: Conversation[], next: string | null): List => ({ conversations, next, counts: { all: 9, unread: 0, favorite: 0, messages: 0 } });
  const seen = (known: List, fresh: List, open = "") => { const { conversations, next } = renew(known, fresh, open); return conversations.map(({ id }) => id).join("") + (next ?? ""); };
  assert.equal(seen(list([one("a", 40), one("b", 30), one("c", 20), one("d", 10)], "4"), list([one("e", 50), one("a", 40)], "2")), "eabcd4", "what was loaded after the first page stays, and goes on from there");
  assert.equal(seen(list([one("a", 40), one("b", 30)], null), list([one("a", 40)], null)), "a", "gone from the whole list");
  assert.equal(seen(list([one("a", 40), one("b", 30), one("c", 20)], null), list([one("a", 40), one("c", 20)], null), "b"), "abc", "read, so no longer unread, but still open");
  assert.equal(seen(list([one("a", 40)], null), list([one("b", 50), one("a", 45)], null), "a"), "ba", "never twice");
  assert.equal(seen(list([one("a", 40), one("b", 30), one("c", 30), one("d", 20)], "4"), list([one("a", 40), one("b", 30)], "2")), "abcd4", "a chat after the first page with the same time as its last one stays");
});

test("names, subjects, counts and sizes read well in both languages", () => {
  assert.equal(nameOf({ kind: "business", name: { ar: "مصنع النور", en: null } }, "en"), "مصنع النور", "one language is enough, it is never translated");
  assert.deepEqual((["ar", "en"] as const).flatMap(lang => [nameOf({ kind: "person", name: null }, lang), nameOf({ kind: "business", name: null }, lang)]), ["عميل", "منشأة", "Customer", "Business"]);
  assert.equal(subjectWords({ kind: "quote", id: "q", title: null }, "ar"), "عرض سعر");
  assert.equal(subjectWords({ kind: "product", id: "p", title: { ar: "كوب", en: "Cup" } }, "en"), "Cup");
  assert.equal(subjectWords({ kind: "something-new", id: "p", title: null }, "en"), "");
  const cup = (ar: string | null, en: string | null) => (["ar", "en"] as const).map(lang => subjectWords({ kind: "product", id: "p", title: { ar, en } }, lang));
  assert.deepEqual([cup("كوب", ""), cup("", "Cup"), cup("كوب", null)], [["كوب", "كوب"], ["Cup", "Cup"], ["كوب", "كوب"]], "a title in one language is shown in both");
  assert.deepEqual(cup("", ""), ["منتج", "Product"], "no title at all: the kind says it");

  assert.deepEqual([0, 1, 2, 3, 10, 11, 100, 103].map(count => unreadWords(count, "ar")), ["لا رسائل غير مقروءة", "لديك رسالة واحدة غير مقروءة", "لديك رسالتان غير مقروءتين", "لديك 3 رسائل غير مقروءة",
    "لديك 10 رسائل غير مقروءة", "لديك 11 رسالة غير مقروءة", "لديك 100 رسالة غير مقروءة", "لديك 103 رسائل غير مقروءة"]);
  assert.deepEqual([0, 1, 5].map(count => unreadWords(count, "en")), ["No unread messages", "You have 1 unread message", "You have 5 unread messages"]);
  assert.deepEqual([1, 2, 3].map(count => filesWords(count, "ar")), ["ملف واحد", "ملفان", "3 ملفات"]);
  assert.equal(lastWords({ text: "", files: 2, direction: "incoming", at }, "en"), "2 files");
  assert.equal(lastWords({ text: "Hi", files: 2, direction: "incoming", at }, "en"), "Hi");
  assert.deepEqual([1, 2048, 1_048_576, 2_516_582].map(sizeWords), ["1 KB", "2 KB", "1 MB", "2.4 MB"]);
});

test("the day of a message is the day in Riyadh", () => {
  const now = Date.parse("2026-12-24T22:30:00Z"); // 01:30 on the 25th in Riyadh
  assert.equal(timeWords("2026-12-24T21:05:00Z", now, "en"), "00:05");
  assert.equal(timeWords("2026-12-24T20:59:00Z", now, "en"), "Yesterday 23:59");
  assert.equal(timeWords("2026-12-24T20:59:00Z", now, "ar"), "أمس 23:59");
  assert.equal(timeWords("2026-12-20T07:32:00Z", now, "en"), "20 December 10:32");
  assert.match(timeWords("2025-12-20T07:32:00Z", now, "ar"), /^20 ديسمبر 2025 10:32$/);
});

test("every problem is said in both languages, and says what to do", () => {
  const all: Problem[] = ["messages_closed", "signed_out", "other_account", "denied", "missing", "closed", "conflict", "invalid", "lost", "failed"];
  const files: FileProblem[] = ["closed", "busy", "full", "denied", "signed_out", "other_account", "too_large", "wrong_type", "incomplete", "empty", "failed"];
  for (const say of [...all.map(problem => (lang: "ar" | "en") => problemWords(problem, lang)), ...files.map(problem => (lang: "ar" | "en") => fileWords(problem, lang, limits)),
    ...([["text", "too_long"], ["files", "refused"], ["files", "missing"], ["files", "full"]] as const).map(([field, error]) => (lang: "ar" | "en") => problemWords("invalid", lang, { [field]: error }))]) {
    assert.match(say("ar"), arabic);
    assert.ok(say("en").length > 10 && !arabic.test(say("en")), say("en"));
  }
  assert.match(problemWords("invalid", "en", { text: "too_long" }), /4000/);
  assert.match(fileWords("too_large", "en", limits), /10 MB/);
  assert.equal(scanWords({ scan: "clean" }, "en"), null);
  assert.notEqual(scanWords({ scan: "waiting" }, "en"), scanWords({ scan: "refused" }, "en"));
});

// ---------------------------------------------------------------- How it is drawn

const { Messages, MessagesNotice } = await component("store/messages");
const { Chat, blank } = await component("store/message-chat");
type Lang = "ar" | "en";
const draw = (part: unknown, props: object) => renderToStaticMarkup(createElement(part as never, props as never));
const now = Date.parse("2026-12-25T09:00:00Z"), own = { ar: "متجر الورد", en: "Rose store" };
const chats = [chat("c-1", { unread: 2, counterparty: { kind: "business", name: { ar: "مصنع النور", en: "Noor Factory" } } }), chat("c-2", { counterparty: { kind: "person", name: null }, last: { text: "", files: 3, direction: "incoming", at } }), chat("c-3", { counterparty: { kind: "business", name: { ar: null, en: "Salma" } }, favorite: true })];
const listed = (more = {}) => ({ conversations: chats, next: null, counts: { all: 3, unread: 1, favorite: 1, messages: 2 }, ...more });
const said = [message(1, { direction: "incoming", text: "Do you still have it?" }), message(2, { text: "Yes <b>all</b> of it", files: [file(), file({ id: "f-2", name: "Cup.png", mediaType: "image/png" })] }),
  message(3, { files: [file({ id: "f-3", name: "New.pdf", scan: "waiting" }), file({ id: "f-4", name: "Bad.pdf", scan: "refused" })] })];
const shown = (more = {}) => ({ conversation: chats[0], messages: said, more: true, canSend: true, online: true, typing: true, ...more });
const page = (lang: Lang, query = "", more = {}) => draw(Messages, { lang, desk, path: "/vendor/conversations", own, address: readAddress(new URLSearchParams(query)), list: listed(), page: null, opening: null, now, ...more });

test("both languages show the drawn words, the counts and only what is stored", () => {
  for (const [lang, words] of [
    ["ar", ["الدردشات", "لديك رسالتان غير مقروءتين", "بحث في المحادثات", "الكل", "غير مقروء", "المفضلة", "مصنع النور", "عميل", "3 ملفات", "غير مقروءة:", "متصل الآن", "أنت:", "الطرف الآخر:", "جارٍ الكتابة…", "اكتب رسالتك…", "رسائل أقدم", "إنشاء عرض سعر", "عرض سعر"]],
    ["en", ["Chats", "You have 2 unread messages", "Search conversations", "All", "Unread", "Favourites", "Noor Factory", "Salma", "Customer", "3 files", "Unread:", "Online now", "You:", "Them:", "Typing…", "Write your message…", "Earlier messages", "Create a quote", "Quote"]],
  ] as const) {
    const html = page(lang, "chat=c-1", { page: shown(), quote: "/supplier/quotes/new?store=rose-store" });
    for (const word of words) assert.ok(html.includes(word), `${lang}: ${word}`);
    assert.doesNotMatch(html, /MISSING-|undefined|NaN|\[object/);
    assert.ok(html.includes("Yes &lt;b&gt;all&lt;/b&gt; of it"), "what a person writes is never markup");
    assert.match(html, /<time dateTime="2026-12-25T07:32:00.000Z">10:32<\/time>/);
    if (lang === "en") assert.doesNotMatch(html, arabic);
  }
});

test("the open chat is marked in the list, and every chat and tab has an address of its own", () => {
  const html = page("en", "chat=c-1&show=unread&find=cup", { page: shown() });
  assert.match(html, /data-open=""/);
  assert.equal(html.match(/aria-current="true"/g)?.length, 1);
  assert.match(html, /data-chat="c-1" href="[^"]*chat=c-1" aria-current="true"/);
  assert.ok(html.includes('href="/vendor/conversations?store=rose-store&amp;show=unread&amp;find=cup&amp;chat=c-3"'));
  assert.ok(html.includes('href="/vendor/conversations?store=rose-store&amp;find=cup&amp;chat=c-1"'), "All");
  assert.doesNotMatch(page("en"), /data-open/, "on a phone the list comes first");
  assert.ok(page("en").includes("Choose a chat to read it."));
});

test("two chats with the same name say what they are about", () => {
  const twice = [chat("c-1"), chat("c-2", { subject: { kind: "quote", id: "q-2", title: { ar: "أكواب", en: "Cups" } } }), chats[2]];
  const html = page("en", "", { list: listed({ conversations: twice }) });
  assert.deepEqual([...html.matchAll(/<small>([^<]*)<\/small>/g)].map(([, words]) => words), ["Quote", "Cups"]);
});

test("a list with nothing in it says why, and a longer one can go on", () => {
  const none = (query: string) => page("en", query, { list: listed({ conversations: [], counts: { all: 0, unread: 0, favorite: 0, messages: 0 } }) });
  assert.match(none(""), /No chats yet\./);
  assert.match(none("find=cup"), /No chat has these words\./);
  assert.match(none("show=unread"), /You have read everything\./);
  assert.match(none("show=favorite"), /Press the star in a chat/);
  assert.doesNotMatch(page("en"), /Earlier chats/);
  assert.match(page("en", "", { list: listed({ next: "177" }) }), /Earlier chats/);
});

test("a file opens only after the virus check, and a picture is shown", () => {
  const html = page("en", "chat=c-1", { page: shown() });
  assert.deepEqual([...html.matchAll(/href="(\/api\/files[^"]*)" target="_blank" rel="noopener"/g)].map(([, address]) => address), ["/api/files/f-1?as=rose-store", "/api/files/f-2?as=rose-store"]);
  assert.match(html, /<img src="\/api\/files\/f-2\?as=rose-store" alt="Cup.png"/);
  assert.ok(html.includes("2.4 MB") && html.includes("Being checked for viruses") && html.includes("Stopped by the virus check"));
  assert.doesNotMatch(html, /api\/files\/f-[34]/);
});

const field = (more = {}, place = {}) => draw(Chat, { lang: "en", desk, own, chat: "c-1", about: null, opening: null, pages: new Map([["c-1", shown(place)]]), orders: new Map(), draft: blank, change() {}, rules: { open: true, limits }, now, paused: false, land: null,
  onNews() {}, onRead() {}, onOpen() {}, onStop() {}, onBack() {}, ...more });

test("the field to answer says what holds a message back, and keeps what was written", () => {
  assert.equal(field().match(/<button type="button" class="attach"/g)?.length, 2);
  assert.match(field(), /class="send" aria-disabled="true"/, "nothing to send yet");
  const ready = field({ draft: { ...blank, text: "Hello" } });
  assert.doesNotMatch(ready, /class="send" aria-disabled|readOnly/);

  const lost = field({ draft: { ...blank, text: "Hello", state: "lost", problem: problemWords("lost", "en") } });
  assert.match(lost, /<textarea[^>]*readOnly=""[^>]*>Hello<\/textarea>/, "it may have arrived, so it stays as it is");
  assert.ok(lost.includes("Try again") && lost.includes("never sent twice"));

  const source = (name: string, type: string, size: number) => ({ name, type, size });
  const files = field({ draft: { ...blank, files: [{ key: "1", source: source("a.pdf", "application/pdf", 2048), done: file() }, { key: "2", source: source("b.pdf", "application/pdf", 9) },
    { key: "3", source: source("c.zip", "application/zip", 9), problem: "wrong_type" }, { key: "4", source: source("d.pdf", "application/pdf", 9), problem: "failed" }] } });
  assert.ok(files.includes("2 KB") && files.includes("Uploading…") && files.includes("Only PDF files"));
  assert.equal(files.match(/>Try again</g)?.length, 1, "only where trying again can help");
  assert.equal(files.match(/class="out"/g)?.length, 4);

  const closed = field({ rules: { open: false, limits } });
  assert.equal(closed.match(/class="attach" disabled=""/g)?.length, 2);
  assert.ok(closed.includes("Files cannot be sent here yet."));
  const reading = field({}, { canSend: false });
  assert.ok(reading.includes("You can only read this chat.") && !reading.includes("<textarea"));
});

test("a draft can be reviewed and cancelled only while it is there and can still be changed", () => {
  const buttons = (html: string, lang: Lang = "en") => (lang === "en" ? ["Review message", "Cancel draft"] : ["مراجعة الرسالة", "إلغاء المسودة"]).map(words => html.includes(`>${words}</button>`));
  const written = { ...blank, text: "Hello <b>you</b>" };
  assert.deepEqual(buttons(field({ draft: written })), [true, true]);
  assert.deepEqual(buttons(field({ draft: written, lang: "ar" }), "ar"), [true, true]);
  assert.ok(field({ draft: written }).includes("Hello &lt;b&gt;you&lt;/b&gt;</textarea>"));
  assert.match(field({ draft: written }), /id="message-draft-status" role="status"><\/p>/, "nothing was cancelled yet");
  for (const [draft, why] of [[blank, "empty"], [{ ...blank, text: " \n " }, "only spaces"], [{ ...written, state: "sending" }, "on its way"], [{ ...written, state: "lost" }, "it may have arrived"]] as const)
    assert.deepEqual(buttons(field({ draft })), [false, false], why);
  const reading = field({ draft: written }, { canSend: false });
  assert.deepEqual(buttons(reading), [false, false]);
  assert.ok(!reading.includes("<textarea") && !reading.includes("Hello"), "without the right to send there is no draft on the page");
});

test("a chat that starts from a subject has the field at once, and one that is not there yet says so", () => {
  const about = { kind: "quote", id: "q-1" }, opening = { conversation: null, subject: { ...about, title: null }, counterparty: { kind: "business", name: { ar: null, en: "Salma" } }, canSend: true };
  const html = page("en", "about=quote&id=q-1", { opening });
  assert.ok(html.includes("Your message to Salma") && html.includes("Write your first message."));
  assert.doesNotMatch(html, /Search this chat|Favourite chat/);
  assert.match(field({ pages: new Map() }), /Loading…/);
  assert.match(page("en", "about=quote&id=q-1", { opening: { ...opening, canSend: false } }), /You do not have the right to do this/);
});

test("in place of the chats stands a sentence with a way on", () => {
  assert.match(draw(MessagesNotice, { lang: "en", words: problemWords("messages_closed", "en") }), /Messages are not available here yet\.<\/p><a href="\/">Back to the home page/);
  assert.match(draw(MessagesNotice, { lang: "ar", words: problemWords("messages_closed", "ar"), dashboard: "/vendor/home?store=rose-store" }), /الرسائل غير متاحة هنا بعد\.<\/p><a href="\/vendor\/home\?store=rose-store">العودة إلى اللوحة</);
  assert.match(draw(MessagesNotice, { lang: "ar", words: problemWords("failed", "ar"), again: true }), /role="alert">تعذّر ذلك الآن.*حمّل الصفحة من جديد/);
});

// ---------------------------------------------------------------- What the pages read first

/** A member whose database gives these answers, in this order. */
function member(...answers: unknown[]) {
  const asked: string[] = [];
  const right = { userId: "person-1", merchantId: "rose-store", active: true, permissions: ["business.message.read", "business.message.send"] };
  return { asked, actor: { accountId: "person-1", merchantId: "rose-store", memberships: [right], query: async (sql: string, values: unknown[]) => {
    asked.push(sql.match(/messaging\.(\w+)/)![1] + " " + JSON.stringify(values));
    return { rows: [{ answer: answers.shift() }] };
  } } as never };
}
const on = { SOUQAK_MESSAGES: "1" }, wants = (query: string) => readAddress(new URLSearchParams(query));

test("the server reads the list and the open chat, and moves to the chat that a subject has already", async () => {
  const closed = member();
  assert.deepEqual(await readChats(closed.actor, wants(""), {}), { kind: "messages_closed" });
  assert.deepEqual(closed.asked, [], "a closed server asks nothing");

  const id = "7f0f9f0e-1111-4222-8333-444455556666", both = member({ outcome: "ok", ...listed() }, { outcome: "ok", ...shown() });
  const found = await readChats(both.actor, wants("show=unread&find=cup&chat=" + id), on);
  assert.ok(found.kind === "open" && found.list.counts.all === 3 && found.page?.messages.length === 3 && !found.opening);
  assert.deepEqual(both.asked, ['list_conversations ["unread","cup",null,null,30]', `read_conversation ["${id}",null,null,null,50]`]);

  const gone = await readChats(member({ outcome: "ok", ...listed() }, { outcome: "missing" }).actor, wants("chat=" + id), on);
  assert.ok(gone.kind === "open" && gone.page === null, "the list stays, and the page asks for the reason itself");
  const subject = { outcome: "ok", conversation: id, subject: { kind: "quote", id: "q-1", title: null }, counterparty: { kind: "business", name: null }, canSend: true };
  assert.deepEqual(await readChats(member({ outcome: "ok", ...listed() }, subject).actor, wants("about=quote&id=q-1"), on), { kind: "moved", chat: id });
  const fresh = await readChats(member({ outcome: "ok", ...listed() }, { ...subject, conversation: null }).actor, wants("about=quote&id=q-1"), on);
  assert.ok(fresh.kind === "open" && fresh.opening?.canSend);
  assert.deepEqual(await readChats(member({ outcome: "denied" }).actor, wants(""), on), { kind: "denied" });
  assert.deepEqual(await readChats(member({ outcome: "something else" }).actor, wants(""), on), { kind: "failed" });
});

test("the vendor's page opens only for a store whose messages the person may read", async () => {
  const business = (id: string, ...permissions: string[]) => ({ id, name: { ar: id, en: id }, permissions });
  const all = [business("shop", "business.message.read", "vendor.order.read"), business("maker", "business.message.read", "supplier.order.read"), business("quiet", "vendor.order.read")];
  const door = (asked: string, businesses: unknown = all) => openVendorChats(new Headers(), asked, async () => ({ who: { businesses: async () => businesses, member: async (_: unknown, id: string) => ({ id }) } }) as never);
  assert.equal((await door("") as { business: { id: string } }).business.id, "shop");
  assert.deepEqual(await door("maker"), { kind: "denied" }, "a supplier's account is not a store");
  assert.deepEqual(await door("quiet"), { kind: "denied" }, "without the right to read messages");
  assert.deepEqual(await door("somebody-elses"), { kind: "denied" });
  assert.deepEqual(await door("", [business("bell", "vendor.order.read", "shopper.notification.read", "shopper.notification.write")]), { kind: "denied" }, "the right to notices opens no chats");
  assert.deepEqual(await door("", null), { kind: "signed_out" });
  const two = await door("", [...all, business("other", "business.message.read", "vendor.quote.read")]);
  assert.deepEqual(two.kind === "choose" && two.stores.map(({ id }) => id), ["shop", "other"]);
  assert.deepEqual(await openVendorChats(new Headers(), "", async () => null), { kind: "closed" });
});

test("a language in the address stays there", () => {
  const address = readAddress(new URLSearchParams("lang=en&show=unread"));
  assert.equal(chatAddress("/vendor/conversations", "rose-store", address, { chat: "c-1" }), "/vendor/conversations?store=rose-store&lang=en&show=unread&chat=c-1");
  assert.equal("lang" in readAddress(new URLSearchParams("lang=fr")), false);
});
