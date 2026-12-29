// After a build or with --dev, run through tools/app-local.mjs on an unused loopback port.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { chromium, expect } from "@playwright/test";

const title = { ar: "حقيبة عينة", en: "Sample bag" };
const foreignTitle = { ar: "صندوق عينة", en: "Sample box" };
const read = ["factory.request.read"];
const quote = [...read, "factory.request.quote"];

export default async function check({ origin, as, addPerson }) {
  const maker = await addPerson("factoryLinkMaker");
  const other = await addPerson("factoryLinkOther");
  const colleague = await addPerson("factoryLinkColleague");
  const viewer = await addPerson("factoryLinkViewer");
  for (const [person, store, rights] of [
    [maker, "test-one", quote], [maker, "test-two", read], [other, "test-two", read], [colleague, "test-one", quote],
  ]) {
    await as(null, "INSERT INTO souqak.memberships VALUES ($1,$2,true,$3)", [person.accountId, store, rights]);
  }
  async function offer(store, name, status, sentAt = "2026-12-05T09:00:00Z") {
    const [{ id }] = await as(null, `INSERT INTO manufacturing.requests
      (merchant_id, status, sent_at, factories, category, product_type, quantity, speed, packaging)
      VALUES ('test-three','sent',now(),ARRAY[$1],$2,$2,12,'normal','basic') RETURNING id`, [store, name]);
    const [row] = await as(null, `INSERT INTO manufacturing.offers (request_id, factory_id, factory, status, sent_at)
      VALUES ($1,$2,'{}',$3,$4) RETURNING id`, [id, store, status, sentAt]);
    return row.id;
  }
  const exact = await offer("test-one", title, "new");
  const [{ id: sibling }] = await as(null, `INSERT INTO manufacturing.offers
    (request_id, factory_id, factory, status, sent_at)
    SELECT request_id, 'test-two', '{}', 'ready', sent_at
    FROM manufacturing.offers WHERE id=$1 RETURNING id`, [exact]);
  await as(null, `UPDATE manufacturing.requests SET factories=ARRAY['test-one','test-two']
    WHERE id=(SELECT request_id FROM manufacturing.offers WHERE id=$1)`, [exact]);
  const siblingEventAt = "2026-12-07T10:00:00.000Z";
  const closed = await offer("test-one", { ar: "طلب عينة مغلق", en: "Closed sample request" }, "closed");
  const foreign = await offer("test-two", foreignTitle, "new");
  const navigationDate = day => `2026-11-${String(day).padStart(2, "0")}T09:00:00Z`;
  const firstLabel = { ar: "طلب التنقل الأول", en: "First navigation request" };
  const secondLabel = { ar: "طلب التنقل الثاني", en: "Second navigation request" };
  const lastLabel = { ar: "طلب التنقل الأخير", en: "Last navigation request" };
  const first = await offer("test-one", firstLabel, "new", navigationDate(30));
  await offer("test-one", title, "closed", navigationDate(29));
  const second = await offer("test-one", secondLabel, "ready", navigationDate(28));
  await offer("test-two", foreignTitle, "ready", navigationDate(27));
  for (let day = 26; day >= 9; day--) await offer("test-one", title, "closed", navigationDate(day));
  const last = await offer("test-one", lastLabel, "review", navigationDate(8));
  const exactSizes = "Synthetic 17 × 23 cm";
  const secondSizes = "Synthetic 31 × 42 cm";
  const foreignSizes = "Synthetic 29 × 37 cm";
  const fabric = { ar: "قماش قطني تجريبي", en: "Sample cotton fabric" };
  const print = { ar: "طباعة تجريبية بلون واحد", en: "Sample single-color print" };
  const requirements = "Synthetic requirement: reinforced handles";
  await as(null, `UPDATE manufacturing.requests SET fabric=$2, print=$3, requirements=$4
    WHERE id=(SELECT request_id FROM manufacturing.offers WHERE id=$1)`, [exact, fabric, print, requirements]);
  for (const [id, sizes] of [[exact, exactSizes], [second, secondSizes], [foreign, foreignSizes]]) {
    await as(null, `UPDATE manufacturing.requests SET sizes=$2
      WHERE id=(SELECT request_id FROM manufacturing.offers WHERE id=$1)`, [id, sizes]);
  }
  await as(null, `UPDATE manufacturing.requests SET status='cancelled'
    WHERE id=(SELECT request_id FROM manufacturing.offers WHERE id=$1)`, [closed]);
  for (const [request, step] of [[exact, "send"], [foreign, "send"], [closed, "close"]]) {
    await as(null, `INSERT INTO manufacturing.events (request_id, offer_id, merchant_id, side, actor, action)
      SELECT request_id, id, 'test-three', 'supplier', 'fixture-supplier', $2
      FROM manufacturing.offers WHERE id=$1`, [request, step]);
  }
  await as(null, `INSERT INTO manufacturing.events (request_id, offer_id, merchant_id, side, actor, action, at)
    SELECT request_id, id, 'test-one', 'factory', 'fixture-maker', 'ready', '2026-11-29T10:00:00Z'
    FROM manufacturing.offers WHERE id=$1`, [second]);
  await as(null, `INSERT INTO manufacturing.events (request_id, offer_id, merchant_id, side, actor, action, at)
    SELECT request_id, id, 'test-two', 'factory', 'fixture-sibling-maker', 'ready', $2
    FROM manufacturing.offers WHERE id=$1`, [sibling, siblingEventAt]);
  const gone = randomUUID();
  await as(null, `SELECT souqak.notify('factory.request.new', $1,
    business => 'test-one', permission => 'factory.request.read', vals => '{"number":"9999"}')`, [gone]);
  const sentNotices = await as(null, "SELECT id, subject_id FROM souqak.notifications WHERE person_id=$1", [maker.accountId]);
  const noticeId = request => sentNotices.find(item => item.subject_id === request)?.id;
  for (const request of [exact, closed, foreign, gone]) assert.ok(noticeId(request));
  const link = (request, filters = "") => `/factory/home?tab=requests&request=${request}${filters}`;
  const browser = await chromium.launch();
  const shots = process.env.SOUQAK_SHOTS;
  if (shots) await mkdir(shots, { recursive: true });

  try {
    for (const lang of ["ar", "en"]) for (const width of [1366, 390]) {
      // One account may sign in only five times a minute from new browsers.
      const entrant = await addPerson(`factoryLinkEntry${lang}${width}`);
      await as(null, "INSERT INTO souqak.memberships VALUES ($1,'test-one',true,$2)", [entrant.accountId, quote]);
      const context = await browser.newContext({
        viewport: { width, height: width === 1366 ? 900 : 844 },
        isMobile: width === 390, hasTouch: width === 390,
      });
      await context.addCookies([{ url: origin, name: "souqak-lang", value: lang }]);
      const page = await context.newPage();
      page.setDefaultNavigationTimeout(150_000);
      const errors = [];
      context.on("console", message => {
        if (["error", "warning"].includes(message.type()) && /hydrat/i.test(message.text())) {
          errors.push(message.text());
        }
      });
      page.on("pageerror", error => errors.push(error.message));
      page.on("request", sent => {
        if (sent.method() === "POST" && new URL(sent.url()).pathname.startsWith("/api/factory/manufacturing/")) {
          errors.push("A local draft attempted to write to manufacturing");
        }
      });
      const locate = query => page.locator(query);
      const expire = (person = maker) => as(null, "UPDATE auth_private.sessions SET expires_at=0 WHERE account_id=$1", [person.accountId]);
      async function signIn(person, tab = page) {
        await expect(tab).toHaveURL(url => url.pathname === "/sign-in");
        await tab.locator("#email").fill(person.email);
        await tab.locator("#password").fill(person.password);
        await tab.locator("#password").press("Enter");
        await expect(tab).toHaveURL(url => url.pathname === "/factory/home", { timeout: 90_000 });
      }

      await page.goto(origin + "/dashboards");
      await locate('a[data-area="factory"]').click();
      await expect(page, "The Factory directory entry must open account sign-in")
        .toHaveURL(url => url.pathname === "/sign-in");
      const homeReturn = new URL(new URL(page.url()).searchParams.get("next"), origin);
      assert.equal(homeReturn.pathname, "/factory/home");
      assert.equal(homeReturn.searchParams.get("tab"), "home");
      await signIn(entrant);
      homeReturn.searchParams.set("store", "test-one");
      await expect(page).toHaveURL(homeReturn.href);
      await expect(page.getByRole("heading", {
        name: lang === "ar" ? "لوحة المصنع" : "Factory overview", exact: true,
      })).toBeVisible();
      if (shots) await page.screenshot({ caret: "initial", path: `${shots}/normal-home-${lang}-${width}.png` });
      await page.getByRole("link", { name: lang === "ar" ? "طلبات التصنيع" : "Manufacturing requests", exact: true }).press("Enter");
      const normalRow = locate(`#factory-request-row-${exact}`);
      await expect(normalRow).toContainText(title[lang]);
      await expect(locate(`#factory-request-row-${foreign}`)).toHaveCount(0);
      await normalRow.press("Enter");
      await expect(locate("#factory-request-timeline")).toBeVisible();
      const normalSpecifications = page.getByRole("region", { name: lang === "ar" ? "مواصفات الطلب" : "Request specifications" });
      await expect(normalSpecifications.getByText(requirements, { exact: true })).toBeVisible();

      await page.goto(origin + "/factory");
      await expect(page).toHaveURL(url => url.pathname === "/factory/home" &&
        url.searchParams.get("tab") === "requests" && url.searchParams.get("store") === "test-one");
      await expect(normalRow).toBeVisible();
      await page.goto(origin + "/factory/home?tab=requests&month=2026-12");
      await expect(locate('input[name="month"]')).toHaveValue("2026-12");
      await expect(normalRow).toBeVisible();
      await expire(entrant);
      await page.goto(origin + "/factory/home?tab=requests&month=2026-12");
      await expect(page).toHaveURL(url => url.pathname === "/sign-in" && url.searchParams.get("ended") === "1");
      const expiredReturn = new URL(new URL(page.url()).searchParams.get("next"), origin);
      assert.equal(expiredReturn.searchParams.get("tab"), "requests");
      assert.equal(expiredReturn.searchParams.get("month"), "2026-12");
      await context.clearCookies({ name: /^souqak-session/ });

      const safe = "&status=cancelled&month=2026-12&page=2";
      await page.goto(origin + link(exact, safe + "&q=private-search&draft=private-draft"));
      const signInReturn = new URL(new URL(page.url()).searchParams.get("next"), origin);
      assert.equal(signInReturn.searchParams.get("request"), exact);
      assert.equal(signInReturn.searchParams.has("q"), false);
      assert.equal(signInReturn.searchParams.has("draft"), false);
      await signIn(maker);
      await expect(page).toHaveURL(signInReturn.href);
      const choose = locate("main a").filter({ has: page.locator("bdi") });
      await expect(choose).toHaveCount(2);
      await expect(locate("#factory-linked-request")).toHaveCount(0);
      const wrong = choose.and(locate('[href*="store=test-two"]'));
      await wrong.click();
      await expect(locate("#factory-linked-request")).toHaveText(lang === "ar" ? "الطلب غير متاح." : "Request unavailable.");
      await expect(locate("main")).not.toContainText(title[lang]);
      await page.goBack();
      await choose.and(locate('[href*="store=test-one"]')).press("Enter");
      const shown = locate("#factory-linked-request");
      await expect(shown).toContainText(title[lang]);
      const detail = locate('section[aria-labelledby="factory-linked-request"]');
      const timeline = detail.getByRole("region", { name: lang === "ar" ? "سجل الطلب" : "Request timeline" });
      const specifications = detail.getByRole("region", { name: lang === "ar" ? "مواصفات الطلب" : "Request specifications" });
      const sent = lang === "ar" ? "أُرسل الطلب إلى المصنع" : "Request sent to factory";
      const ready = lang === "ar" ? "الطلب جاهز للتسعير" : "Request ready for quote";
      await expect(detail.getByText(exactSizes, { exact: true })).toBeVisible();
      for (const [label, value] of [
        [lang === "ar" ? "نوع القماش" : "Fabric type", fabric[lang]],
        [lang === "ar" ? "الطباعة" : "Print", print[lang]],
        [lang === "ar" ? "المتطلبات" : "Requirements", requirements],
      ]) {
        const spec = specifications.locator("dl > div").filter({ has: page.getByText(label, { exact: true }) });
        await expect(spec.locator("dd")).toHaveText(value);
      }
      await expect(timeline.getByText(sent, { exact: true })).toBeVisible();
      await expect(timeline.getByRole("listitem")).toHaveCount(1);
      await expect(timeline).not.toContainText("fixture-supplier");
      await expect(timeline.getByText(ready, { exact: true })).toHaveCount(0);
      await expect(shown).toHaveCSS("direction", lang === "ar" ? "rtl" : "ltr");
      assert.equal(new URL(page.url()).searchParams.get("request"), exact);
      await expect(locate('select[name="status"]')).toHaveValue("cancelled");
      await expect(locate('input[name="month"]')).toHaveValue("2026-12");
      assert.equal(new URL(page.url()).searchParams.get("page"), "2");
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      assert.equal(await locate("main form").evaluate(form => [...form.elements]
        .filter(element => element.type !== "hidden").every(element => element.getBoundingClientRect().height >= 44)), true);
      // Playwright's default caret hiding writes inline input styles while React may still be hydrating.
      if (shots) await page.screenshot({ caret: "initial", path: `${shots}/request-${lang}-${width}.png` });
      await page.getByRole("link", { name: lang === "ar" ? "العودة إلى الطلبات" : "Back to requests", exact: true }).press("Enter");
      await expect(shown).toHaveCount(0);
      assert.equal(new URL(page.url()).searchParams.get("page"), "2");
      await page.goBack();
      await expect(shown).toContainText(title[lang]);
      await page.goto(origin + link(sibling, "&store=test-two"));
      await expect(shown).toContainText(title[lang]);
      await expect(detail.getByText(exactSizes, { exact: true })).toBeVisible();
      await expect(timeline.getByRole("listitem")).toHaveCount(1);
      await expect(timeline.getByText(ready, { exact: true })).toBeVisible();
      await expect(timeline.locator("time")).toHaveAttribute("datetime", siblingEventAt);
      await expect(timeline.getByText(sent, { exact: true })).toHaveCount(0);
      if (shots) await page.screenshot({ caret: "initial", path: `${shots}/sibling-offer-${lang}-${width}.png` });
      await page.goto(origin + link(sibling, "&store=test-one"));
      await expect(shown).toHaveText(lang === "ar" ? "الطلب غير متاح." : "Request unavailable.");
      await expect(detail.getByText(exactSizes, { exact: true })).toHaveCount(0);
      await expect(timeline).toHaveCount(0);
      await page.goBack();
      await expect(timeline.getByText(ready, { exact: true })).toBeVisible();
      await page.goBack();
      await expect(timeline.getByText(sent, { exact: true })).toBeVisible();
      await expect(timeline.getByText(ready, { exact: true })).toHaveCount(0);

      const start = page.getByTestId("factory-quote-start");
      const field = (ar, en) => page.getByLabel(lang === "ar" ? ar : en, { exact: true });
      const totalField = field("إجمالي العرض (ر.س)", "Total quote amount (SAR)");
      const quantityField = field("الكمية بالقطع", "Quantity in units");
      const notesField = field("ملاحظات (اختياري)", "Notes (optional)");
      const review = page.getByRole("button", { name: lang === "ar" ? "مراجعة المسودة" : "Review draft", exact: true });
      async function openDraft() {
        await start.press("Enter");
        await expect(totalField).toBeVisible({ timeout: 20_000 });
      }
      async function fillDraft(notes) {
        await totalField.fill("78.25");
        await quantityField.fill("12");
        await notesField.fill(notes);
      }
      await openDraft();
      await fillDraft("First session only");
      await expire();
      await review.press("Enter");
      await expect(page).toHaveURL(url => url.pathname === "/sign-in" && url.searchParams.get("ended") === "1", { timeout: 25_000 });
      await signIn(maker);
      await expect(shown).toContainText(title[lang]);
      await openDraft();
      await expect(notesField).toHaveValue("");
      await expect(totalField).toHaveValue("");
      await fillDraft("Second session only");
      await review.press("Enter");
      await expect(page.getByRole("heading", {
        name: lang === "ar" ? "مسودة عرض سعر غير مرسلة" : "Unsent quote draft", exact: true,
      })).toBeVisible();
      await expect(locate("main")).toContainText("Second session only");
      if (shots) await page.screenshot({ caret: "initial", path: `${shots}/draft-review-${lang}-${width}.png` });
      const replacement = await browser.newContext();
      const replacementTab = await replacement.newPage();
      replacementTab.setDefaultNavigationTimeout(150_000);
      await replacementTab.goto(origin + link(exact, "&store=test-one"));
      await signIn(colleague, replacementTab);
      const replacementSession = (await replacement.cookies()).filter(cookie => /^souqak-session/.test(cookie.name));
      assert.equal(replacementSession.length, 1);
      await context.addCookies(replacementSession);
      await replacement.close();
      await page.bringToFront();
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));
      await expect(start).toBeVisible({ timeout: 25_000 });
      await expect(shown).toContainText(title[lang]);
      await expect(locate("main")).not.toContainText("Second session only");
      await openDraft();
      await expect(notesField).toHaveValue("");
      await expect(totalField).toHaveValue("");
      await page.getByRole("link", { name: lang === "ar" ? "العودة إلى لوحة المصنع" : "Back to factory overview" }).press("Enter");
      await expect(page).toHaveURL(url => url.searchParams.get("tab") === "home");
      if (shots) await page.screenshot({ caret: "initial", path: `${shots}/overview-${lang}-${width}.png` });
      await page.getByRole("link", { name: lang === "ar" ? "طلبات التصنيع" : "Manufacturing requests", exact: true }).press("Enter");
      await expect(page).toHaveURL(url => url.searchParams.get("status") === "cancelled" && url.searchParams.get("page") === "2" &&
        url.searchParams.get("tab") === "requests");
      await context.clearCookies({ name: /^souqak-session/ });
      await page.goto(origin + link(exact, "&store=test-one"));
      await signIn(maker);

      await page.goto(origin + "/factory/home?view=protected&tab=requests&store=test-one&month=2026-11");
      const row = page.locator(`#factory-request-row-${first}`);
      await row.press("Enter");
      await expect(shown).toContainText(firstLabel[lang]);
      await expect(shown).toBeFocused();
      const previous = locate("main a[rel=prev]");
      const next = locate("main a[rel=next]");
      await expect(previous).toHaveCount(0);
      await expect(next).toHaveCSS("min-height", "44px");
      await openDraft();
      await fillDraft("Only on the first offer");
      await next.press("Enter");
      await expect(shown).toContainText(secondLabel[lang]);
      await expect(shown).toBeFocused();
      await expect(detail.getByText(secondSizes, { exact: true })).toBeVisible();
      await expect(detail).not.toContainText(exactSizes);
      await expect(timeline.getByText(ready, { exact: true })).toBeVisible();
      await expect(timeline.getByText(sent, { exact: true })).toHaveCount(0);
      await expect(timeline.locator("time")).toHaveAttribute("datetime", "2026-11-29T10:00:00.000Z");
      await expect(timeline).not.toContainText("fixture-maker");
      assert.equal(new URL(page.url()).searchParams.get("request"), second);
      await openDraft();
      await expect(notesField).toHaveValue("");
      await expect(totalField).toHaveValue("");
      if (width === 390) await next.tap();
      else {
        await shown.focus();
        await page.keyboard.press("Tab");
        await expect(previous).toBeFocused();
        await page.keyboard.press("Tab");
        await expect(next).toBeFocused();
        await page.keyboard.press("Enter");
      }
      await expect(shown).toContainText(lastLabel[lang]);
      await expect(shown).toBeFocused();
      assert.equal(new URL(page.url()).searchParams.get("request"), last);
      assert.equal(new URL(page.url()).searchParams.get("month"), "2026-11");
      assert.equal(new URL(page.url()).searchParams.get("page"), "2");
      await expect(next).toHaveCount(0);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      if (shots) await page.screenshot({ caret: "initial", path: `${shots}/adjacent-request-${lang}-${width}.png` });
      await previous.press("Enter");
      await expect(shown).toContainText(secondLabel[lang]);
      assert.equal(new URL(page.url()).searchParams.has("page"), false);
      await locate('input[name="month"]').fill("2026-12");
      await page.getByRole("button", { name: lang === "ar" ? "تطبيق الفلاتر" : "Apply filters", exact: true }).click();
      await expect(page).toHaveURL(url => url.searchParams.get("month") === "2026-12" && !url.searchParams.has("request"));
      await expect(detail).toHaveCount(0);
      await expect(locate("main")).not.toContainText(secondSizes);
      await page.goBack();
      await expect(detail.getByText(secondSizes, { exact: true })).toBeVisible();
      await expect(timeline.getByText(ready, { exact: true })).toBeVisible();
      await page.getByRole("link", { name: lang === "ar" ? "العودة إلى الطلبات" : "Back to requests", exact: true }).press("Enter");
      await expect(page.locator(`#factory-request-row-${second}`)).toBeFocused();
      await row.press("Enter");
      await openDraft();
      await expect(notesField).toHaveValue("");
      await as(null, "UPDATE souqak.memberships SET active=false WHERE user_id=$1 AND merchant_id='test-one'", [maker.accountId]);
      await next.press("Enter");
      await expect(shown).toHaveAttribute("role", "alert");
      await expect(shown).toBeFocused();
      await expect(locate("main")).not.toContainText(secondLabel[lang]);
      await expect(start).toHaveCount(0);
      await as(null, "UPDATE souqak.memberships SET active=true WHERE user_id=$1 AND merchant_id='test-one'", [maker.accountId]);

      const noticesURL = "/factory/home?view=protected&tab=notifications&store=test-one" + safe;
      await page.goto(origin + noticesURL.replace("tab=notifications", "tab=requests"));
      await page.getByRole("link", { name: lang === "ar" ? "الإشعارات" : "Notifications", exact: true }).press("Enter");
      await expect(page).toHaveURL(url => url.searchParams.get("tab") === "notifications");
      const noticeLink = request => locate(`main a[href*="notice=${noticeId(request)}"]`);
      await expect(noticeLink(foreign)).toHaveCount(0);
      if (width === 390) await noticeLink(exact).tap();
      else await noticeLink(exact).press("Enter");
      await expect(shown).toContainText(title[lang]);
      await expect(shown).toBeFocused();
      await expect(detail.getByText(exactSizes, { exact: true })).toBeVisible();
      await expect(timeline.getByRole("listitem")).toHaveCount(1);
      await expect(timeline.getByText(sent, { exact: true })).toBeVisible();
      await expect(timeline.getByText(ready, { exact: true })).toHaveCount(0);
      assert.equal(new URL(page.url()).searchParams.get("request"), exact);
      await page.getByRole("link", { name: lang === "ar" ? "العودة إلى الطلبات" : "Back to requests", exact: true }).press("Enter");
      await expect(page).toHaveURL(url => url.searchParams.get("tab") === "requests" &&
        url.searchParams.get("status") === "cancelled" && url.searchParams.get("month") === "2026-12" &&
        url.searchParams.get("page") === "2" && !url.searchParams.has("notice") && !url.searchParams.has("request"));

      await page.goto(origin + noticesURL);
      if (shots) await page.screenshot({ caret: "initial", path: `${shots}/notices-${lang}-${width}.png` });
      await noticeLink(closed).press("Enter");
      await expect(page).toHaveURL(url => url.searchParams.get("request") === closed);
      await expect(locate('section[aria-labelledby="factory-linked-request"] [role="status"]')).toBeVisible();
      await expect(start).toHaveCount(0);
      await page.goto(origin + noticesURL);
      await noticeLink(gone).press("Enter");
      const noticeAlert = locate("#factory-notification-result");
      const unavailable = lang === "ar" ? "الطلب المرتبط بهذا الإشعار غير متاح." : "The request linked to this notification is unavailable.";
      await expect(noticeAlert).toHaveText(unavailable);
      await expect(noticeAlert).toBeFocused();
      await expect(detail).toHaveCount(0);
      if (shots) await page.screenshot({ caret: "initial", path: `${shots}/notice-unavailable-${lang}-${width}.png` });
      await page.goto(origin + noticesURL + "&notice=" + noticeId(foreign));
      await expect(noticeAlert).toHaveText(unavailable);
      await expect(shown).toHaveCount(0);
      await expect(timeline).toHaveCount(0);
      await expect(locate("main")).not.toContainText(foreignTitle[lang]);
      await expect(locate("main")).not.toContainText(foreignSizes);

      await page.goto(origin + noticesURL);
      await expect(noticeLink(exact)).toBeVisible();
      await as(null, "UPDATE souqak.memberships SET active=false WHERE user_id=$1 AND merchant_id='test-one'", [maker.accountId]);
      await noticeLink(exact).press("Enter");
      await expect(noticeAlert).toBeFocused();
      await expect(shown).toHaveCount(0);
      await expect(locate("main")).not.toContainText(title[lang]);
      await as(null, "UPDATE souqak.memberships SET active=true WHERE user_id=$1 AND merchant_id='test-one'", [maker.accountId]);
      await context.clearCookies({ name: /^souqak-session/ });
      await page.goto(origin + noticesURL + "&notice=" + noticeId(exact));
      const notificationReturn = new URL(new URL(page.url()).searchParams.get("next"), origin);
      assert.equal(notificationReturn.searchParams.get("notice"), noticeId(exact));
      await signIn(maker);
      await expect(shown).toContainText(title[lang]);
      assert.equal(new URL(page.url()).searchParams.get("month"), "2026-12");

      await page.goto(origin + link(foreign, "&store=test-one"));
      await expect(shown).not.toContainText(foreignTitle[lang]);
      await expect(timeline).toHaveCount(0);
      await expect(detail).not.toContainText(exactSizes);
      await page.goto(origin + link(closed, "&store=test-one"));
      const closedMessage = lang === "ar" ? "هذا الطلب لا يقبل إجراءات أخرى." : "This request no longer accepts actions.";
      await expect(detail.getByRole("status")).toHaveText(closedMessage);
      await expect(locate('section[aria-labelledby="factory-linked-request"] button')).toHaveCount(0);
      if (shots) await page.screenshot({ caret: "initial", path: `${shots}/closed-${lang}-${width}.png` });

      await expire();
      const cachedDetails = await page.evaluate(() => {
        window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
        return [...document.querySelectorAll("#factory-request-specifications, #factory-request-timeline")]
          .map(element => element.id);
      });
      assert.deepEqual(cachedDetails, [], "Closed request details must clear before a history snapshot");
      await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
      await expect(page).toHaveURL(url => url.pathname === "/sign-in" && url.searchParams.get("ended") === "1");
      await signIn(maker);
      await expect(detail.getByRole("status")).toHaveText(closedMessage);
      await expect(timeline).toBeVisible();

      await page.goto(origin + link(sibling, "&store=test-two"));
      await expect(specifications.getByText(requirements, { exact: true })).toBeVisible();
      await expect(timeline).toBeVisible();
      await expect(start).toHaveCount(0);
      await as(null, "UPDATE souqak.memberships SET active=false WHERE user_id=$1 AND merchant_id='test-two'", [maker.accountId]);
      const previousDetails = await page.evaluate(() => {
        window.dispatchEvent(new Event("focus"));
        return [...document.querySelectorAll("#factory-request-specifications, #factory-request-timeline")]
          .map(element => element.id);
      });
      assert.deepEqual(previousDetails, [], "Read-only request details must clear before checking restored access");
      await expect(shown).toHaveAttribute("role", "alert");
      await expect(specifications).toHaveCount(0);
      await expect(timeline).toHaveCount(0);
      await expect(locate("main")).not.toContainText(title[lang]);
      await as(null, "UPDATE souqak.memberships SET active=true WHERE user_id=$1 AND merchant_id='test-two'", [maker.accountId]);

      await page.goto(origin + link(closed, "&store=test-one"));
      await expect(detail.getByRole("status")).toHaveText(closedMessage);
      await as(null, "UPDATE souqak.memberships SET active=false WHERE user_id=$1 AND merchant_id='test-one'", [maker.accountId]);
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));
      await expect(shown).toHaveAttribute("role", "alert");
      await expect(locate("main h2#factory-linked-request")).toHaveCount(0);
      await expect(specifications).toHaveCount(0);
      await expect(timeline).toHaveCount(0);
      await as(null, "UPDATE souqak.memberships SET active=true WHERE user_id=$1 AND merchant_id='test-one'", [maker.accountId]);

      await context.clearCookies({ name: /^souqak-session/ });
      await page.goto(origin + link(exact, "&store=test-one" + safe));
      await signIn(other);
      await expect(locate("main [role=alert]")).toBeVisible();
      await expect(locate("main")).not.toContainText(title[lang]);
      await expect(locate("main")).not.toContainText("private-draft");

      await context.clearCookies({ name: /^souqak-session/ });
      await page.goto(origin + "/factory/home");
      await signIn(viewer);
      const noFactory = lang === "ar" ? "لا يمكنك عرض طلبات هذا المصنع." : "You can’t view requests for this factory.";
      await expect(locate("main").getByRole("alert")).toHaveText(noFactory);
      await expect(normalRow).toHaveCount(0);
      if (shots) await page.screenshot({ caret: "initial", path: `${shots}/normal-denied-${lang}-${width}.png` });
      await page.goto(origin + "/factory");
      await expect(locate("main").getByRole("alert")).toHaveText(noFactory);
      await expect(normalRow).toHaveCount(0);

      assert.deepEqual(errors, []);
      await context.close();
      console.log(`Passed protected Factory request, draft, filtered navigation, and notices · ${lang} · ${width}`);
    }
  } finally {
    await browser.close();
  }
}
