// The team page for store applications in a real browser, signed in, on real applications.
//   SOUQAK_TEST_UPLOADS=1 node tools/app-local.mjs 3150 tools/checks/staff-applications.mjs      (after a build)
// Without SOUQAK_TEST_UPLOADS only "closed" has something to show. SOUQAK_STEPS, SOUQAK_SHOTS: see supplier-browser.mjs.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { POST as signIn } from "../../app/api/account/sign-in/route.ts";
import { addTeam, rights } from "../../tests/fixtures/staff-people.mjs";
import { openBrowser } from "./supplier-browser.mjs";

const at = "/staff/applications", widths = [1440, 1280, 1024, 768, 390, 360];
const pdf = Buffer.from("%PDF-1.7\nInvented document\n%%EOF\n");

export default async function check({ origin, people, as, addPerson, database, uploads }) {
  /** A real upload through the app's own handler. It needs the session of the person. */
  async function upload(person, name) {
    const { email, password } = Object.values(people).find(one => one.accountId === person.accountId), host = new URL(origin).host;
    const entered = await signIn(new Request(origin + "/api/account/sign-in", { method: "POST", headers: { host, origin, "content-type": "application/json" }, body: JSON.stringify({ email, password }) }));
    const response = await uploads.answer(new Request(origin + "/api/files/mine/application-document", { method: "POST", body: pdf, duplex: "half", headers: { host, origin,
      cookie: entered.headers.get("set-cookie").split(";")[0], "content-type": "application/pdf", "content-length": String(pdf.length), "x-file-name": encodeURIComponent(name),
      "x-upload-key": randomUUID(), "x-souqak-account": person.accountId } }));
    const { result, ...rest } = await response.json();
    assert.ok(result, "upload: " + response.status + JSON.stringify(rest));
    return (result.file ?? result).id;
  }
  // The list can be made slow without stopping this process, which is the app's server too. A sleep in the embedded database would.
  let wait = 0;
  globalThis.souqakDatabase = Promise.resolve({ ...database, async query(identity, sql, ...rest) {
    if (wait && sql.includes("list_applications")) await new Promise(done => setTimeout(done, wait));
    return database.query(identity, sql, ...rest);
  } });
  const team = await addTeam({ as, addPerson, database, people });
  const real = uploads && await addRealDocuments();
  async function addRealDocuments() {
    const apply = (name, choice) => team.apply(name, { ...choice, upload });
    const one = await apply("paperShop", { store: "متجر الوثائق", link: "paper-shop", documents: ["السجل التجاري.pdf", "هوية المالك.pdf"] });
    await uploads.scan();
    const waiting = await apply("waitingShop", { store: "متجر الانتظار", link: "waiting-shop", documents: ["قيد الفحص.pdf"] });
    return { one, waiting };
  }

  const shown = await team.apply("shownShop", { store: "متجر ركن الورق", link: "rukn-alwaraq", documents: ["السجل التجاري.pdf", "هوية المالك.pdf", "شهادة الضريبة.pdf"], daysAgo: 6 });
  const supplier = await team.apply("rowTwo", { store: "واحة التغليف", kind: "supplier", daysAgo: 5 });
  await team.apply("rowThree", { store: "مصنع السنابل", kind: "factory", daysAgo: 3 });
  await team.apply("rowFour", { store: "متجر مستلزمات المقاهي والمخابز المنزلية في المنطقة الشرقية", daysAgo: 1 });
  const reasons = { ask: "السجل التجاري غير واضح. أرسل صورة أوضح.", refuse: "نشاط المتجر غير مدعوم في سوقك حاليًا." };
  const done = {};
  for (const action of ["approve", "ask", "refuse"]) {
    done[action] = await team.apply("done-" + action, { store: "بيت الخيط" });
    const answer = await team.decide("teamOne", done[action], action, reasons[action]);
    assert.ok(answer.ok, JSON.stringify(answer));
  }
  await team.fill(53, "refused");

  // The uploads above started the server's code in this process. The app has to start its own, as it does alone: the two do not
  // know each other's errors.
  delete globalThis.souqakAccounts;
  const { open, rest, sound, shot, run, sessions } = await openBrowser({ origin, world: { people } });
  const words = {
    accept: ["قبول وإنشاء المتجر", "Accept and create the store"], yes: ["نعم، أنشئ المتجر", "Yes, create the store"], ask: ["طلب تصحيح", "Ask for a correction"],
    refuse: ["رفض الطلب", "Refuse the application"], send: ["إرسال طلب التصحيح", "Send the request"], back: ["رجوع", "Back"], refresh: ["تحديث الطلب", "Refresh the application"],
    accepted: ["قُبل الطلب وأُنشئ المتجر", "The application was accepted and the store was created"], changed: ["تغيّر هذا الطلب قبل أن ترسل قرارك", "This application changed before you sent your decision"],
  };
  const button = (page, name, lang = "ar") => page.getByRole("button", { name: words[name][lang === "ar" ? 0 : 1], exact: true });
  const text = (page, name, lang = "ar") => page.getByText(words[name][lang === "ar" ? 0 : 1], { exact: true });
  const cases = {}, last = {};
  /** The place in this file goes in front, because the shared runner knows only the supplier's checks. */
  const add = (list, name, work) => { list[name] = async () => { try { return await work(); } catch (error) {
    error.message = (error.stack?.match(/checks\/staff-applications\.mjs:\d+/)?.[0] ?? "") + " " + error.message; throw error; } }; };
  /** Refused requests are part of these cases, and the browser writes them to its console. */
  const quiet = window => { window.errors.splice(0, Infinity, ...window.errors.filter(one => !/Failed to load resource|net::ERR/.test(one))); return window; };
  const accept = async (page, how = "click") => { await rest(page); await button(page, "accept").click(); await page.locator("dialog[open]").waitFor(); await rest(page); await button(page, "yes")[how](); };
  const homeOf = async (name, words) => { const window = await open(name); await window.page.goto(origin + "/vendor/start", { waitUntil: "load" }); await window.page.locator("main").getByText(words).first().waitFor(); return window; };

  // ---------------------------------------------------------------- Pictures: every state, both languages, six widths
  for (const lang of ["ar", "en"]) for (const width of widths) {
    const picture = async (window, name) => {
      // The names of the columns are only for screen readers here, and one pixel wide. That is not a cut word.
      if (width > 899) await window.page.evaluate(() => { for (const e of document.querySelectorAll("main li small")) if (getComputedStyle(e).position === "absolute") e.style.overflow = "visible"; });
      await sound(window.page, width, "main"); await shot(window.page, `${name}-${lang}-${width}`, true); };
    add(cases, `look-${lang}-${width}-read`, async () => {
      const window = await open("teamOne", lang, width), { page, go } = window;
      for (const [name, path] of [["1-list", at], ["6-application", `${at}/${shown.id}`], ["10-approved", `${at}/${done.approve.id}`], ["11-more", `${at}/${done.ask.id}`],
        ["12-refused", `${at}/${done.refuse.id}`], ["15-list-next", `${at}?status=refused`], ["16-missing", `${at}/a-${randomUUID()}`]]) {
        await go(path);
        assert.equal(await page.locator("html").getAttribute("dir"), lang === "ar" ? "rtl" : "ltr");
        // An Arabic name on the English page stands beside its picture, not at the other end.
        const sides = await page.evaluate(() => [...document.querySelectorAll("main li b > bdi, main li > span:first-child > bdi")].map(e => getComputedStyle(e).textAlign));
        assert.deepEqual([...new Set(sides)].filter(side => side !== (lang === "ar" ? "right" : "left")), [], name + ": names on the side where the page begins");
        await picture(window, name);
      }
      return window;
    });
    add(cases, `look-${lang}-${width}-decide`, async () => {
      const window = await open("teamOne", lang, width), { page, go } = window;
      await go(`${at}/${shown.id}`);
      await rest(page); await button(page, "accept", lang).click();
      await page.locator("dialog[open]").waitFor();
      await sound(page, width, "dialog[open]"); await shot(page, `7-approve-${lang}-${width}`);
      await rest(page); await page.locator("dialog[open]").getByRole("button", { name: words.back[lang === "ar" ? 0 : 1] }).click();
      for (const [name, action] of [["8-ask", "ask"], ["9-refuse", "refuse"]]) {
        await rest(page); await button(page, action, lang).click();
        await page.locator("#reason").waitFor();
        await picture(window, name);
        await rest(page); await page.locator("main").getByRole("button", { name: words.back[lang === "ar" ? 0 : 1], exact: true }).click();
      }
      for (const [name, who, path] of [["14-read-only", "teamReads", `${at}/${shown.id}`], ["5-no-access", "teamOther", at]]) {
        const other = await open(who, lang, width);
        await other.go(path); await picture(other, name);
        assert.deepEqual(other.errors, []); await other.context.close();
      }
      const old = await team.apply(`old-${lang}-${width}`, { store: "متجر النسخة القديمة" });
      await go(`${at}/${old.id}`);
      assert.ok((await team.decide("teamTwo", old, "ask", "صحّح النشاط.")).ok);
      await rest(page); await button(page, "refuse", lang).click(); await page.fill("#reason", "سبب"); await rest(page); await button(page, "refuse", lang).click();
      await text(page, "changed", lang).waitFor();
      await picture(window, "13-changed");
      return quiet(window);
    });
  }

  // ---------------------------------------------------------------- Who gets in
  add(cases, "enter-404", async () => {
    const seen = async (name, path) => { const { context, page } = await open(name); const answer = await page.goto(origin + path, { waitUntil: "load" });
      const found = [answer.status(), await page.title(), await page.locator("body").innerText()], html = await answer.text(); await context.close(); return { found, html }; };
    for (const name of [null, "shopper", "vendor"]) {
      const unknown = await seen(name, "/there-is-nothing");
      assert.equal(unknown.found[0], 404);
      for (const path of [at, `${at}/${shown.id}`]) {
        const { found, html } = await seen(name, path);
        assert.deepEqual(found, unknown.found, `${name} ${path}`);
        for (const secret of ["ركن الورق", "rukn-alwaraq", "طلبات المتاجر", "ليان"]) assert.ok(!html.includes(secret), `${name}: ${secret}`);
        if (html.includes("staff/")) console.log(`NOTE ${name ?? "guest"} ${path}: the hidden data names ${[...new Set(html.match(/[\w()/.-]*staff[\w()/.[\]-]*/g))].slice(0, 5).join(" ")}`);
      }
    }
  });

  // ---------------------------------------------------------------- Documents
  const opens = (page, name) => page.getByRole("button", { name: "فتح " + name, exact: true });
  if (uploads) add(cases, "act-document", async () => {
    const window = await open("teamOne"), { page, go } = window, [file] = real.one.steps.documents;
    await go(`${at}/${real.one.id}`);
    const lines = await page.locator("main ul").last().locator("li").count(), before = Date.now();
    await rest(page);
    const [saved] = await Promise.all([page.waitForEvent("download"), opens(page, file.name).click()]);
    assert.equal(saved.suggestedFilename(), file.name);
    assert.deepEqual(await readFile(await saved.path()), pdf);
    await page.getByText("حُفظ الملف على جهازك.").waitFor();
    assert.equal(await page.locator("main ul").last().locator("li").count(), lines + 1, "the history says so at once");
    const looks = (await team.lines(real.one.id, "look")).filter(line => line.note === file.id);
    assert.deepEqual(looks.map(line => line.actor), [people.teamOne.accountId]);
    assert.ok(Math.abs(new Date(looks[0].at) - before) < 30_000);
    await shot(page, "act-document-opened", true);
    await go(`${at}/${real.waiting.id}`);
    await opens(page, real.waiting.steps.documents[0].name).click();
    await page.getByText("لم ينتهِ فحص الفيروسات لهذا الملف بعد. حاول بعد قليل.").waitFor();
    return quiet(window);
  });
  if (!uploads) add(cases, "closed-document", async () => {
    const window = await open("teamOne"), { page, go } = window;
    // Before the scan the answer is "still being checked", with a storage or without one.
    await as(null, "UPDATE souqak.files SET scan='clean' WHERE id=$1", [shown.steps.documents[1].id]);
    await go(`${at}/${shown.id}`);
    await opens(page, "هوية المالك.pdf").click();
    await page.getByText("فتح الملفات غير متاح هنا بعد.").waitFor();
    return quiet(window);
  });

  // ---------------------------------------------------------------- Decisions
  add(cases, "act-accept-double", async () => {
    const one = await team.apply("acceptShop", { store: "متجر القبول" }), window = await open("teamOne"), { page, go } = window, sent = [];
    page.on("request", request => request.method() === "POST" && sent.push(new URL(request.url()).pathname));
    await go(`${at}/${one.id}`);
    // The first double click opens the question and does not answer it.
    await rest(page); await button(page, "accept").dblclick();
    await page.locator("dialog[open]").waitFor();
    await page.waitForTimeout(300);
    assert.deepEqual([sent, await team.stores(one.link)], [[], 0]);
    await rest(page); await button(page, "yes").click({ clickCount: 2, delay: 40 });
    await text(page, "accepted").waitFor();
    await page.waitForTimeout(500);
    assert.deepEqual([sent.length, await team.stores(one.link), (await team.lines(one.id, "approve")).length], [1, 1, 1]);
    await shot(page, "act-accepted", true);
    const theirs = await homeOf("acceptShop", "ابنِ موقعك");
    await shot(theirs.page, "act-accepted-vendor-home", true);
    await theirs.context.close();
    return window;
  });
  add(cases, "act-accept-two", async () => {
    const one = await team.apply("raceShop", { store: "متجر السباق" }), both = await Promise.all(["teamOne", "teamTwo"].map(name => open(name)));
    for (const { page, go } of both) { await go(`${at}/${one.id}`); await rest(page); await button(page, "accept").click(); await page.locator("dialog[open]").waitFor(); await rest(page); }
    await Promise.all(both.map(({ page }) => button(page, "yes").click()));
    await Promise.all(both.map(({ page }) => text(page, "accepted").or(text(page, "changed")).waitFor()));
    const won = await Promise.all(both.map(({ page }) => text(page, "accepted").count()));
    assert.deepEqual(won.toSorted(), [0, 1]);
    assert.deepEqual([await team.stores(one.link), (await team.lines(one.id, "approve")).length], [1, 1]);
    const { page } = both[won.indexOf(0)];
    await rest(page); await button(page, "refresh").click();
    await text(page, "accepted").waitFor();
    assert.equal(await button(page, "accept").count(), 0);
    for (const window of both) { quiet(window); assert.deepEqual(window.errors, []); await window.context.close(); }
  });
  for (const [action, sendName, reason, homeTitle] of [["ask", "send", "العنوان الوطني ناقص. أضفه من فضلك.", "مستنداتك تحتاج إلى تصحيح"], ["refuse", "refuse", "هذا النشاط غير متاح الآن.", "لم توافق سوقك على طلبك"]])
    add(cases, `act-${action}`, async () => {
      const name = action + "Shop", one = await team.apply(name, { store: "متجر القرار" }), window = await open("teamOne", "ar", action === "ask" ? 1440 : 390), { page, go } = window, sent = [];
      page.on("request", request => request.method() === "POST" && sent.push(request.url()));
      await go(`${at}/${one.id}`);
      await rest(page); await button(page, action).click();
      assert.ok(await page.locator("#reason").evaluate(e => e === document.activeElement), "the field has the keyboard");
      await rest(page); await button(page, sendName).click();
      await page.locator("#reason-error").waitFor();
      assert.deepEqual(sent, [], "nothing leaves without a reason");
      await page.fill("#reason", reason);
      await rest(page); await button(page, sendName).dblclick();
      await page.locator('main [role="status"]').getByText(reason).waitFor();
      assert.deepEqual([sent.length, (await team.lines(one.id, action)).map(line => line.note)], [1, [reason]]);
      const theirs = await homeOf(name, homeTitle);
      await theirs.page.locator("main").getByText(reason).waitFor();
      await shot(theirs.page, `act-${action}-vendor-home`, true);
      await theirs.context.close();
      return window;
    });
  add(cases, "act-supplier", async () => {
    // Only a vendor has a page that shows the decision, so nobody else is promised one.
    const window = await open("teamOne"), { page, go } = window, main = page.locator("main"), none = "لا توجد بعد صفحة تعرض القرار لصاحب الطلب.", home = "يظهر القرار لصاحب الطلب في الصفحة الرئيسية للوحته.";
    for (const [one, says] of [[supplier, none], [shown, home]]) { await go(`${at}/${one.id}`); assert.deepEqual([none, home].map(text => says === text), await Promise.all([none, home].map(async text => (await main.innerText()).includes(text)))); }
    return window;
  });
  add(cases, "act-stale", async () => {
    const one = await team.apply("staleShop", { store: "متجر التغيير" }), window = await open("teamOne"), { page, go } = window;
    await go(`${at}/${one.id}`);
    assert.ok((await team.decide("teamTwo", one, "ask", "صحّح النشاط.")).ok);
    await team.resend(one);
    await rest(page); await button(page, "refuse").click(); await page.fill("#reason", "كتبت هذا قبل التغيير"); await rest(page); await button(page, "refuse").click();
    await text(page, "changed").waitFor();
    assert.equal((await team.own(one)).status, "submitted");
    await rest(page); await button(page, "refresh").click();
    await text(page, "changed").waitFor({ state: "detached" });
    assert.equal(await page.inputValue("#reason"), "كتبت هذا قبل التغيير", "what was typed stays");
    await rest(page); await button(page, "refuse").click();
    await page.locator('main [role="status"]').getByText("كتبت هذا قبل التغيير").waitFor();
    assert.equal((await team.own(one)).status, "refused");
    return quiet(window);
  });

  // ---------------------------------------------------------------- Trouble
  add(cases, "trouble-lost", async () => {
    const one = await team.apply("lostShop", { store: "متجر الانقطاع" }), window = await open("teamOne"), { page, go } = window;
    await go(`${at}/${one.id}`);
    // The server saves it, and the answer never arrives.
    await page.route("**/api/staff/applications/" + one.id, async route => { await route.fetch(); await route.abort(); }, { times: 1 });
    await accept(page);
    await page.getByText("لا نعرف إن حُفظ القرار. أرسله مرة أخرى، ولن يُحفظ مرتين.").waitFor();
    await accept(page);
    await text(page, "accepted").waitFor();
    assert.deepEqual([await team.stores(one.link), (await team.lines(one.id, "approve")).length], [1, 1]);
    return quiet(window);
  });
  add(cases, "trouble-session", async () => {
    const one = await team.apply("sessionShop", { store: "متجر الجلسة" }), window = await open("teamOne"), { context, page, go } = window;
    await go(`${at}/${one.id}`);
    const mine = await context.cookies();
    await context.clearCookies();
    await accept(page);
    await page.getByText("لم يُحفظ القرار. انتهت جلستك.").waitFor();
    assert.equal(await page.locator("main").getByRole("link", { name: "تسجيل الدخول" }).getAttribute("href"), "/sign-in?next=" + encodeURIComponent(`${at}/${one.id}`));
    // Another person of the team signed in in another tab.
    await (await open("teamTwo")).context.close();
    await context.addCookies([...sessions.get("teamTwo"), ...mine.filter(cookie => cookie.name === "souqak-lang")]);
    await accept(page);
    await page.getByText("لم يُحفظ القرار. سُجّل الدخول الآن بحساب آخر في هذا المتصفح.").waitFor()
      .catch(async () => assert.fail("instead: " + (await page.locator('main [role="alert"], main [role="status"], dialog[open]').allInnerTexts()).join(" | ") + " " + JSON.stringify((await context.cookies()).map(one => one.name)) + " " + await page.evaluate(() => document.activeElement?.textContent.slice(0, 40))));
    assert.deepEqual([(await team.own(one)).status, await team.stores(one.link), (await team.lines(one.id, "approve")).length], ["submitted", 0, 0], "nothing under anybody's name");
    // After loading the page again the person who is really signed in decides, under their own name.
    await go(`${at}/${one.id}`);
    await accept(page);
    await text(page, "accepted").waitFor();
    assert.deepEqual([(await team.lines(one.id, "approve")).map(line => line.actor), await team.stores(one.link)], [[people.teamTwo.accountId], 1]);
    return quiet(window);
  });
  add(cases, "trouble-right", async () => {
    const one = await team.apply("rightShop", { store: "متجر الصلاحية" }), window = await open("teamLeaves"), { page, go } = window;
    await go(`${at}/${one.id}`);
    await team.setRights("teamLeaves", ["staff.application.read"]);
    await accept(page);
    await page.getByText("لم يُحفظ القرار. لم تعد لديك صلاحية المراجعة.").waitFor();
    assert.equal(await team.stores(one.link), 0);
    await team.setRights("teamLeaves", []);
    assert.equal((await page.goto(origin + at)).status(), 404, "without any right the page is gone");
    return quiet(window);
  });
  add(cases, "trouble-own", async () => {
    const one = await team.apply("ownShop", { store: "متجر العضو", by: "teamTwo" }), window = await open("teamTwo"), { page, go } = window;
    await go(`${at}/${one.id}`);
    await accept(page);
    await page.getByText("هذا طلبك أنت. يقرّر فيه عضو آخر من الفريق.").waitFor();
    for (const name of ["accept", "ask", "refuse"]) assert.ok(await button(page, name).isDisabled(), name);
    assert.deepEqual([(await team.own(one)).status, await team.stores(one.link)], ["submitted", 0]);
    return quiet(window);
  });

  // ---------------------------------------------------------------- List, menu, keyboard
  add(cases, "list-next", async () => {
    const window = await open("teamOne", "ar", 390), { page, go } = window, rows = page.locator(`main li a[href^="${at}/"]`);
    await go(`${at}?status=refused`);
    assert.equal(await rows.count(), 50);
    await rest(page); await page.getByRole("button", { name: "عرض التالي" }).dblclick();
    await page.waitForFunction(() => document.querySelectorAll("main li a").length > 50);
    const total = (await as(null, "SELECT count(*)::int AS n FROM service_private.applications WHERE status='refused'"))[0].n;
    assert.equal(await rows.count(), total);
    assert.equal(new Set(await rows.evaluateAll(all => all.map(a => a.href))).size, total, "no row twice");
    await page.waitForFunction(() => document.activeElement === document.querySelectorAll("main li a")[50]);
    return window;
  });
  add(cases, "list-none", async () => {
    // Colleagues decided on all the others while this list was open.
    const window = await open("teamOne", "ar", 1440), { page, go } = window, next = page.getByRole("button", { name: "عرض التالي" });
    await go(`${at}?status=refused`);
    await page.route(url => url.pathname === "/api/staff/applications", route => route.fulfill({ json: { result: [] } }));
    await rest(page); await next.press("Enter");
    await next.waitFor({ state: "detached" });
    await page.waitForFunction(() => document.activeElement === [...document.querySelectorAll("main li a")].at(-1));
    return window;
  });
  /** Asks for the next ones, and the server refuses. The button goes, and the message has the keyboard: a second quick press must not follow the link beside it. */
  async function refused(window, words, link) {
    const { page } = window;
    await rest(page); await page.getByRole("button", { name: "عرض التالي" }).press("Enter");
    await page.locator('main [role="alert"]', { hasText: words }).waitFor();
    await page.waitForFunction(() => document.activeElement.matches('main [role="alert"]'));
    await page.keyboard.press("Enter"); await page.keyboard.press("Tab");
    if (link) assert.equal(await page.evaluate(() => document.activeElement.textContent), link, "the next stop");
    await sound(page, 390, "main");
    return quiet(window);
  }
  add(cases, "list-signed-out", async () => {
    const window = await open("teamOne", "ar", 390);
    await window.go(`${at}?status=refused`);
    await window.context.clearCookies();
    return refused(window, "انتهت جلستك. سجّل الدخول من جديد.", "تسجيل الدخول");
  });
  add(cases, "list-other-account", async () => {
    const window = await open("teamOne", "ar", 390), { context, go } = window;
    await go(`${at}?status=refused`);
    await (await open("teamTwo")).context.close();
    await context.addCookies(sessions.get("teamTwo"));
    return refused(window, "سُجّل الدخول الآن بحساب آخر في هذا المتصفح.", "حمّل الصفحة من جديد");
  });
  add(cases, "list-denied", async () => {
    // Somebody of their own, because the other cases need their people's rights at the same moment.
    const name = "teamMoves-" + randomUUID(), { accountId } = await addPerson(name);
    await as(null, "INSERT INTO souqak.staff VALUES ($1,true,$2)", [accountId, rights.read]);
    const window = await open(name, "ar", 390);
    await window.go(`${at}?status=refused`);
    await team.setRights(name, rights.other);
    return refused(window, "لم تعد لديك هذه الصلاحية.");
  });
  add(cases, "list-failed", async () => {
    // Another try can help here, so the button stays and so does the keyboard.
    const window = await open("teamOne", "ar", 1440), { page, go } = window, next = page.getByRole("button", { name: "عرض التالي" });
    await go(`${at}?status=refused`);
    await page.route(url => url.pathname === "/api/staff/applications", route => route.abort(), { times: 1 });
    await rest(page); await next.press("Enter");
    await page.locator('main [role="alert"]', { hasText: "تعذّر تحميل البقية. حاول مرة أخرى." }).waitFor();
    assert.ok(await next.evaluate(button => button === document.activeElement), "still on the button");
    await rest(page); await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.activeElement === document.querySelectorAll("main li a")[50]);
    return quiet(window);
  });
  for (const width of [1440, 390]) {
    add(cases, `keyboard-${width}`, async () => {
      const one = await team.apply("keyShop" + width, { store: "متجر لوحة المفاتيح" }), window = await open("teamOne", "ar", width), { page, go } = window;
      for (const path of [at, `${at}/${one.id}`]) {
        await go(path);
        const all = await page.evaluate(() => [...document.querySelectorAll("header a, header button, nav[aria-labelledby] a, nav[aria-labelledby] button, main a, main button")].filter(e => e.checkVisibility() && !e.disabled)
          .map((e, i) => (e.dataset.stop = i, e.getAttribute("aria-label") || e.textContent.trim())));
        assert.ok(all.every(Boolean), "every stop has a name");
        const seen = [];
        for (let press = 0; press < 120 && seen.length < all.length; press++) {
          await page.keyboard.press("Tab");
          const now = await page.evaluate(() => { const e = document.activeElement, s = getComputedStyle(e), b = e.getBoundingClientRect();
            return e.dataset.stop === undefined ? null : { stop: +e.dataset.stop, ring: s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0 || s.boxShadow !== "none", inView: b.bottom > 0 && b.top < innerHeight }; });
          if (now) { assert.ok(now.ring && now.inView, "a ring, in view: " + all[now.stop]); seen.push(now.stop); }
        }
        assert.deepEqual(seen, all.map((_, i) => i), "every stop once, in page order");
      }
      await button(page, "accept").focus(); await rest(page); await page.keyboard.press("Enter");
      await page.locator("dialog[open]").waitFor();
      assert.equal(await page.evaluate(() => document.activeElement.textContent), "رجوع", "the safe answer first");
      await rest(page); await page.keyboard.press("Escape");
      await page.locator("dialog[open]").waitFor({ state: "detached" });
      assert.equal(await page.evaluate(() => document.activeElement.textContent), words.accept[0], "the keyboard comes back");
      await button(page, "ask").focus(); await rest(page); await page.keyboard.press("Enter");
      await page.locator("#reason").waitFor(); await page.keyboard.type("Please correct it");
      await page.keyboard.press("Tab"); await rest(page); await page.keyboard.press("Enter");
      await page.locator('main [role="status"]').getByText("Please correct it").waitFor();
      await page.waitForFunction(() => document.activeElement.getAttribute("role") === "status"); // The result has the keyboard, a moment after its text.
      assert.equal((await team.own(one)).status, "more");
      return window;
    });
    add(cases, `frame-${width}`, async () => {
      const window = await open("teamReads", "ar", width), { context, page, go, ready } = window;
      await go(at);
      if (width === 390) {
        const toggle = page.locator("nav[aria-labelledby] button[aria-controls]");
        await rest(page); await toggle.click();
        assert.equal(await toggle.getAttribute("aria-expanded"), "true");
        await sound(page, width, "nav[aria-labelledby]");
        await shot(page, "17-menu-ar-390");
      }
      await rest(page); await page.locator("header .language").click();
      await page.waitForFunction(() => document.documentElement.dir === "ltr"); await ready();
      assert.equal(await page.locator("main h1").innerText(), "Store applications");
      if (width === 390 && !await page.getByRole("button", { name: "Log out" }).last().isVisible()) await page.locator("nav[aria-labelledby] button[aria-controls]").click();
      // This ends the session of this person for every window, so nobody else uses teamReads after it.
      await rest(page); await page.getByRole("button", { name: "Log out" }).last().click();
      await page.waitForURL(url => url.pathname === "/sign-in");
      assert.equal((await page.goto(origin + at)).status(), 404);
      sessions.delete("teamReads");
      return quiet(window);
    });
  }

  // ---------------------------------------------------------------- These change the database for everybody, so they run alone
  const list = "service_private.list_applications";
  for (const lang of ["ar", "en"]) for (const width of [1440, 390]) {
    add(last, `state-loading-${lang}-${width}`, async () => {
      const window = await open("teamOne", lang, width), { page, ready } = window;
      wait = 3000;
      try {
        await page.goto(origin + at, { waitUntil: "commit" });
        await page.locator('main [aria-busy="true"]').waitFor();
        await shot(page, `3-list-loading-${lang}-${width}`);
        assert.equal(await page.locator('main [aria-busy="true"]').count(), 1, "still loading in the picture");
        await ready();
      } finally { wait = 0; }
      return window;
    });
    add(last, `state-failed-${lang}-${width}`, async () => {
      const window = await open("teamOne", lang, width), { page, go } = window;
      await as(null, `ALTER FUNCTION ${list} RENAME TO list_applications_away`);
      try { await go(at); await page.locator('main [role="alert"]').waitFor(); await sound(page, width, "main"); await shot(page, `4-list-failed-${lang}-${width}`, true); }
      finally { await as(null, `ALTER FUNCTION ${list}_away RENAME TO list_applications`); }
      await rest(page); await page.locator("main").getByRole("button").click();
      await page.locator(`main a[href="${at}/${shown.id}"]`).waitFor();
      return quiet(window);
    });
    add(last, `state-empty-${lang}-${width}`, async () => {
      const window = await open("teamOne", lang, width), { page, go } = window;
      const away = await replaced(list + "(text,timestamptz,text)", "a text, b timestamptz, c text", `SELECT '{"outcome":"ok","applications":[]}'::jsonb`);
      try { for (const status of ["submitted", "more", "approved", "refused"]) { await go(`${at}?status=${status}`); await sound(page, width, "main"); if (status === "submitted") await shot(page, `2-list-empty-${lang}-${width}`, true); } }
      finally { await away(); }
      return window;
    });
  }
  /** Another function in the place of a real one. Answers how to bring the real one back. */
  async function replaced(signature, takes, body) {
    const name = signature.split("(")[0], short = name.split(".")[1];
    await as(null, `ALTER FUNCTION ${signature} RENAME TO ${short}_away`);
    await as(null, `CREATE FUNCTION ${name}(${takes}) RETURNS jsonb LANGUAGE sql SECURITY DEFINER AS $x$ ${body} $x$`);
    await as(null, `GRANT EXECUTE ON FUNCTION ${signature} TO sq_app`);
    return async () => { await as(null, `DROP FUNCTION ${signature}`); await as(null, `ALTER FUNCTION ${name}_away RENAME TO ${short}`); };
  }

  await run(cases, last);
}
