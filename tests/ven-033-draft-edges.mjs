// The edges of a message that is written but not sent (VEN-033): two chats at once, a reload, the right to send withdrawn, and the keyboard alone.
// The built app on a new embedded database with invented people, in Chrome. In every case nothing may be sent, uploaded or stored. Run by hand:
//   npm run build && node --test --test-force-exit tests/ven-033-draft-edges.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { after, test } from "node:test";
import { chromium } from "@playwright/test";
import { openTestPeople } from "./fixtures/test-people.mjs";

let handle;
const server = createServer((request, response) => handle(request, response));
await new Promise((done, failed) => server.once("error", failed).listen(0, "127.0.0.1", done));
const { port } = server.address(), origin = `http://127.0.0.1:${port}`;
Object.assign(process.env, { NODE_ENV: "production", SOUQAK_MESSAGES: "1" });
const { people, as, close } = await openTestPeople({ origin });
const { default: next } = await import("next");
const app = next({ dev: false, hostname: "127.0.0.1", port });
await app.prepare();
handle = app.getRequestHandler();
const browser = await chromium.launch({ channel: "chrome", headless: true });
after(async () => { await browser.close(); server.closeAllConnections(); server.close(); await app.close(); await close(); });

const store = "test-one", read = "business.message.read", send = "business.message.send";
const words = "Synthetic draft for the first chat", other = "Synthetic draft for the second chat";
const say = {
  review: { ar: "مراجعة الرسالة", en: "Review message" }, cancel: { ar: "إلغاء المسودة", en: "Cancel draft" },
  title: { ar: "مراجعة قبل الإرسال", en: "Review before sending" }, keep: { ar: "متابعة الكتابة", en: "Keep writing" },
  cancelled: { ar: "أُلغيت المسودة. لم يُرسل شيء.", en: "Draft cancelled. Nothing was sent." },
  readOnly: { ar: "يمكنك قراءة هذه المحادثة فقط.", en: "You can only read this chat." },
};
const [{ permissions }] = await as(null, "SELECT permissions FROM souqak.memberships WHERE user_id=$1 AND merchant_id=$2", [people.vendor.accountId, store]);
assert.ok(!permissions.includes(send), "the right to send is only there when a test gives it");
const allow = (...rights) => as(null, "UPDATE souqak.memberships SET permissions=$3 WHERE user_id=$1 AND merchant_id=$2", [people.vendor.accountId, store, [...new Set([...permissions, ...rights])]]);

// One sign-in each: more of them would be refused as too many.
async function signIn({ email, password }) {
  const context = await browser.newContext();
  assert.equal((await context.request.post(origin + "/api/account/sign-in", { headers: { Origin: origin }, data: { email, password } })).status(), 200);
  return context;
}
const shopper = await signIn(people.shopper), cookies = await (await signIn(people.vendor)).cookies();
const chats = [];
for (const n of [1, 2]) {
  const response = await shopper.request.post(origin + "/api/messages", { headers: { Origin: origin, "X-Souqak-Account": people.shopper.accountId },
    data: { key: randomUUID(), text: "Synthetic question " + n, files: [], subject: { kind: "product", id: `${store}-product-${n}` } } });
  assert.ok(response.ok(), "a chat to answer");
  chats.push((await response.json()).result.conversation);
}
const [A, B] = chats;
const stored = () => as(null, "SELECT (SELECT count(*)::int FROM messaging.conversations) AS chats, (SELECT count(*)::int FROM messaging.messages) AS messages, (SELECT count(*)::int FROM souqak.files) AS files");

/** Opens the first chat and hands `work` its tools. Afterwards the server must have been asked for nothing but what an open chat always asks for. */
async function chat({ lang = "en" }, work) {
  await allow(read, send);
  const before = await stored(), context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  await context.addCookies(cookies);
  const page = await context.newPage(), errors = [], writes = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("request", request => {
    if (["GET", "HEAD"].includes(request.method())) return;
    const { pathname } = new URL(request.url()), body = request.postData() ?? "";
    // "Typing" and "read up to here" were there before drafts. Neither may carry anything else.
    const usual = request.method() === "PATCH" && chats.some(id => pathname === "/api/messages/" + id) && /^\{"(typing":true|read":\d+)\}$/.test(body);
    if (!usual) writes.push(`${request.method()} ${pathname} ${body}`);
  });
  const button = name => page.getByRole("button", { name: say[name][lang], exact: true });
  const tools = {
    page, button, writes,
    field: page.locator("#message-text"),
    review: page.getByRole("region", { name: say.title[lang], exact: true }),
    focused: () => page.evaluate(() => document.activeElement?.id ?? ""),
    async opened(n) {
      await page.locator("ol").getByText("Synthetic question " + n, { exact: true }).waitFor();
      await page.locator("#message-text").waitFor({ state: "attached" });
    },
    async open(n) {
      await page.locator(`a[data-chat="${chats[n - 1]}"]`).click();
      await tools.opened(n);
    },
    async startReview() {
      await button("review").click();
      await tools.reviewing();
    },
    async reviewing(text = words) {
      await tools.review.waitFor({ timeout: 3000 });
      assert.equal(await page.locator("#message-review-text").innerText(), text, "the review shows the draft");
      assert.equal(await tools.field.isVisible(), false, "the field is hidden during the review");
    },
    /** Back in the field, with the draft as it was. */
    async writing(text = words) {
      await tools.review.waitFor({ state: "detached", timeout: 3000 });
      assert.equal(await tools.field.inputValue(), text);
      await page.waitForFunction(() => document.activeElement?.id === "message-text", null, { timeout: 3000 });
    },
    async cancelled() {
      await tools.writing("");
      assert.equal((await page.locator("#message-draft-status[role=status]").innerText()).trim(), say.cancelled[lang]);
      assert.deepEqual([await button("review").count(), await button("cancel").count()], [0, 0], "nothing left to review or cancel");
    },
    /** Tab until this control has the focus, as somebody without a mouse does. */
    async tabTo(name) {
      for (let i = 0; i < 12; i++) {
        await page.keyboard.press("Tab");
        if (await button(name).evaluateAll(all => all.includes(document.activeElement))) return;
      }
      assert.fail(`"${say[name][lang]}" cannot be reached with Tab`);
    },
  };
  try {
    await page.goto(`${origin}/vendor/conversations?store=${store}&lang=${lang}&chat=${A}`);
    await page.locator("a[data-chat]").nth(1).waitFor();
    await tools.opened(1);
    await page.waitForLoadState("networkidle");
    await work(tools);
    // A request that a key or a click started would be on its way by now.
    await page.waitForTimeout(300);
    assert.deepEqual(writes, [], "nothing is sent or uploaded");
    assert.deepEqual(await stored(), before, "nothing is stored");
    assert.deepEqual(errors, []);
  } finally { await context.close(); await allow(read, send); }
}

test("a. a draft waits while another chat is open, and cancelling there does not touch it", () => chat({}, async ({ page, field, button, open, opened, cancelled }) => {
  await field.fill(words);
  await open(2);
  assert.equal(await field.inputValue(), "", "the second chat starts empty");
  assert.deepEqual([await button("review").count(), await button("cancel").count()], [0, 0], "the second chat has no draft to cancel");
  await field.fill(other);
  await button("cancel").click();
  await cancelled();
  await open(1);
  assert.equal(await field.inputValue(), words, "after a click on the first chat");
  await page.goBack();
  await opened(2);
  assert.equal(await field.inputValue(), "", "the cancelled draft does not come back");
  await page.goForward();
  await opened(1);
  assert.equal(await field.inputValue(), words, "after Back and Forward");
}));

test("a. a review belongs to its own chat: cancelling a review in the second chat leaves the first draft", () => chat({}, async ({ page, field, review, button, open, startReview, reviewing, cancelled }) => {
  await field.fill(words);
  await startReview();
  await open(2);
  assert.equal(await review.count(), 0, "the second chat shows no review");
  assert.ok(await field.isVisible(), "the second chat can be written in");
  assert.equal(await field.inputValue(), "");
  assert.ok(!(await page.locator("main").innerText()).includes(words), "the first draft is not shown in the second chat");
  await field.fill(other);
  await button("review").click();
  await reviewing(other);
  await review.getByRole("button", { name: say.cancel.en, exact: true }).click();
  await cancelled();
  await open(1);
  // Whether the review is still open is not decided. The words must be there either way.
  if (await review.count()) await reviewing();
  else assert.equal(await field.inputValue(), words);
}));

for (const reviewed of [false, true])
  test(`b. a reload ${reviewed ? "during the review" : "while writing"} empties the field and nothing was kept`, () => chat({}, async ({ page, field, review, button, opened, startReview }) => {
    await field.fill(words);
    if (reviewed) await startReview();
    await page.reload();
    await opened(1);
    await page.waitForLoadState("networkidle");
    const kept = await page.evaluate(async () => ({
      local: JSON.stringify(localStorage), session: JSON.stringify(sessionStorage), history: JSON.stringify(history.state), cookie: document.cookie, address: decodeURIComponent(location.href),
      databases: (await indexedDB.databases()).map(({ name }) => name), caches: await caches.keys(),
    }));
    assert.deepEqual({ field: await field.inputValue(), review: await review.count(), buttons: await button("review").count() + await button("cancel").count() }, { field: "", review: 0, buttons: 0 });
    assert.ok(!JSON.stringify(kept).includes(words), "the browser kept the draft");
    assert.deepEqual([kept.databases, kept.caches], [[], []], "the page keeps no store of its own");
  }));

for (const reviewed of [false, true])
  test(`c. the right to send is withdrawn ${reviewed ? "during the review" : "while writing"}: the composer goes at the next look`, t => chat({}, async ({ page, field, review, button, focused, startReview }) => {
    await field.fill(words);
    if (reviewed) await startReview();
    await allow(read);
    // Not asked for by the test: the page looks by itself every four seconds.
    await page.getByText(say.readOnly.en, { exact: true }).waitFor({ timeout: 8000 });
    assert.deepEqual({
      field: await field.count(), review: await review.count(), text: await page.locator("#message-review-text").count(), controls: await button("review").count() + await button("cancel").count() + await button("keep").count(),
      send: await page.getByRole("button", { name: "Send", exact: true }).count(),
    }, { field: 0, review: 0, text: 0, controls: 0, send: 0 });
    assert.ok(await page.locator("ol").getByText("Synthetic question 1", { exact: true }).isVisible(), "the chat can still be read");
    t.diagnostic(`focus after the composer went: ${await focused() || "no element with an id"}`);
    await allow(read, send);
    await field.waitFor({ state: "attached", timeout: 8000 });
    t.diagnostic(`right given back: review ${await review.count() ? "open" : "closed"}, draft ${await review.count() || await field.inputValue() === words ? "still there" : "gone"}`);
  }));

for (const lang of ["en", "ar"])
  test(`d. the keyboard alone: review, keep writing, Escape and cancel (${lang})`, t => chat({ lang }, async ({ page, field, focused, tabTo, reviewing, writing, cancelled }) => {
    const heading = async () => { await reviewing(); assert.equal(await focused(), "message-review-title", "the review starts at its heading"); };
    await field.focus();
    await page.keyboard.type(words);
    await tabTo("review");
    await page.keyboard.press("Enter");
    await heading();
    await tabTo("keep");
    await page.keyboard.press("Enter");
    await writing();
    await tabTo("review");
    await page.keyboard.press("Space");
    await heading();
    await page.keyboard.press("Escape");
    await writing();
    await page.keyboard.press("Escape");
    assert.equal(await field.inputValue(), words, "Escape while writing keeps the draft");
    await tabTo("cancel");
    await page.keyboard.press("Enter");
    await cancelled();
    // A new draft after the cancelled one, cancelled from its review.
    await page.keyboard.type(words);
    t.diagnostic(`words about the cancelled draft while a new one is written: ${await page.locator("#message-draft-status").allInnerTexts().then(all => all.join("").trim()) || "gone"}`);
    await tabTo("review");
    await page.keyboard.press("Enter");
    await heading();
    await tabTo("cancel");
    await page.keyboard.press("Space");
    await cancelled();
  }));

test("d. a held Enter on Keep writing does not send the draft from the field it lands in", () => chat({}, async ({ page, field, writes, tabTo, reviewing, writing }) => {
  await field.fill(words);
  await tabTo("review");
  await page.keyboard.press("Enter");
  await reviewing();
  await tabTo("keep");
  // The second and later "down" are what a keyboard repeats while the key stays pressed.
  for (let i = 0; i < 4; i++) { await page.keyboard.down("Enter"); await page.waitForTimeout(60); }
  await page.keyboard.up("Enter");
  await page.waitForTimeout(300);
  assert.deepEqual(writes, [], "the held key sent the draft");
  await writing();
}));
