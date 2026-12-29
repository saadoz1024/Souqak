// SUP-023. The supplier reads the stored chats of one store, with the true unread marks, and can send nothing.
// After a build: SOUQAK_MESSAGES=1 node tools/app-local.mjs <free port> tools/checks/supplier-messages.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { addChats, addStores, read, send } from "../../tests/fixtures/supplier-chats.mjs";
import { addSuppliers } from "../../tests/fixtures/supplier-people.mjs";
import { openBrowser } from "./supplier-browser.mjs";

const path = "/supplier/messages", list = path + "?store=sup-one";
/** S008 draws one line of the last message on a computer, and the whole message on a phone. */
const preview = width => width < 900 ? "" : "[data-chat] > span > span > bdi";
const secrets = /SECRET-OTHER-STORE|SECRET-NO-PART/;

export default async function check({ origin, as, database, addPerson }) {
  assert.equal(process.env.SOUQAK_MESSAGES, "1", "this check needs the messages switched on");
  const admin = (sql, values) => as(null, sql, values);
  const world = await addSuppliers({ as, database });
  await addStores(admin);
  const held = ["supplier.order.read", "supplier.quote.read", read];
  const cast = { arabic: { "sup-one": held },
    // May also send, and works in other stores, one of them a vendor's.
    english: { "sup-one": [...held, send], "sup-empty": held, "trader-5": ["vendor.order.read", read, send] },
    colleague: { "sup-one": held }, leaver: { "sup-one": held }, broken: { "sup-one": held }, blank: { "sup-blank": held },
    alerts: { "sup-one": ["supplier.order.read", "supplier.quote.read"] }, bare: { "sup-one": [read] },
    split: { "sup-empty": [read], "sup-one": ["supplier.order.read"] } };
  for (const [name, works] of Object.entries(cast)) {
    world.people[name] = await addPerson("chat" + name);
    for (const [store, rights] of Object.entries(works)) await admin("INSERT INTO souqak.memberships VALUES ($1,$2,true,$3)", [world.people[name].accountId, store, rights]);
  }
  const { actor, trader, say, chats } = await addChats({ admin, database, world, readers: ["arabic", "english", "colleague", "leaver", "broken"].map(name => world.people[name]) });
  // Nobody without the right is told. So this person gets a stored alert written for them, as if something had gone wrong before.
  const [{ id: alert }] = await admin(`INSERT INTO souqak.notifications (person_id, merchant_id, permission, kind, subject_id, vals, step, caused_by, at)
    SELECT $1, merchant_id, 'supplier.order.read', kind, subject_id, vals, step, caused_by, at FROM souqak.notifications
    WHERE person_id = $2 AND merchant_id = 'sup-one' AND subject_id = $3 LIMIT 1 RETURNING id`, [world.people.alerts.accountId, world.people.arabic.accountId, chats.three]);

  const { open, sound, shot, run } = await openBrowser({ origin, world });
  const messages = async () => (await admin("SELECT count(*)::int AS n FROM messaging.messages"))[0].n;
  const written = await messages();
  /** What the cases below let a trader write. */
  let said = 0;

  /** Everything the page asks for. Only reading, the read mark and the star may leave it. */
  function watch({ page, errors }) {
    const seen = [];
    page.on("request", sent => {
      const { pathname, searchParams } = new URL(sent.url()), method = sent.method();
      seen.push([method, pathname, sent.postData()].filter(Boolean).join(" "));
      if (pathname === "/api/messages" && (searchParams.has("kind") || searchParams.has("id"))) errors.push("This screen looked up a subject: " + sent.url());
      if (pathname.startsWith("/api/files")) errors.push("This screen asked about files: " + pathname);
      if (method === "GET" || method === "HEAD") return;
      const body = method === "PATCH" && /^\/api\/messages\/[0-9a-f-]{36}$/.test(pathname) ? sent.postDataJSON() : null;
      if (!body || Object.keys(body).length !== 1 || !(Number.isInteger(body.read) || typeof body.favorite === "boolean")) errors.push(`This screen sent ${method} ${pathname} ${sent.postData()}`);
    });
    return seen;
  }
  /** The refusals that a case is about also stand in the console. Every other line stays an error. */
  const expect = ({ errors }, status) => { const rest = errors.filter(line => !line.includes(`status of ${status} `)); errors.splice(0, errors.length, ...rest); };
  const rows = page => page.locator("[data-chat]").evaluateAll(all => all.map(one => [one.dataset.chat, Number(one.querySelector(":scope > span:last-child > .spoken")?.parentElement.lastChild.textContent ?? 0)]));
  const until = async (page, wanted, get, what) => {
    let seen;
    for (let tries = 0; tries < 80; tries++) {
      seen = await get();
      if (JSON.stringify(seen) === JSON.stringify(wanted)) return;
      await page.waitForTimeout(100);
    }
    assert.deepEqual(seen, wanted, what);
  };
  const marks = (page, three, one, none, what) => until(page, [[chats.three, three], [chats.one, one], [chats.none, none]], () => rows(page), what);
  const ask = (page, address) => page.evaluate(async address => { const answer = await fetch(address); return { status: answer.status, ...await answer.json() }; }, address);
  const api = (page, id = "", store = "sup-one") => ask(page, `/api/messages${id && "/" + id}?business=${store}`);
  const writing = page => page.locator("main textarea, main input[type=file], main form:not([role=search]), main button[type=submit], main [contenteditable]").count();
  const refusedPage = async (page, what) => {
    assert.match(await page.locator("main").innerText(), /do not have the right/, what);
    assert.equal(await page.locator("main [data-chat]").count(), 0);
    assert.doesNotMatch(await page.content(), secrets);
    assert.ok(!(await page.content()).includes("waiting for the offer"));
  };

  const journey = (name, lang, width) => async () => {
    const at = await open(name, lang, width), { page, go } = at, side = lang === "ar" ? 0 : 1, asked = watch(at);
    // From the orders through the menu, which keeps the store.
    await go("/supplier/orders?store=sup-one");
    if (width < 1100) await page.locator('button[aria-controls="side-menu"]').click();
    await page.locator("#side-menu").getByRole("link", { name: ["الرسائل", "Messages"][side], exact: true }).click();
    await page.waitForURL(origin + list);
    await at.ready();
    const title = page.locator("main h1 + p"), tabs = () => page.locator("main nav a b").allInnerTexts();
    await marks(page, 3, 1, 0, "the unread marks of this person");
    assert.equal(await title.innerText(), ["لديك 4 رسائل غير مقروءة", "You have 4 unread messages"][side]);
    assert.deepEqual(await tabs(), ["(3)", "(2)", "(0)"], "all, unread and favourite chats");
    assert.deepEqual((await api(page, "unread")).result, { conversations: 2, messages: 4 });
    await sound(page, width, "main", preview(width));
    await shot(page, `list-${lang}-${width}`);

    // Open the chat with three unread messages.
    await page.locator(`[data-chat="${chats.three}"]`).click();
    await page.waitForURL(url => url.searchParams.get("chat") === chats.three && url.searchParams.get("store") === "sup-one");
    const stream = page.locator("main ol");
    await stream.waitFor();
    assert.equal(await stream.locator(":scope > li").count(), 4);
    for (const words of ["نحتاج 12 كرسيًا", "استلمنا طلبك", "Great, waiting for the offer."]) assert.ok((await stream.innerText()).includes(words), words);
    await page.getByText(["يمكنك قراءة هذه المحادثة فقط.", "You can only read this chat."][side]).waitFor();
    assert.equal(await writing(page), 0, "no field, file or send button");
    // Pasted, dropped or typed with Enter: nothing takes it.
    await page.locator("main [role=region]").focus();
    await page.keyboard.type("not a message");
    await page.keyboard.press("Enter");
    await page.evaluate(() => {
      const data = new DataTransfer();
      data.setData("text/plain", "not a message");
      data.items.add(new File(["x"], "x.pdf", { type: "application/pdf" }));
      const target = document.querySelector("main [role=region]");
      target.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true }));
      target.dispatchEvent(new DragEvent("drop", { dataTransfer: data, bubbles: true, cancelable: true }));
    });
    // Read to its end, so the marks go away: in the title, in the list and in the thread.
    await until(page, ["لديك رسالة واحدة غير مقروءة", "You have 1 unread message"][side], () => title.textContent(), "the title");
    await marks(page, 0, 1, 0, "the list after reading");
    await until(page, ["(3)", "(1)", "(0)"], tabs, "the tabs after reading");
    await sound(page, width, "main", preview(width));
    await shot(page, `thread-${lang}-${width}`);
    await page.reload();
    await at.ready();
    await stream.waitFor();
    await marks(page, 0, 1, 0, "the list after a reload");
    assert.equal(await title.textContent(), ["لديك رسالة واحدة غير مقروءة", "You have 1 unread message"][side]);
    assert.equal((await api(page, chats.three)).result.conversation.unread, 0);
    assert.deepEqual((await api(page, "unread")).result, { conversations: 1, messages: 1 });

    // A second person of the same store has read nothing yet.
    const colleague = await open("colleague", lang, width);
    await colleague.go(list);
    await marks(colleague.page, 3, 1, 0, "the marks of a colleague stay");
    assert.deepEqual((await api(colleague.page, "unread")).result, { conversations: 2, messages: 4 });
    assert.deepEqual(colleague.errors, []);
    await colleague.context.close();

    // The star is the person's own mark.
    const star = page.getByRole("button", { name: ["محادثة مفضلة", "Favourite chat"][side] });
    await star.click();
    await until(page, "true", () => star.getAttribute("aria-pressed"), "the star");
    // Back to the list, then only the unread ones.
    await page.goBack();
    await page.waitForURL(origin + list);
    const tab = page.locator("main nav a").nth(1);
    await tab.click();
    await until(page, [[chats.one, 1]], () => rows(page), "only the unread chat");
    await shot(page, `unread-${lang}-${width}`);
    assert.ok(asked.includes(`PATCH /api/messages/${chats.three} {"read":4}`), "the read mark was sent");
    assert.ok(!asked.some(line => line.startsWith("POST")), "nothing was posted");
    assert.equal(await page.getByText("SECRET").count(), 0);
    return at;
  };

  await run({
    "journey ar 1366": journey("arabic", "ar", 1366), "journey en 390": journey("english", "en", 390),
    async "chats of the person's other store and without this store open by no direct id"() {
      const at = await open("colleague", "en"), { page, go } = at;
      watch(at);
      for (const id of [chats.otherStore, chats.noPart, randomUUID()]) {
        await go(`${list}&chat=${id}`);
        await page.getByText("This chat is no longer available to you.").waitFor();
        await marks(page, 3, 1, 0, "the own chats stay as they are, for a colleague too");
        assert.doesNotMatch(await page.content(), secrets);
        assert.deepEqual(await api(page, id), { status: 404, error: "missing" });
      }
      assert.deepEqual((await api(page, "unread")).result, { conversations: 2, messages: 4 });
      for (const store of ["sup-empty", "trader-5"]) assert.equal((await api(page, "", store)).status, 403);
      expect(at, 404);
      expect(at, 403);
      return at;
    },
    async "with several stores each shows its own chats, and a vendor's store is refused"() {
      const at = await open("english", "en"), { page, go } = at;
      watch(at);
      await go(path);
      const offered = await page.locator('main a[href*="store="]').evaluateAll(all => all.map(one => one.getAttribute("href")).sort());
      assert.deepEqual(offered, ["sup-empty", "sup-one"].map(id => `${path}?store=${id}`));
      await shot(page, "choice");
      await page.locator(`main a[href="${path}?store=sup-empty"]`).click();
      await page.waitForURL(url => url.searchParams.get("store") === "sup-empty");
      await at.ready();
      await until(page, [[chats.otherStore, 1]], () => rows(page), "only the chat of this store");
      for (const store of ["trader-5", "mill"]) {
        await go(`${path}?store=${store}&chat=${chats.noPart}`);
        await refusedPage(page, store);
      }
      return at;
    },
    async "the right to alerts alone opens no list, count or thread"() {
      const at = await open("alerts", "en", 390), { page, go } = at;
      watch(at);
      for (const more of ["", `&chat=${chats.three}`, `&chat=${chats.three}&alert=${alert}`, "&show=unread"]) {
        await go(list + more);
        await refusedPage(page, more);
      }
      await shot(page, "refused");
      await go(`/supplier/notifications?store=sup-one&alert=${alert}`);
      assert.equal(await page.locator(`main a[href*="${chats.three}"]`).count(), 0, "the alert leads to no chat");
      for (const id of ["", "unread", chats.three]) assert.deepEqual(await api(page, id), { status: 403, error: "denied" });
      expect(at, 403);
      return at;
    },
    async "the right to messages without any supplier's right is refused"() {
      const at = await open("bare", "en"), { page, go } = at;
      for (const one of [path, list, `${list}&chat=${chats.three}`]) { await go(one); await refusedPage(page, one); }
      const other = await open("split", "en");
      for (const one of [path, list, path + "?store=sup-empty"]) { await other.go(one); await refusedPage(other.page, "rights of two stores: " + one); }
      assert.deepEqual(other.errors, []);
      await other.context.close();
      return at;
    },
    async "an address with two stores is refused, also through the old address"() {
      // This person has one store only, which an address without a store would open.
      const at = await open("colleague", "en"), { page, go } = at, two = "?store=sup-one&store=sup-empty";
      watch(at);
      for (const one of [path + two, `${path}${two}&chat=${chats.three}`, `${path}${two}&about=quote&kind=quote&id=${randomUUID()}`, "/supplier/conversations" + two]) {
        await go(one);
        assert.ok(page.url().startsWith(origin + path + two), page.url());
        await refusedPage(page, one);
      }
      return at;
    },
    async "a store without chats says so"() {
      const at = await open("blank", "ar", 390), { page, go } = at;
      watch(at);
      await go(path);
      await page.waitForURL(origin + path + "?store=sup-blank");
      await page.getByText("لا محادثات بعد.").waitFor();
      await sound(page, 390, "main");
      await shot(page, "empty");
      return at;
    },
    async "a read that fails is not called an empty list"() {
      const at = await open("broken", "en"), { page, go } = at;
      await go(list);
      await page.route("**/api/messages?*", route => route.fulfill({ status: 503, json: { error: "unavailable" } }));
      await page.locator("main nav a").nth(2).click();
      await page.getByText("This did not work just now. Try again.").waitFor();
      assert.doesNotMatch(await page.locator("main").innerText(), /No chats yet|No favourite chats/);
      await shot(page, "failed");
      await page.unroute("**/api/messages?*");
      await page.getByRole("button", { name: "Try again" }).click();
      await page.getByText("No favourite chats yet.").waitFor();
      expect(at, 503);
      return at;
    },
    async "an address that would start a chat starts none, also through the old address"() {
      const at = await open("colleague", "en"), { page, go } = at, asked = watch(at);
      const quote = await world.quote("requested", 6);
      await go(`${list}&about=quote&kind=quote&id=${quote}`);
      assert.equal(page.url(), origin + list, "the subject leaves the address");
      await marks(page, 3, 1, 0, "the list alone");
      await page.locator(`[data-chat="${chats.none}"]`).click();
      await page.locator("main ol").waitFor();
      await page.goBack();
      await page.waitForURL(origin + list);
      assert.equal(await writing(page), 0);
      assert.equal(await page.locator("#chat-title").count(), 0, "no opening form");
      await go(`/supplier/conversations?store=sup-one&about=quote&kind=quote&id=${quote}&chat=${encodeURIComponent("../orders")}`);
      assert.equal(page.url(), origin + list);
      await go(`/supplier/conversations?store=sup-one&chat=${chats.none}&lang=en`);
      assert.equal(page.url(), `${origin}${list}&chat=${chats.none}`);
      await page.getByText("You can only read this chat.").waitFor();
      assert.ok(!asked.some(line => line.startsWith("POST")));
      return at;
    },
    async "nobody signed in is sent to sign in and back"() {
      const at = await open(null, "en"), { page } = at;
      await page.goto(`${origin}${list}&chat=${chats.three}`);
      await page.waitForURL(url => url.pathname === "/sign-in" && url.searchParams.get("next") === `${list}&chat=${chats.three}`);
      assert.ok(!(await page.content()).includes("waiting for the offer"));
      return at;
    },
    async "the vendor still has the field, and still asks about files"() {
      const at = await open("trader", "en"), { page } = at, asked = [];
      page.on("request", sent => asked.push(new URL(sent.url()).pathname));
      await page.goto(`${origin}/vendor/conversations?store=trader-1&chat=${chats.three}`);
      await page.locator("#message-text").waitFor();
      await page.waitForFunction(() => !!document.querySelector("main ol"));
      for (let tries = 0; tries < 50 && !asked.includes("/api/files/mine/message-attachment"); tries++) await page.waitForTimeout(100);
      assert.ok(asked.includes("/api/files/mine/message-attachment"));
      return at;
    },
  }, {
    async "a new message arrives while the page is open"() {
      const at = await open("colleague", "en"), { page, go } = at;
      await go(list);
      await marks(page, 3, 1, 0, "before");
      await say(actor(trader, "trader-3"), chats.none, "One more question.");
      said++;
      await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
      await until(page, [[chats.none, 1], [chats.three, 3], [chats.one, 1]], () => rows(page), "it moves up with its mark");
      return at;
    },
    async "the right taken away while a chat is open"() {
      const at = await open("leaver", "en"), { page, go } = at;
      await go(`${list}&chat=${chats.three}`);
      await page.locator("main ol").waitFor();
      await admin("UPDATE souqak.memberships SET permissions = array_remove(permissions, $2) WHERE user_id = $1", [world.people.leaver.accountId, read]);
      await page.getByText("You do not have the right to do this.").waitFor();
      assert.equal(await page.locator("main [data-chat], main ol").count(), 0);
      assert.ok(!(await page.locator("main").innerText()).includes("waiting for the offer"));
      await shot(page, "withdrawn");
      await page.reload();
      await at.ready();
      await refusedPage(page, "after a reload");
      expect(at, 403);
      return at;
    },
    async "another account signs in while a chat is open"() {
      const at = await open("broken", "en"), { page, go, context } = at;
      await go(`${list}&chat=${chats.one}`);
      await page.locator("main ol").waitFor();
      const other = await open("alerts", "en"), cookies = await other.context.cookies();
      await other.context.close();
      await context.clearCookies();
      await context.addCookies(cookies);
      await page.getByText("Another account is signed in on this browser now.").waitFor();
      assert.equal(await page.locator("main [data-chat], main ol").count(), 0);
      expect(at, 409);
      return at;
    },
    async "the server cannot read the list: a failure, not an empty page"() {
      const at = await open("colleague", "en"), { page, go } = at;
      const name = "messaging.list_conversations(text,text,bigint,uuid,integer)";
      await admin(`REVOKE EXECUTE ON FUNCTION ${name} FROM sq_app`);
      try {
        await go(list);
        await page.getByText("This page could not be loaded just now.").waitFor();
        assert.doesNotMatch(await page.locator("main").innerText(), /No chats yet/);
      } finally { await admin(`GRANT EXECUTE ON FUNCTION ${name} TO sq_app`); }
      return at;
    },
    async "with messages off the page says so and shows no sample"() {
      process.env.SOUQAK_MESSAGES = "";
      try {
        const at = await open("colleague", "ar", 390), { page, go } = at;
        for (const one of [list, `${list}&chat=${chats.three}`, "/supplier/conversations?store=sup-one"]) {
          await go(one);
          await page.getByText("الرسائل غير متاحة هنا بعد.").waitFor();
          assert.equal(await page.locator("main [data-chat], main ol").count(), 0);
        }
        await shot(page, "off");
        const two = await open("english", "en");
        await two.go(path);
        await two.page.getByText("Messages are not available here yet.").waitFor();
        assert.equal(await two.page.locator('main a[href*="store="]').count(), 0, "no choice of a store");
        assert.deepEqual(two.errors, []);
        await two.context.close();
        return at;
      } finally { process.env.SOUQAK_MESSAGES = "1"; }
    },
    async "no case wrote a message besides that trader"() { assert.equal(await messages(), written + said); },
  });
}
