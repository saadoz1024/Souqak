// An inbox that is open while the server stops letting somebody read it: nothing that was read may stay on the screen, and an answer
// that comes late brings nothing back. And a star whose answer was lost: the page asks the server what is true. The built app on a new embedded database with invented people, in Chrome. Run by hand:
//   npm run build && node --test --test-force-exit tests/messages-denied.mjs      SOUQAK_SHOTS=<folder> keeps pictures.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { after, test } from "node:test";
import AxeBuilder from "@axe-core/playwright";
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
const say = {
  denied: { ar: "ليست لديك صلاحية لذلك. اطلبها من مالك المتجر.", en: "You do not have the right to do this. Ask the owner of the store for it." },
  signed_out: { ar: "انتهت جلستك. سجّل الدخول ثم حاول مرة أخرى.", en: "Your session has ended. Sign in, then try again." },
  other_account: { en: "Another account is signed in on this browser now." },
  missing: { ar: "لم تعد هذه المحادثة متاحة لك.", en: "This chat is no longer available to you." },
  again: { ar: "حاول مرة أخرى", en: "Try again" }, star: { ar: "محادثة مفضلة", en: "Favourite chat" },
};
const [{ permissions }] = await as(null, "SELECT permissions FROM souqak.memberships WHERE user_id=$1 AND merchant_id=$2", [people.vendor.accountId, store]);
const allow = (...rights) => as(null, "UPDATE souqak.memberships SET permissions=$3 WHERE user_id=$1 AND merchant_id=$2", [people.vendor.accountId, store, [...new Set([...permissions, ...rights])]]);
await allow(read, send);

// One sign-in each: more of them would be refused as too many.
async function signIn({ email, password }) {
  const context = await browser.newContext();
  assert.equal((await context.request.post(origin + "/api/account/sign-in", { headers: { Origin: origin }, data: { email, password } })).status(), 200);
  const cookies = await context.cookies();
  return { context, cookies };
}
const shopper = (await signIn(people.shopper)).context, { cookies } = await signIn(people.vendor);
const chats = [];
for (const n of [1, 2]) {
  const response = await shopper.request.post(origin + "/api/messages", { headers: { Origin: origin, "X-Souqak-Account": people.shopper.accountId },
    data: { key: randomUUID(), text: "PRIVATE words " + n, files: [], subject: { kind: "product", id: `${store}-product-${n}` } } });
  assert.ok(response.ok(), "a chat to read");
  chats.push((await response.json()).result.conversation);
}
const [A, B] = chats;
const list = url => url.pathname === "/api/messages", thread = url => url.pathname === "/api/messages/" + A;

const chatA = `${origin}/api/messages/${A}?business=${store}`, headers = { Origin: origin, "X-Souqak-Account": people.vendor.accountId };

/** Opens the inbox with both chats and no star, and hands `work` what it needs to be late and to be refused. */
async function inbox({ lang = "en", width = 1366, chat = A, favorite = false }, work) {
  await allow(read, send);
  const phone = width === 390, context = await browser.newContext({ viewport: { width, height: phone ? 844 : 900 }, isMobile: phone, hasTouch: phone });
  await context.addCookies(cookies);
  assert.ok((await context.request.patch(chatA, { headers, data: { favorite } })).ok(), "set the initial favourite");
  const page = await context.newPage(), errors = [], held = [];
  page.on("pageerror", error => errors.push(error.message));
  let late = null;
  await page.route(url => url.pathname.startsWith("/api/messages"), async route => {
    if (route.request().method() !== "GET" || !late?.(new URL(route.request().url()))) return route.continue();
    // The server answered while it was still allowed. Only the way back takes long.
    const response = await route.fetch(), body = await response.text();
    await new Promise(release => held.push({ status: response.status(), release }));
    await route.fulfill({ response, body }).catch(() => {});
  });
  const main = page.locator("main");
  const state = () => main.evaluate(main => ({ rows: main.querySelectorAll("a[data-chat]").length, chat: !!main.querySelector("#chat-title"), words: main.innerHTML.includes("PRIVATE") }));
  const tools = {
    page, context, main, state,
    /** The page asks again at once, as when somebody comes back to its tab. */
    look: () => page.evaluate(() => { document.dispatchEvent(new Event("visibilitychange")); }),
    async holding(which, act, count = 1) {
      late = which;
      await act();
      for (let i = 0; held.length < count && i < 100; i++) await page.waitForTimeout(50);
      late = null;
      assert.deepEqual(held.map(({ status }) => status), Array(count).fill(200), "good answers are on their way");
    },
    async release() { for (const { release } of held.splice(0)) release(); await page.waitForTimeout(400); },
    async cleared(problem, step) {
      await page.getByText(say[problem][lang], { exact: true }).waitFor({ timeout: 6000 });
      await page.waitForTimeout(150);
      assert.deepEqual(await state(), { rows: 0, chat: false, words: false }, step);
    },
    async picture(name) {
      if (process.env.SOUQAK_SHOTS) await page.screenshot({ path: `${process.env.SOUQAK_SHOTS}/${name}-${lang}-${width}.png` });
      const { violations } = await new AxeBuilder({ page }).analyze();
      assert.deepEqual(violations.map(({ id }) => id), []);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "no sideways scroll");
    },
  };
  try {
    await page.goto(`${origin}/vendor/conversations?store=${store}&lang=${lang}${chat && "&chat=" + chat}`);
    await page.locator("a[data-chat]").nth(1).waitFor({ state: "attached" });
    if (chat) await page.locator("ol").getByText("PRIVATE words 1").waitFor();
    await page.waitForLoadState("networkidle");
    await work(tools);
    assert.deepEqual(errors, []);
  } finally { for (const { release } of held) release(); await context.close(); await allow(read, send); }
}

test("the list is refused: its previews go, and a late list and Back do not bring them back", () => inbox({ chat: "" }, async ({ page, holding, look, release, cleared }) => {
  await holding(list, () => page.locator("nav a").nth(1).click());
  await allow(send);
  await look();
  await cleared("denied", "refused");
  await release();
  await cleared("denied", "after the late list");
  await page.goBack();
  await look();
  await page.waitForTimeout(400);
  await cleared("denied", "after Back");
}));

for (const lang of ["ar", "en"]) for (const width of [390, 1366])
  test(`an open chat is refused: chat and previews go, and a late list does not bring them back (${lang}, ${width})`, () => inbox({ lang, width }, async ({ holding, look, release, cleared, picture }) => {
    await holding(list, look);
    await allow(send);
    await look();
    await cleared("denied", "refused");
    await release();
    await cleared("denied", "after the late list");
    await picture("denied");
  }));

test("the list is refused while a look at the chat is on its way", () => inbox({}, async ({ holding, look, release, cleared }) => {
  await holding(thread, look);
  await allow(send);
  await look();
  await cleared("denied", "refused");
  await release();
  await cleared("denied", "after the late chat");
}));

test("the star is refused: the same", () => inbox({}, async ({ page, holding, look, release, cleared }) => {
  await holding(thread, look);
  await allow(send);
  await page.getByRole("button", { name: say.star.en }).click();
  await cleared("denied", "refused");
  await release();
  await cleared("denied", "after the late chat");
}));

/** A click on the star whose answer never comes. `saved`: the server did its part before. `then` happens before the page can ask anything. */
async function loseStar({ page, context }, { saved, favorite = false, then = () => {} }) {
  const truth = async () => (await (await context.request.get(chatA, { headers })).json()).result.conversation.favorite;
  const statuses = [];
  await page.route(thread, async route => {
    if (route.request().method() !== "PATCH" || !("favorite" in route.request().postDataJSON())) return route.fallback();
    if (saved) statuses.push((await route.fetch()).status());
    const now = await truth();
    await then();
    statuses.push(now);
    await route.abort("connectionreset");
  });
  const star = page.getByRole("button", { name: say.star.en });
  assert.equal(await star.getAttribute("aria-pressed"), String(favorite));
  await star.click();
  const expected = saved ? [200, !favorite] : [favorite];
  for (let i = 0; statuses.length < expected.length && i < 100; i++) await page.waitForTimeout(50);
  assert.deepEqual(statuses, expected, "what the server saved");
  return star;
}
const pressed = (page, on) => page.locator(`main button[aria-pressed="${on}"]`).waitFor({ timeout: 3000 });
const starred = (page, count) => page.locator("nav a").filter({ hasText: `Favourites (${count})` }).waitFor({ timeout: 3000 });
const cut = page => page.getByText("The connection is broken.", { exact: false });

for (const favorite of [false, true])
  test(`a recovered ${favorite ? "unstar" : "star"} survives earlier chat and list replies`, () => inbox({ favorite }, async tools => {
    const { page, holding, look, release } = tools;
    await holding(url => thread(url) || list(url), look, 2);
    await starred(page, Number(favorite));
    const star = await loseStar(tools, { saved: true, favorite });
    await starred(page, Number(!favorite));
    await pressed(page, !favorite);
    await release();
    assert.deepEqual({
      favorite: await star.getAttribute("aria-pressed"),
      count: await page.locator("nav a").filter({ hasText: `Favourites (${Number(!favorite)})` }).count(),
    }, { favorite: String(!favorite), count: 1 }, "older reads cannot reverse the recovered favourite or count");
  }));

test("switching accounts during favourite recovery clears the inbox and late reads do not bring it back", () => inbox({}, async tools => {
  const { page, context, holding, look, release, cleared } = tools;
  await holding(url => thread(url) || list(url), look, 2);
  await page.locator("#message-text").fill("Synthetic unsent draft");
  const answer = page.waitForResponse(response => thread(new URL(response.url())) && response.request().method() === "GET" && response.status() === 409);
  await loseStar(tools, { saved: true, then: async () => context.addCookies(await shopper.cookies()) });
  const response = await answer;
  assert.equal((await response.json()).error, "other_account");
  await cleared("other_account", "the previous account's inbox is cleared");
  await release();
  await cleared("other_account", "the previous account's delayed reads are ignored");
  assert.equal(await page.locator("#message-text").count(), 0);
  await page.getByRole("link", { name: "Load the page again" }).waitFor();
}));

test("the star was saved but its answer is lost: it stays, the list counts it, and the chat stays open and goes on", () => inbox({}, async tools => {
  const { page, state } = tools, star = await loseStar(tools, { saved: true });
  await starred(page, 1);
  await pressed(page, true);
  assert.deepEqual(await state(), { rows: 2, chat: true, words: true });
  assert.ok(await page.locator("ol").getByText("PRIVATE words 1").isVisible(), "the messages are still there");
  assert.equal(await page.locator("main [role=alert]").count(), 0, "nothing went wrong for the reader");
  // The page still looks by itself.
  await page.waitForResponse(response => thread(new URL(response.url())) && response.request().method() === "GET" && response.ok(), { timeout: 6000 });
  assert.equal(await star.getAttribute("aria-pressed"), "true");
  await page.reload();
  await pressed(page, true);
}));

test("the star was not saved and its answer is lost: it goes back and says that the connection broke", () => inbox({}, async tools => {
  const { page, state, picture } = tools;
  await loseStar(tools, { saved: false });
  await cut(page).waitFor({ timeout: 3000 });
  await pressed(page, false);
  await starred(page, 0);
  assert.deepEqual(await state(), { rows: 2, chat: true, words: true });
  await picture("star-lost");
  await cut(page).waitFor({ state: "detached", timeout: 6000 });
}));

test("the star was saved, and neither its answer nor the next look arrives: the look after that settles it", () => inbox({}, async tools => {
  const { page, state } = tools;
  let broken = false;
  await page.route(thread, route => broken && route.request().method() === "GET" ? route.abort("connectionreset") : route.fallback());
  await loseStar(tools, { saved: true, then: () => { broken = true; } });
  await cut(page).waitFor({ timeout: 3000 });
  assert.deepEqual(await state(), { rows: 2, chat: true, words: true });
  broken = false;
  await cut(page).waitFor({ state: "detached", timeout: 6000 });
  await pressed(page, true);
}));

test("the star was saved, its answer is lost and the right to read is gone: everything goes, and a late list brings nothing back", () => inbox({}, async tools => {
  const { page, holding, look, release, cleared } = tools;
  await holding(list, look);
  const asked = [];
  page.on("response", response => { if (thread(new URL(response.url()))) asked.push(response.request().method() + " " + response.status()); });
  await loseStar(tools, { saved: true, then: () => allow(send) });
  await cleared("denied", "refused");
  assert.ok(asked.includes("GET 403"), "the page asked, and the server refused");
  await release();
  await cleared("denied", "after the late list");
}));

test("only the right to send is gone: everything can still be read", () => inbox({}, async ({ page, state, holding, look }) => {
  // While this look is on its way the page does not know yet, so the field is still there.
  await holding(thread, look);
  await allow(read);
  await page.locator("#message-text").fill("My words");
  const answer = page.waitForResponse(response => response.request().method() === "POST");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  assert.equal((await answer).status(), 403);
  await page.getByText(say.denied.en, { exact: true }).waitFor();
  assert.deepEqual(await state(), { rows: 2, chat: true, words: true });
  assert.equal(await page.locator("#message-text").inputValue(), "My words", "a refused message keeps what was typed");
}));

test("one chat is taken away: its row and its words go, the other chat stays", () => inbox({}, async ({ page, main, holding, look, release }) => {
  await holding(list, look);
  // The database has no way yet to take away one chat, so this one refusal is written here, and the list leaves it out as the server would.
  await page.route(thread, route => route.fulfill({ status: 404, json: { error: "missing" } }));
  await page.route(list, async route => {
    const response = await route.fetch(), json = await response.json();
    json.result.conversations = json.result.conversations.filter(({ id }) => id !== A);
    await route.fulfill({ response, json });
  });
  const only = async step => {
    await page.getByText(say.missing.en, { exact: true }).waitFor({ timeout: 6000 });
    await page.waitForTimeout(150);
    const html = await main.innerHTML();
    assert.deepEqual([html.includes(`data-chat="${A}"`), html.includes("PRIVATE words 1"), html.includes(`data-chat="${B}"`)], [false, false, true], step);
  };
  await look();
  await only("refused");
  await release();
  await only("after the late list");
}));

for (const [lang, width] of [["ar", 390], ["en", 1366]])
  test(`the session ends: nothing that was read stays, what was written does (${lang}, ${width})`, () => inbox({ lang, width }, async ({ page, context, holding, look, release, cleared, picture }) => {
    await page.locator("#message-text").fill("My draft");
    await holding(list, look);
    await context.clearCookies();
    await look();
    await cleared("signed_out", "refused");
    await release();
    await cleared("signed_out", "after the late list");
    await picture("signed-out");
    const again = page.getByRole("button", { name: say.again[lang] });
    const refused = page.waitForResponse(response => response.status() === 401);
    await again.click();
    await refused;
    await cleared("signed_out", "tried again without a session");
    await context.addCookies(cookies);
    await again.click();
    await page.locator("ol").getByText("PRIVATE words 1").waitFor();
    assert.equal(await page.locator("a[data-chat]").count(), 2);
    assert.equal(await page.locator("#message-text").inputValue(), "My draft");
  }));

const names = page => page.locator("a[data-chat]").evaluateAll((rows, A) => rows.map(({ dataset }) => dataset.chat === A ? "A" : "B").join(), A);
const favourites = url => list(url) && url.searchParams.get("show") === "favorite";
const chatB = `${origin}/api/messages/${B}?business=${store}`;
const listCut = page => page.locator("section").filter({ has: page.locator("nav") }).getByRole("alert");
const reopened = async page => {
  await page.locator(`a[data-chat="${B}"]`).click();
  await page.locator("ol").getByText("PRIVATE words 2").waitFor();
  await page.locator(`a[data-chat="${A}"]`).click();
  await page.locator("ol").getByText("PRIVATE words 1").waitFor();
};
/** Reads of `which` that start from now on end without an answer, until the returned function is called. */
async function breaking(page, which) {
  let on = true;
  await page.route(which, route => on && route.request().method() === "GET" ? route.abort("connectionreset") : route.fallback());
  return () => { on = false; };
}

for (const full of [false, true])
  test(`a refresh overtakes the filter that was chosen: only its own chats are shown (${full ? "more chats follow, which is synthetic" : "a chat is open"})`, () => inbox({ chat: full ? "" : A }, async ({ page, context, holding, look, release }) => {
    assert.ok((await context.request.patch(chatB, { headers, data: { favorite: full } })).ok());
    try {
      if (full) await page.route(favourites, async route => {
        // The late answer waits in the route of `holding`, so only the ones in time are changed here.
        if (!overtakes) return route.fallback();
        const response = await route.fetch(), json = await response.json();
        json.result.next = "1";
        await route.fulfill({ response, json });
      });
      let overtakes = false;
      await holding(favourites, () => page.locator("nav a").nth(2).click());
      overtakes = true;
      const again = async () => {
        const answer = page.waitForResponse(response => favourites(new URL(response.url())));
        await look(); await answer; await page.waitForTimeout(300);
      };
      const wanted = full ? "B" : "", seen = [];
      await again();
      seen.push(await names(page), await page.locator("[aria-busy]").count());
      await release();
      seen.push(await names(page));
      await again();
      seen.push(await names(page));
      assert.deepEqual(seen, [wanted, 0, wanted, wanted], "after the refresh, after the late answer, and after one more refresh");
    } finally { await context.request.patch(chatB, { headers, data: { favorite: false } }); }
  }));

test("the filter that was chosen fails, and the next refresh works: no chat of the list before stays", () => inbox({}, async ({ page, look }) => {
  const mend = await breaking(page, favourites);
  await page.locator("nav a").nth(2).click();
  await listCut(page).waitFor({ timeout: 3000 });
  mend();
  await look();
  await listCut(page).waitFor({ state: "detached", timeout: 3000 });
  assert.equal(await names(page), "");
}));

test("a refresh fails before the filter answers: its chats are shown, and so are the words about the failure", () => inbox({ favorite: true }, async ({ page, holding, look, release }) => {
  await holding(favourites, () => page.locator("nav a").nth(2).click());
  const mend = await breaking(page, favourites);
  await look();
  await listCut(page).waitFor({ timeout: 3000 });
  await release();
  assert.deepEqual([await names(page), await listCut(page).count()], ["A", 1]);
  mend();
  await look();
  await listCut(page).waitFor({ state: "detached", timeout: 3000 });
  assert.equal(await names(page), "A");
}));

test("a list from before does not hide that a newer one failed", () => inbox({}, async ({ page, holding, look, release }) => {
  await holding(list, look);
  const mend = await breaking(page, list);
  // The saved star asks for the list again.
  await page.getByRole("button", { name: say.star.en }).click();
  await listCut(page).waitFor({ timeout: 3000 });
  await release();
  assert.equal(await listCut(page).count(), 1, "the failure is still said");
  mend();
  await look();
  await listCut(page).waitFor({ state: "detached", timeout: 3000 });
  await starred(page, 1);
}));

test("an older look at a chat does not hide that a newer one failed", () => inbox({}, async ({ page, holding, look, release }) => {
  // The first look of a chat that is opened again and the one when somebody comes back to the tab are on their way together.
  await holding(thread, () => reopened(page));
  const mend = await breaking(page, thread);
  await look();
  await cut(page).waitFor({ timeout: 3000 });
  await release();
  assert.equal(await cut(page).count(), 1, "the failure is still said");
  assert.ok(await page.locator("ol").getByText("PRIVATE words 1").isVisible());
  mend();
  await cut(page).waitFor({ state: "detached", timeout: 6000 });
}));

test("a look from before a chat was opened again does not take back its saved star", () => inbox({}, async ({ page, holding, look, release }) => {
  await holding(thread, look);
  const fresh = page.waitForResponse(response => thread(new URL(response.url())) && response.request().method() === "GET");
  await reopened(page);
  await fresh;
  await page.waitForTimeout(300);
  const sent = [], waiting = [];
  page.on("request", request => { if (thread(new URL(request.url())) && request.method() === "PATCH" && "favorite" in request.postDataJSON()) sent.push(request.postDataJSON().favorite); });
  // Keeps the next looks away, so that none of them can repair the star first.
  await page.route(thread, async route => {
    if (route.request().method() === "GET") await new Promise(done => waiting.push(done));
    await route.fallback().catch(() => {});
  });
  const star = page.getByRole("button", { name: say.star.en });
  await star.click();
  await pressed(page, true);
  await starred(page, 1);
  await release();
  assert.equal(await star.getAttribute("aria-pressed"), "true");
  await star.click();
  await pressed(page, false);
  for (const done of waiting) done();
  assert.deepEqual(sent, [true, false], "the second press takes the star away");
}));

for (const refused of [false, true])
  test(`a star that is still being saved stays locked when its chat is opened again, then shows what the server ${refused ? "refused" : "saved"}`, () => inbox({}, async ({ page }) => {
    let answer;
    const waits = new Promise(done => { answer = done; });
    await page.route(thread, async route => {
      if (route.request().method() === "GET") return route.abort("connectionreset").catch(() => {});
      if (!("favorite" in route.request().postDataJSON())) return route.fallback();
      await waits;
      return refused ? route.fulfill({ status: 503, json: { error: "unavailable" } }) : route.fallback();
    });
    const star = page.getByRole("button", { name: say.star.en });
    await star.click();
    await pressed(page, true);
    await reopened(page);
    assert.deepEqual([await star.isDisabled(), await star.getAttribute("aria-pressed")], [true, "true"], "one press at a time");
    answer();
    // No look at this chat works here, so only the answer itself can open the lock.
    await page.locator(`main button[aria-pressed="${!refused}"]:enabled`).waitFor({ timeout: 3000 });
  }));

for (const [problem, status] of [["denied", 403], ["other_account", 409]])
  test(`review: a superseded filter reports ${problem} while a successful star reply is held`, () => inbox({}, async ({ page, context, cleared }) => {
    const saved = Promise.withResolvers(), starReply = Promise.withResolvers();
    const refused = Promise.withResolvers(), filterReply = Promise.withResolvers();
    const otherReads = Promise.withResolvers();
    let changed = false;
    await page.route(url => thread(url) || list(url), async route => {
      const request = route.request(), url = new URL(request.url());
      if (request.method() === "PATCH" && thread(url) && "favorite" in request.postDataJSON()) {
        const response = await route.fetch();
        saved.resolve(response.status());
        await starReply.promise;
        return route.fulfill({ response }).catch(() => {});
      }
      if (!changed || request.method() !== "GET") return route.fallback();
      if (favourites(url)) {
        const response = await route.fetch();
        refused.resolve({ status: response.status(), error: (await response.json()).error });
        await filterReply.promise;
        return route.fulfill({ response }).catch(() => {});
      }
      await otherReads.promise;
      return route.abort().catch(() => {});
    });
    try {
      await page.getByRole("button", { name: say.star.en }).click();
      await pressed(page, true);
      assert.equal(await saved.promise, 200);
      await reopened(page);
      assert.ok(await page.getByRole("button", { name: say.star.en }).isDisabled());
      if (problem === "denied") await allow(send);
      else await context.addCookies(await shopper.cookies());
      changed = true;
      await page.getByRole("link", { name: /^Favourites/ }).click();
      assert.deepEqual(await refused.promise, { status, error: problem });
      await page.getByRole("link", { name: /^All \(/ }).click();
      const filterArrives = page.waitForResponse(response => favourites(new URL(response.url())) && response.status() === status);
      filterReply.resolve();
      await filterArrives;
      await cleared(problem, "the refused filter stopped the inbox");
      const starArrives = page.waitForResponse(response => thread(new URL(response.url())) && response.request().method() === "PATCH");
      starReply.resolve();
      assert.equal((await starArrives).status(), 200);
      await cleared(problem, "the saved star did not restore the inbox");
    } finally {
      starReply.resolve();
      filterReply.resolve();
      otherReads.resolve();
    }
  }));

test("review: reopening keeps the pending star while the server still reports the earlier value", () => inbox({}, async ({ page }) => {
  const save = Promise.withResolvers();
  await page.route(thread, async route => {
    if (route.request().method() === "PATCH" && "favorite" in route.request().postDataJSON()) await save.promise;
    return route.fallback().catch(() => {});
  });
  const star = page.getByRole("button", { name: say.star.en });
  try {
    await star.click();
    await pressed(page, true);
    await page.locator(`a[data-chat="${B}"]`).click();
    await page.locator("ol").getByText("PRIVATE words 2").waitFor();
    const refreshed = page.waitForResponse(response => thread(new URL(response.url())) && response.request().method() === "GET");
    await page.locator(`a[data-chat="${A}"]`).click();
    assert.equal((await (await refreshed).json()).result.conversation.favorite, false);
    await page.waitForLoadState("networkidle");
    assert.deepEqual([await star.isDisabled(), await star.getAttribute("aria-pressed")], [true, "true"]);
    save.resolve();
    await page.locator('main button[aria-pressed="true"]:enabled').waitFor();
    await starred(page, 1);
  } finally { save.resolve(); }
}));

for (const width of [390, 1366])
  test(`a chat that was read leaves the unread list as soon as it is closed or another one is opened (${width})`, () => inbox({ lang: "ar", width, chat: "" }, async ({ page }) => {
    for (const [n, chat] of chats.entries()) assert.ok((await shopper.request.post(`${origin}/api/messages/${chat}`, { headers: { Origin: origin, "X-Souqak-Account": people.shopper.accountId },
      data: { key: randomUUID(), text: "PRIVATE news " + n, files: [] } })).ok(), "something new in both");
    await page.locator("nav a").nth(1).click();
    await page.locator("nav a[aria-current]").filter({ hasText: "(2)" }).waitFor();
    await page.locator(`a[data-chat="${A}"]`).click();
    await page.locator("nav a").nth(1).filter({ hasText: "(1)" }).waitFor({ state: "attached" });
    assert.equal(await names(page), "B,A", "the open chat stays while somebody reads it");
    if (width === 390) await page.goBack(); else await page.locator(`a[data-chat="${B}"]`).click();
    await page.locator(`a[data-chat="${A}"]`).waitFor({ state: "detached", timeout: 3000 });
    assert.equal(await names(page), "B");
  }));
