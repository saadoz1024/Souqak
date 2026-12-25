// S008, V036 and I006 in a real browser, signed in, on real conversations about real quotes. After `next build`:
//   SOUQAK_MESSAGES=1 SOUQAK_PICTURES=ready node tools/app-local.mjs 3163 tools/checks/messages.mjs
// The settings stand in supplier-browser.mjs. Sending files is not checked here: this app has no storage for messages.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { investorStore, setConsent } from "../../lib/server/investor.ts";
import { sendMessage, startConversation } from "../../lib/server/messages.ts";
import { addSuppliers } from "../../tests/fixtures/supplier-people.mjs";
import { openBrowser, out, widths } from "./supplier-browser.mjs";

const supplier = "/supplier/conversations", vendor = "/vendor/conversations", investor = "/investor/conversations";
const rights = ["business.message.read", "business.message.send"], nobody = "00000000-0000-4000-8000-000000000000";

/** The people and the quotes of the supplier's checks, and a chat with each of eleven traders. Every case that writes has one of its own. */
export async function addChats({ as, database, addPerson }) {
  const world = await addSuppliers({ as, database });
  world.people.investor = await addPerson("investor");
  await as(null, "INSERT INTO souqak.stores (id, active, kind, label) VALUES ('inv-one', true, 'investor', 'شركة تجريبية للاستثمار')");
  await as(null, "INSERT INTO souqak.memberships VALUES ($1,'inv-one',true,$2)", [world.people.investor.accountId, ["investor.compare"]]);
  await as(null, "UPDATE souqak.memberships SET permissions = permissions || $1::text[] WHERE user_id = ANY($2::text[])",
    [rights, ["supplier", "supplierEmpty", "supplierTwo", "trader", "investor"].map(name => world.people[name].accountId)]);
  const actor = (name, store, permissions = rights) => {
    const { accountId } = world.people[name], identity = { personId: accountId, businessId: store };
    return { accountId, merchantId: store, memberships: [{ userId: accountId, merchantId: store, active: true, permissions }],
      query: (sql, values) => database.query(identity, sql, values), transaction: work => database.transaction(identity, work) };
  };
  const good = answer => { if (!answer.ok) throw Error("Test chat: " + JSON.stringify(answer)); return answer.value; };
  const say = async (name, store, chat, text) => good(await sendMessage(actor(name, store), chat, { key: randomUUID(), text }));
  const chats = {};
  for (const [n, name] of ["long", "unread", "send", "lost", "session", "account", "draft", "draftTwo", "star", "phone", "offline"].entries()) {
    const store = `trader-${n + 1}`, id = await world.quote("requested", n);
    chats[name] = good(await startConversation(actor("trader", store), { subject: { kind: "quote", id }, key: randomUUID(), text: `سؤال عن العرض ${n + 1}` })).conversation;
  }
  // An investor may write to a store only while it agrees to be shown to investors, and gets the id of the chat by looking at the store.
  // So both happen here with the app's own functions: a row in investor_chats alone opens nothing.
  world.people.investorTwo = await addPerson("investorTwo");
  await as(null, "INSERT INTO souqak.stores (id, active, kind, label) VALUES ('inv-two', true, 'investor', 'Second invented investor')");
  await as(null, "INSERT INTO souqak.memberships VALUES ($1,'inv-two',true,$2)", [world.people.investorTwo.accountId, [...rights, "investor.store.read"]]);
  const consent = ["vendor.investment.read", "vendor.investment.consent"], about = {};
  /** Investors have a switch of their own. It is on only while the test data is written, so these checks start as before. */
  const switched = async work => { const was = process.env.SOUQAK_INVESTOR_FIGURES; process.env.SOUQAK_INVESTOR_FIGURES = "1"; try { return good(await work()); } finally { if (was === undefined) delete process.env.SOUQAK_INVESTOR_FIGURES; else process.env.SOUQAK_INVESTOR_FIGURES = was; } };
  const agree = (store, sales, revision) => switched(() => setConsent(actor("trader", store, consent), { sales, growth: false, orders: false, products: false, revision }));
  for (const [name, store] of [["look", "trader-2"], ["act", "trader-3"]]) {
    await as(null, "UPDATE souqak.memberships SET permissions = permissions || $1::text[] WHERE user_id = $2 AND merchant_id = $3", [consent, world.people.trader.accountId, store]);
    await agree(store, true, "0");
    about[name] = "?store=inv-two&about=investment&id=" + (await switched(() => investorStore(actor("investorTwo", "inv-two", ["investor.store.read"]), store, { days: "30" }))).chat;
  }
  // Longer than the fifty messages of one page.
  for (let n = 2; n <= 60; n++) await say(...(n % 3 ? ["trader", "trader-1"] : ["supplier", "sup-one"]), chats.long, `رسالة رقم ${n}`);
  return { ...world, actor, say, chats, about, agree };
}

export default async function check({ origin, as, addPerson }) {
  assert.equal(process.env.SOUQAK_MESSAGES, "1", "start this with SOUQAK_MESSAGES=1");
  const database = await globalThis.souqakDatabase, world = await addChats({ as, database, addPerson }), { chats } = world;
  const { open, rest, sound, firstBytes, run, sessions } = await openBrowser({ origin, world });
  const cases = {};
  const list = supplier + "?store=sup-one", at = name => `${list}&chat=${chats[name]}`;
  const row = (page, name) => page.locator(`a[data-chat="${chats[name]}"]`), box = page => page.locator("#message-text");
  const bubble = (page, text) => page.getByRole("region", { name: "الرسائل", exact: true }).locator("li p").getByText(text, { exact: true });
  const chosen = page => new URL(page.url()).searchParams.get("chat");
  const press = (page, name) => page.getByRole("button", { name, exact: true });
  /** What is wrong with an open chat as it meets the eye, before anybody scrolls. */
  const faults = page => page.evaluate(() => {
    const at = e => e.getBoundingClientRect(), title = document.getElementById("chat-title"), panel = title.closest("section"), wrong = [];
    const below = Math.round(at(document.getElementById("message-text").closest("form")).bottom - innerHeight);
    if (below > 0) wrong.push(`the field to answer ends ${below} px below the window`);
    if (at(title).top < 0) wrong.push("the name lies above the window");
    const head = Math.round(at(panel.querySelector("header")).height), name = Math.round(at(title).width);
    if (head > 190 || name < 90) wrong.push(`the head is ${head} px high and leaves the name ${name} px`);
    // A number such as Q-2026-00013 stays in one piece.
    for (const words = document.createTreeWalker(title.nextElementSibling, NodeFilter.SHOW_TEXT); words.nextNode();) for (const { 0: number, index } of words.currentNode.data.matchAll(/\S+-\S+/g)) {
      const range = new Range(); range.setStart(words.currentNode, index); range.setEnd(words.currentNode, index + number.length);
      if (new Set([...range.getClientRects()].map(({ top }) => Math.round(top))).size > 1) wrong.push(number + " is split");
    }
    return wrong;
  });
  /** Names and last messages that do not start at the side of the page, or that lost their beginning because they are too long. */
  const astray = page => page.evaluate(() => [...document.querySelectorAll("a[data-chat] bdi, #chat-title bdi")].filter(e => e.checkVisibility()).filter(e => {
    const room = e.closest("#chat-title, a[data-chat] > span").getBoundingClientRect(), range = new Range();
    range.selectNodeContents(e); const all = range.getBoundingClientRect();
    range.setEnd(e.firstChild, 1); const first = range.getBoundingClientRect();
    if (first.left < room.left - 1 || first.right > room.right + 1) return true;
    return all.width <= room.width && Math.abs(getComputedStyle(document.body).direction === "rtl" ? all.right - room.right : all.left - room.left) > 1;
  }).map(e => e.textContent));
  /** An open chat, and what is sent to it from now on. */
  async function enter(name, person = "supplier", lang = "ar", width = 1440) {
    const here = await open(person, lang, width), { page } = here, posts = [];
    page.on("request", request => request.method() === "POST" && request.url().endsWith("/api/messages/" + chats[name] + new URL(request.url()).search) && posts.push(request.postDataJSON()));
    await here.go(at(name)); await box(page).waitFor(); await rest(page);
    return { ...here, posts };
  }

  for (const lang of ["ar", "en"]) for (const width of widths) cases[`look-${lang}-${width}`] = async () => {
    const here = await open("supplier", lang, width), { page } = here;
    await here.go(list);
    assert.equal(await page.locator("html").getAttribute("dir"), lang === "ar" ? "rtl" : "ltr");
    assert.equal(await page.locator("a[data-chat]").count(), 11);
    if (out) await page.screenshot({ path: `${out}/S008-list-${lang}-${width}.png` });
    assert.deepEqual(await astray(page), []);
    await sound(page, width, "main");
    await here.go(at("long")); await box(page).waitFor(); await rest(page);
    if (out) await page.screenshot({ path: `${out}/S008-${lang}-${width}.png` });
    assert.deepEqual([...await faults(page), ...await astray(page)], []);
    // On a phone the chat takes the place of the list.
    assert.equal(await row(page, "long").isVisible(), width > 500);
    assert.equal(await page.locator("#chat-title").innerText(), "متجر الخليج للأثاث المنزلي");
    await sound(page, width, "main");
    return here;
  };
  for (const lang of ["ar", "en"]) for (const width of [1440, 390]) cases[`look-others-${lang}-${width}`] = async () => {
    const trader = await open("trader", lang, width);
    await trader.go(`${vendor}?store=trader-1&chat=${chats.long}`); await box(trader.page).waitFor(); await rest(trader.page);
    if (out) await trader.page.screenshot({ path: `${out}/V036-${lang}-${width}.png` });
    assert.deepEqual([...await faults(trader.page), ...await astray(trader.page)], []);
    assert.equal(await trader.page.locator("main").getByRole("link", { name: lang === "ar" ? "إنشاء عرض سعر" : "Create a quote" }).count(), 0, "only a supplier writes a quote from here");
    await sound(trader.page, width, "main"); assert.deepEqual(trader.errors, []); await trader.context.close();
    const here = await open("investor", lang, width);
    await here.go(investor); await here.page.getByText(lang === "ar" ? "لا محادثات بعد" : "No chats yet").waitFor();
    assert.match(here.page.url(), /store=inv-one/);
    if (out) await here.page.screenshot({ path: `${out}/I006-${lang}-${width}.png` });
    await sound(here.page, width, "main");
    // The investor's menu leads on from here, on a phone behind its button.
    const way = here.page.locator('a[href^="/investor/stores"]').filter({ visible: true });
    if (width < 1100) { assert.equal(await way.count(), 0); await here.page.locator('button[aria-controls="side-menu"]').click(); }
    await way.first().waitFor();
    return here;
  };
  for (const [lang, width] of [["ar", 1440], ["en", 1440], ["ar", 390], ["en", 390]]) cases[`look-investor-chat-${lang}-${width}`] = async () => {
    const here = await open("investorTwo", lang, width), { page } = here;
    await here.go(investor + world.about.look); await box(page).waitFor(); await rest(page);
    if (out) await page.screenshot({ path: `${out}/I006-chat-${lang}-${width}.png` });
    assert.deepEqual([...await faults(page), ...await astray(page)], []);
    await sound(page, width, "main");
    return here;
  };
  // The investor writes first, the store answers, and once the store has taken its consent back the investor only reads.
  cases["act-investor"] = async () => {
    const here = await open("investorTwo"), { page } = here, only = page.getByText("يمكنك قراءة هذه المحادثة فقط.");
    await here.go(investor + world.about.act); await box(page).fill("هل يمكنني رؤية خطتكم؟"); await rest(page); await box(page).press("Enter");
    await page.waitForURL(url => url.searchParams.has("chat"));
    await bubble(page, "هل يمكنني رؤية خطتكم؟").waitFor();
    await world.say("trader", "trader-3", chosen(page), "أهلًا، نعم");
    await page.reload(); await bubble(page, "أهلًا، نعم").waitFor(); await box(page).waitFor();
    assert.deepEqual([await bubble(page, "هل يمكنني رؤية خطتكم؟").count(), await only.count()], [1, 0]);
    await world.agree("trader-3", false, "1");
    await page.reload(); await bubble(page, "أهلًا، نعم").waitFor(); await only.waitFor();
    assert.equal(await box(page).count(), 0);
    return here;
  };
  // As high as a small laptop or a phone really shows a page, between its own bars. From 1100 on the side menu takes its part.
  for (const [width, height] of [[1366, 657], [1240, 900], [1100, 800], [901, 1024], [844, 390], [390, 664]]) cases[`look-low-${width}`] = async () => {
    const here = await open("supplier", width % 4 ? "ar" : "en", width), { page } = here;
    await page.setViewportSize({ width, height }); await here.go(at("long")); await box(page).waitFor(); await rest(page);
    if (out) await page.screenshot({ path: `${out}/S008-low-${width}.png` });
    assert.deepEqual(await faults(page), []);
    return here;
  };
  for (const lang of ["ar", "en"]) cases[`look-long-names-${lang}`] = async () => {
    const here = await open("supplier", lang), { page } = here;
    const long = { [chats.long]: "متجر الخليج للأثاث المنزلي والمكتبي وتجهيز الفنادق والمطاعم الكبيرة في الرياض", [chats.star]: "Najd Home Furniture and Office Interiors Trading Company of Riyadh" };
    const longer = (key, value) => value?.counterparty && long[value.id] ? { ...value, counterparty: { ...value.counterparty, name: { ar: long[value.id], en: long[value.id] } }, last: { ...value.last, text: long[value.id] } } : value;
    await page.route(url => url.pathname.startsWith("/api/messages"), async route => {
      if (route.request().method() !== "GET") return route.continue();
      const response = await route.fetch(), body = await response.text();
      await route.fulfill({ response, body: response.ok() ? JSON.stringify(JSON.parse(body, longer)) : body });
    });
    await here.go(list + "&show=favorite"); await page.getByRole("link", { name: lang === "ar" ? /^الكل/ : /^All/ }).click();
    for (const name of ["long", "star"]) {
      await row(page, name).getByText(long[chats[name]]).first().waitFor(); await row(page, name).click();
      await page.locator("#chat-title").getByText(long[chats[name]]).waitFor(); await rest(page);
      if (out) await page.screenshot({ path: `${out}/S008-names-${name}-${lang}.png` });
      assert.deepEqual(await astray(page), []);
    }
    return here;
  };

  cases["act-send"] = async () => {
    const here = await enter("send"), { page, posts } = here;
    await box(page).pressSequentially("السطر الأول"); await page.keyboard.press("Shift+Enter"); await box(page).pressSequentially("السطر الثاني");
    assert.deepEqual(posts, [], "Shift and Enter start a new line");
    await page.keyboard.press("Enter"); await bubble(page, "السطر الأول\nالسطر الثاني").waitFor();
    assert.deepEqual(posts.map(({ text }) => text), ["السطر الأول\nالسطر الثاني"]);
    assert.equal(await box(page).inputValue(), ""); assert.equal(await page.evaluate(() => document.activeElement.id), "message-text", "the next message can follow");
    await box(page).fill("مرة واحدة"); await press(page, "إرسال").dblclick(); await bubble(page, "مرة واحدة").waitFor(); await rest(page);
    assert.equal(posts.length, 2, "a double click sends once"); assert.equal(await bubble(page, "مرة واحدة").count(), 1);
    await press(page, "إرسال").click({ force: true }); await rest(page); assert.equal(posts.length, 2, "nothing written, nothing sent");
    // The other side reads it and answers, and the answer comes without a press.
    const trader = await open("trader"); await trader.go(`${vendor}?store=trader-3&chat=${chats.send}`);
    await bubble(trader.page, "مرة واحدة").waitFor(); await box(trader.page).fill("وصلت رسالتك"); await press(trader.page, "إرسال").click();
    await bubble(page, "وصلت رسالتك").waitFor(); assert.deepEqual(trader.errors, []); await trader.context.close();
    return here;
  };
  cases["act-read"] = async () => {
    const here = await open("supplier"), { page } = here, tab = name => page.getByRole("navigation", { name: "أي المحادثات" }).getByRole("link", { name });
    await here.go(list + "&show=unread");
    assert.match(await row(page, "unread").innerText(), /1/, "one message waits"); assert.ok((await row(page, "unread").innerText()).includes("Najd Home"));
    await row(page, "unread").dblclick(); await box(page).waitFor(); await rest(page);
    assert.equal(chosen(page), chats.unread);
    await here.go(list); assert.ok(!(await row(page, "unread").innerText()).includes("غير مقروءة"), "read stays read");
    await tab(/^المفضلة/).click(); await page.waitForURL(/show=favorite/);
    await page.goBack(); await page.waitForURL(url => !url.search.includes("show")); await tab(/^الكل/).and(page.locator('[aria-current="page"]')).waitFor();
    return here;
  };
  cases["act-star"] = async () => {
    const here = await enter("star"), { page } = here, star = page.getByRole("button", { name: "محادثة مفضلة" });
    await star.click(); await page.locator('main button[aria-pressed="true"]').waitFor(); await rest(page);
    await here.go(list + "&show=favorite"); assert.equal(await page.locator("a[data-chat]").count(), 1); await row(page, "star").click(); await star.waitFor(); await rest(page);
    assert.equal(await star.getAttribute("aria-pressed"), "true", "it is saved");
    await star.click(); await page.locator('main button[aria-pressed="false"]').waitFor();
    return here;
  };
  cases["act-find"] = async () => {
    const here = await open("supplier"), { page } = here, search = page.getByRole("searchbox", { name: "بحث في المحادثات" });
    await here.go(list); await search.fill("Najd"); await page.waitForURL(/find=Najd/); await row(page, "long").waitFor({ state: "detached" });
    assert.equal(await page.locator("a[data-chat]").count(), 1);
    await search.fill("لا أحد"); await page.getByText("لا محادثة بهذه الكلمات").waitFor();
    // In one chat, also in the messages that are not on the page.
    await here.go(at("long")); await box(page).waitFor(); await rest(page);
    const finder = page.getByRole("button", { name: "البحث في هذه المحادثة" });
    await finder.click(); await page.getByRole("searchbox", { name: "كلمات في هذه المحادثة" }).fill("رسالة رقم 7");
    await page.getByRole("status").getByText("الرسائل المطابقة: 1").waitFor();
    assert.equal(await page.getByRole("region", { name: "نتائج البحث" }).locator("li p").innerText(), "رسالة رقم 7");
    await page.keyboard.press("Escape"); await box(page).waitFor();
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute("aria-expanded")), "false", "back on the button that opened it");
    return here;
  };
  cases["act-earlier"] = async () => {
    const here = await enter("long"), { page } = here, said = page.getByRole("region", { name: "الرسائل", exact: true }).locator("ol > li"), first = bubble(page, "رسالة رقم 11");
    assert.equal(await said.count(), 50); assert.ok(await bubble(page, "رسالة رقم 60").isVisible());
    const earlier = press(page, "رسائل أقدم"); await earlier.scrollIntoViewIfNeeded(); await page.waitForTimeout(100);
    const place = () => first.evaluate(e => Math.round(e.getBoundingClientRect().top)), before = await place();
    await earlier.dblclick(); await said.nth(59).waitFor(); await rest(page);
    assert.equal(await said.count(), 60); assert.ok(Math.abs(await place() - before) < 60, "what was read stays where it was");
    assert.equal(await earlier.count(), 0, "nothing is older");
    return here;
  };
  cases["act-draft"] = async () => {
    const here = await enter("draft"), { page, posts } = here;
    await box(page).fill("لم أنتهِ بعد"); await row(page, "draftTwo").click(); await page.waitForURL(url => url.searchParams.get("chat") === chats.draftTwo); await box(page).waitFor();
    assert.equal(await box(page).inputValue(), "", "the other chat has words of its own");
    await row(page, "draft").click(); await page.waitForURL(url => url.searchParams.get("chat") === chats.draft); await box(page).waitFor();
    assert.equal(await box(page).inputValue(), "لم أنتهِ بعد"); assert.deepEqual(posts, []);
    return here;
  };
  cases["act-phone"] = async () => {
    const here = await open("supplier", "ar", 390), { page } = here, posts = [];
    page.on("request", request => request.method() === "POST" && posts.push(request.url()));
    await here.go(list); await row(page, "phone").tap(); await box(page).waitFor(); await rest(page);
    assert.equal(await page.locator("a[data-chat]").first().isVisible(), false, "the chat has the whole page");
    assert.equal(await page.evaluate(() => document.activeElement.id), "chat-title");
    await box(page).fill("سطر"); await box(page).press("Enter"); assert.equal(await box(page).inputValue(), "سطر\n", "on a phone the key makes a new line"); assert.deepEqual(posts, []);
    await press(page, "العودة إلى المحادثات").tap(); await row(page, "phone").waitFor(); await rest(page);
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute("data-chat")), chats.phone, "back where it was");
    await row(page, "phone").tap(); await box(page).waitFor(); await page.goBack(); await row(page, "phone").waitFor();
    assert.equal(chosen(page), null, "Back closes the chat");
    return here;
  };
  cases["act-keyboard"] = async () => {
    const here = await open("supplier", "en"), { page } = here;
    await here.go(list); await row(page, "long").focus(); await page.keyboard.press("Enter"); await box(page).waitFor(); await rest(page);
    const seen = [];
    for (let n = 0; n < 40 && !seen.some(([name]) => name === "Send"); n++) { await page.keyboard.press("Tab"); seen.push(await page.evaluate(() => { const e = document.activeElement; return [e.id || e.textContent.trim(), getComputedStyle(e).outlineStyle !== "none" || !!e.closest("label, form")]; })); }
    assert.ok(["Search this chat", "Favourite chat", "message-text", "Send"].every(name => seen.some(([text, ring]) => text === name && ring)), JSON.stringify(seen));
    return here;
  };
  cases["act-files-closed"] = async () => {
    const here = await enter("draftTwo"), { page } = here;
    await page.getByText("لا يمكن إرسال الملفات هنا بعد").waitFor();
    for (const name of ["إرفاق ملفات", "إرفاق صورة"]) assert.ok(await page.getByRole("button", { name }).evaluate(e => e.matches(":disabled, [aria-disabled=true]")), name);
    return here;
  };

  cases["trouble-lost-answer"] = async () => {
    const here = await enter("lost"), { page } = here, sent = [];
    await page.route(url => url.pathname === "/api/messages/" + chats.lost, async route => {
      if (route.request().method() !== "POST") return route.continue();
      sent.push(route.request().postDataJSON());
      if (sent.length > 1) return route.continue();
      await route.fetch(); // it arrived, but the answer never comes back
      await route.abort();
    });
    await box(page).fill("هل وصلت؟"); await press(page, "إرسال").click();
    await page.getByRole("alert").getByText("لا نعرف هل وصلت رسالتك").waitFor(); await rest(page);
    assert.ok(await box(page).evaluate(e => e.readOnly), "the words cannot change now");
    await press(page, "حاول مرة أخرى").click(); await page.waitForFunction(() => document.querySelector("#message-text").value === ""); await rest(page);
    assert.equal(sent.length, 2); assert.equal(sent[0].key, sent[1].key, "the same message again");
    await here.go(at("lost")); assert.equal(await bubble(page, "هل وصلت؟").count(), 1, "it was sent once");
    here.errors.length = 0;
    return here;
  };
  cases["trouble-session"] = async () => {
    const here = await enter("session"), { page, context } = here;
    await context.clearCookies({ name: /session/ }); await box(page).fill("كلمات لا تضيع"); await press(page, "إرسال").click();
    await page.getByRole("alert").getByText("انتهت جلستك").first().waitFor();
    const way = page.getByRole("link", { name: "سجّل الدخول في علامة تبويب جديدة" }); await way.waitFor();
    assert.ok((await way.getAttribute("href")).startsWith("/sign-in?ended=1&next=" + encodeURIComponent(supplier)));
    assert.equal(await box(page).inputValue(), "كلمات لا تضيع");
    // Signed in again, in another tab: the page goes on.
    await context.addCookies(sessions.get("supplier")); await press(page, "حاول مرة أخرى").first().click(); await way.waitFor({ state: "detached" });
    await press(page, "إرسال").click(); await bubble(page, "كلمات لا تضيع").waitFor();
    here.errors.length = 0;
    return here;
  };
  cases["trouble-other-account"] = async () => {
    const second = await open("supplierEmpty"); await second.context.close();
    const here = await enter("account"), { page, context } = here;
    await context.clearCookies({ name: /session/ }); await context.addCookies(sessions.get("supplierEmpty"));
    await box(page).fill("ليست رسالتي"); await press(page, "إرسال").click();
    await page.locator("main").getByText("سُجّل الدخول الآن بحساب آخر").waitFor();
    assert.equal(await page.locator("a[data-chat], #message-text").count(), 0, "nothing of the first person stays");
    const again = await open("supplier"); await again.go(at("account")); assert.equal(await bubble(again.page, "ليست رسالتي").count(), 0, "nothing was sent"); await again.context.close();
    here.errors.length = 0;
    return here;
  };
  cases["trouble-offline"] = async () => {
    const here = await enter("offline"), { page, context } = here, cut = page.getByRole("alert").getByText("انقطع الاتصال. قد تنقصك رسائل جديدة");
    await context.setOffline(true); await cut.waitFor(); assert.ok(await bubble(page, "سؤال عن العرض 11").isVisible(), "what was read stays");
    await context.setOffline(false); await cut.waitFor({ state: "detached" });
    here.errors.length = 0;
    return here;
  };

  const state = (person, where, words, name) => async () => {
    for (const lang of ["ar", "en"]) for (const width of [1440, 390]) {
      const here = await open(person, lang, width), { page } = here;
      await here.go(where); await page.locator("main").getByText(words[lang === "ar" ? 0 : 1]).first().waitFor();
      if (out) await page.screenshot({ path: `${out}/messages-${name}-${lang}-${width}.png` });
      assert.equal(await page.locator('main a[href^="/supplier/quotes/new"]').count(), 0, "no chat, no quote for it");
      await sound(page, width, "main"); assert.deepEqual(here.errors.filter(line => !/40[34]/.test(line)), []); await here.context.close();
    }
  };
  cases["state-empty"] = state("supplierEmpty", supplier, ["لا محادثات بعد", "No chats yet"], "empty");
  cases["state-denied"] = state("supplierReads", list, ["ليست لديك صلاحية لفتح هذه الصفحة", "You do not have the right to open this page"], "denied");
  cases["state-choose"] = state("supplierTwo", supplier, ["اختر المتجر", "Choose the store"], "choose");
  cases["state-missing"] = state("supplier", `${list}&chat=${nobody}`, ["لم تعد هذه المحادثة متاحة لك", "This chat is no longer available to you"], "missing");
  cases["state-guest"] = async () => {
    const here = await open(null), { page } = here;
    for (const where of [list, vendor + "?store=trader-1", investor]) {
      await page.goto(origin + where);
      await page.waitForURL(url => url.pathname === "/sign-in" && url.searchParams.get("next") === where);
    }
    return here;
  };
  cases["state-loading"] = async () => {
    const here = await open("supplier");
    assert.ok((await firstBytes(here.context, list)).includes("جارٍ التحميل"), "the first bytes already say that it loads");
    return here;
  };

  // Alone, because they change the whole app.
  await run(cases, {
    "state-closed": async () => {
      delete process.env.SOUQAK_MESSAGES;
      try { await state("supplier", list, ["الرسائل غير متاحة هنا بعد", "Messages are not available here yet"], "closed")(); }
      finally { process.env.SOUQAK_MESSAGES = "1"; }
    },
    "state-failed": async () => {
      const here = await open("supplier"), whole = globalThis.souqakDatabase;
      globalThis.souqakDatabase = Promise.reject(Error("Test: no database"));
      globalThis.souqakDatabase.catch(() => {});
      try { await here.go(list); await here.page.getByText("تعذّر تحميل هذه الصفحة الآن").waitFor(); }
      finally { globalThis.souqakDatabase = whole; }
      here.errors.length = 0;
      return here;
    },
  });
}
