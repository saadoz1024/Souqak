// FAC-017. After a build, run through tools/app-local.mjs twice on an unused port:
// once with SOUQAK_TEST_FACTORY_REJECTION unset, then with SOUQAK_TEST_FACTORY_REJECTION=1.
import assert from "node:assert/strict";
import { chromium, expect } from "@playwright/test";

const store = "test-one";
const read = "factory.request.read";
const reject = "factory.request.reject";
const quote = "factory.request.quote";
const quotedFields = "quantity=12,total_minor=12000,currency='SAR',ready_on=current_date+30,quoted_at=now()";

export default async function check({ origin, as, addPerson, admitFactoryRejection }) {
  const enabled = typeof admitFactoryRejection === "function";
  assert.equal(enabled, process.env.SOUQAK_TEST_FACTORY_REJECTION === "1",
    "Run the enabled check with the local runner's embedded database");
  async function member(name, business, rights) {
    const person = await addPerson(name);
    await as(null, "INSERT INTO souqak.memberships VALUES ($1,$2,true,$3)", [person.accountId, business, rights]);
    return person;
  }
  const buyer = await member("rejectionBuyer", "test-three", ["supplier.manufacturing.read"]);
  const watcher = await member("rejectionWatcher", "test-three", ["supplier.manufacturing.read"]);
  await member("rejectionOther", "test-three", ["vendor.catalog.read"]);

  async function offer(status, factory = store) {
    const [{ id: request }] = await as(null, `INSERT INTO manufacturing.requests
      (merchant_id, status, sent_at, factories, category, product_type, quantity, speed, packaging)
      VALUES ('test-three','sent',now(),ARRAY[$1,'test-two'],$2,$2,12,'normal','basic') RETURNING id`,
    [factory, { ar: "حقيبة عينة", en: "Sample bag" }]);
    const [{ id }] = await as(null, `INSERT INTO manufacturing.offers (request_id, factory_id, factory, status, sent_at)
      VALUES ($1,$2,'{}','new',now()) RETURNING id`, [request, factory]);
    if (status === "quoted") {
      await as(null, `UPDATE manufacturing.offers SET status='quoted',${quotedFields} WHERE id=$1`, [id]);
      await as(null, `INSERT INTO manufacturing.events (request_id,offer_id,merchant_id,side,actor,action,detail)
        VALUES ($1,$2,$3,'factory','fixture-maker','quote','{"quantity":12}')`, [request, id, factory]);
    } else if (status === "closed") {
      await as(null, "UPDATE manufacturing.offers SET status='closed' WHERE id=$1", [id]);
    }
    const [{ id: sibling }] = await as(null, `INSERT INTO manufacturing.offers (request_id,factory_id,factory,status,sent_at)
      VALUES ($1,'test-two','{}','new',now()) RETURNING id`, [request]);
    return { id, request, sibling };
  }
  async function snapshot({ id, request, sibling }) {
    return {
      offers: await as(null, `SELECT id,status,revision::text,reason,total_minor::text
        FROM manufacturing.offers WHERE id IN ($1,$2) ORDER BY id`, [id, sibling]),
      events: await as(null, `SELECT id::text, action,detail FROM manufacturing.events
        WHERE offer_id=$1 ORDER BY id`, [id]),
      notices: await as(null, `SELECT person_id,step FROM souqak.notifications
        WHERE subject_id=$1 AND kind='supplier.production.declined' ORDER BY person_id`, [request]),
    };
  }
  const browser = await chromium.launch();
  try {
    async function signIn(actor, lang, width, id, observePoll = false) {
      const context = await browser.newContext({
        viewport: { width, height: width === 390 ? 844 : 900 },
        isMobile: width === 390, hasTouch: width === 390,
      });
      await context.addCookies([{ url: origin, name: "souqak-lang", value: lang }]);
      if (observePoll) await context.addInitScript(() => {
        const schedule = window.setInterval.bind(window);
        window.setInterval = (callback, delay, ...args) => {
          if (delay === 60_000) window.runFactoryAccessPoll = callback;
          return schedule(callback, delay, ...args);
        };
      });
      const page = await context.newPage();
      const link = (target, factory = store) =>
        `${origin}/factory/home?tab=requests&view=protected&store=${factory}&request=${target}#factory-linked-request`;
      await page.goto(link(id));
      await expect(page).toHaveURL(url => url.pathname === "/sign-in");
      await page.locator("#email").fill(actor.email);
      await page.locator("#password").fill(actor.password);
      await page.locator("#password").press("Enter");
      await expect(page).toHaveURL(url => url.pathname === "/factory/home", { timeout: 30_000 });
      return { context, page, link };
    }

    if (!enabled) {
      const actor = await member("rejectionGateOff", store, [read, quote, reject]);
      const target = await offer("quoted");
      const { context, page } = await signIn(actor, "en", 1366, target.id);
      try {
        await expect(page.getByRole("button", { name: "Reject request" })).toBeDisabled();
        await expect(page.getByRole("button", { name: "Message merchant" })).toBeDisabled();
      } finally { await context.close(); }
      console.log("Default-off fixture keeps both drawer actions disabled, even with reject permission");
      return;
    }

    const closed = await offer("closed");
    const unadmitted = await member("rejectionUnadmitted", store, [read, quote, reject]);
    const readOnly = await member("rejectionReadOnly", store, [read]);
    admitFactoryRejection(readOnly, store);
    const boundaryTarget = await offer("quoted");
    for (const person of [unadmitted, readOnly]) {
      const { context, page } = await signIn(person, "en", 1366, boundaryTarget.id);
      try {
        await expect(page.locator("#factory-linked-request")).toContainText("Sample bag");
        const rejectButton = page.getByRole("button", { name: "Reject request", exact: true });
        if (person === readOnly) await expect(rejectButton).toHaveCount(0);
        else await expect(rejectButton).toBeDisabled();
      } finally { await context.close(); }
    }
    console.log("Admitted read-only and unadmitted write-capable actors cannot open confirmation");

    for (const lang of ["en", "ar"]) for (const width of [1366, 390]) {
      const ar = lang === "ar";
      const replay = lang === "en" && width === 1366;
      const stale = lang === "ar" && width === 1366;
      const actor = await member(`rejection${lang}${width}`, store, [read, reject, ...(width === 1366 ? [quote] : [])]);
      admitFactoryRejection(actor, store);
      const target = await offer(replay || (ar && !stale) ? "quoted" : "new");
      const { context, page, link } = await signIn(actor, lang, width, target.id, replay);
      const payloads = [];
      const contacts = [];
      const external = [];
      const errors = [];
      page.on("pageerror", error => errors.push(error.message));
      page.on("request", request => {
        const url = new URL(request.url());
        if (["http:", "https:"].includes(url.protocol) && url.origin !== origin) external.push(url.origin);
        if (/\/api\/(?:local-conversations|conversations)/.test(request.url())) contacts.push(request.url());
      });
      // Let the first submission commit, then lose its reply to exercise the browser retry.
      let dropReply = replay;
      await page.route("**/factory/home?**", async route => {
        const request = route.request();
        if (request.method() !== "POST" || !request.postData()?.includes("Synthetic reason")) return route.continue();
        const body = new Response(request.postData(), { headers: { "content-type": request.headers()["content-type"] } });
        const parts = await body.formData();
        const [, attempt] = JSON.parse(parts.get("0"));
        assert.deepEqual(Object.keys(attempt).sort(), ["key", "reason", "revision"]);
        payloads.push(attempt);
        if (!dropReply) return route.continue();
        dropReply = false;
        const response = await route.fetch();
        assert.equal(response.status(), 200);
        assert.equal((await snapshot(target)).events.filter(event => event.action === "reject").length, 1);
        await route.abort("failed");
      });
      try {
        const label = ar ? "رفض الطلب" : "Reject request";
        const trigger = page.getByRole("button", { name: label, exact: true });
        const dialog = page.getByRole("dialog");
        const cancel = dialog.getByRole("button", { name: ar ? "إلغاء" : "Cancel" });
        const confirm = dialog.getByRole("button", { name: label, exact: true });
        const reason = dialog.getByRole("textbox");
        const heading = page.locator("#factory-linked-request");
        const before = await snapshot(target);
        await expect(page.getByRole("button", { name: ar ? "مراسلة التاجر" : "Message merchant" })).toBeDisabled();
        await trigger.focus();
        await trigger.press("Enter");
        await expect(cancel).toBeFocused();
        await page.keyboard.press("Tab");
        await expect(confirm).toBeFocused();
        await page.keyboard.press("Shift+Tab");
        await expect(cancel).toBeFocused();
        assert.equal(await cancel.evaluate(button => getComputedStyle(button).outlineStyle), "solid");
        await expect(dialog).toContainText(replay || (ar && !stale)
          ? ar ? "سحب عرض السعر" : "withdraw your open quote"
          : ar ? "مرفوض" : "marked as rejected");
        await page.evaluate(() => document.fonts.ready);
        assert.ok(await dialog.evaluate(element => {
          const box = element.getBoundingClientRect();
          return box.left >= 0 && box.right <= innerWidth && box.top >= 0 && box.bottom <= innerHeight &&
            document.documentElement.scrollWidth <= innerWidth && element.scrollHeight <= element.clientHeight &&
            [...element.querySelectorAll("button")].every(button => button.getBoundingClientRect().height >= 44);
        }));
        await page.keyboard.press("Escape");
        await expect(dialog).toHaveCount(0);
        await expect(trigger).toBeFocused();
        await trigger.click();
        await confirm.click();
        await expect(reason).toHaveAttribute("aria-invalid", "true");
        await reason.fill("Synthetic reason discarded");
        await cancel.click();
        await expect(trigger).toBeFocused();
        assert.equal(payloads.length, 0);
        assert.deepEqual(await snapshot(target), before);
        if (replay) {
          await page.getByRole("button", { name: "Prepare quote draft" }).click();
          const amount = page.getByLabel("Total quote amount (SAR)", { exact: true });
          await amount.fill("78.25");
          await trigger.click();
          await cancel.click();
          await expect(trigger).toBeFocused();
          await expect(amount).toHaveValue("78.25");
          await page.getByRole("button", { name: "Cancel draft", exact: true }).click();
          assert.deepEqual(await snapshot(target), before);
        }

        await trigger.click();
        await reason.fill("Synthetic reason");
        if (stale) await as(null, `UPDATE manufacturing.offers SET status='quoted',${quotedFields} WHERE id=$1`, [target.id]);
        await confirm.click();
        if (replay) {
          const retry = dialog.getByRole("button", { name: "Retry rejection" });
          await expect(dialog).toContainText("couldn’t confirm");
          await expect(reason).toHaveAttribute("readonly", "");
          const committed = await snapshot(target);
          await Promise.all([
            page.waitForResponse(response => response.request().method() === "POST" &&
              !!response.request().headers()["next-action"] && !response.request().postData()?.includes("Synthetic reason")),
            page.evaluate(() => window.runFactoryAccessPoll()),
          ]);
          await expect(retry).toBeVisible();
          await retry.click();
          await expect(dialog).toHaveCount(0);
          assert.equal(payloads.length, 2);
          assert.deepEqual(payloads[0], payloads[1]);
          assert.deepEqual(await snapshot(target), committed);
        } else if (stale) {
          await expect(dialog).toContainText("راجع التفاصيل");
          await expect(dialog).toContainText("سحب عرض السعر");
          await expect(reason).toHaveValue("Synthetic reason");
          await expect(cancel).toBeFocused();
          assert.equal((await snapshot(target)).events.filter(event => event.action === "reject").length, 0);
          await confirm.click();
          await expect(dialog).toHaveCount(0);
          assert.equal(payloads.length, 2);
          assert.notEqual(payloads[0].key, payloads[1].key);
          assert.notEqual(payloads[0].revision, payloads[1].revision);
          assert.equal(payloads[0].reason, payloads[1].reason);
        }
        await expect(page.locator("[data-state=rejected]")).toBeVisible();
        await expect(heading).toBeFocused();
        await expect(page.getByRole("status").filter({ hasText: ar ? "تم رفض الطلب." : "Request rejected." })).toBeVisible();
        const persisted = await snapshot(target);
        const saved = persisted.offers.find(row => row.id === target.id);
        assert.deepEqual([saved.status, saved.reason, saved.total_minor], ["rejected", "Synthetic reason", null]);
        assert.deepEqual(persisted.offers.find(row => row.id === target.sibling), before.offers.find(row => row.id === target.sibling));
        const events = persisted.events.filter(event => event.action === "reject");
        assert.equal(events.length, 1);
        assert.deepEqual(events[0].detail, { reason: "Synthetic reason", quoteWithdrawn: replay || ar });
        assert.deepEqual(persisted.notices, [buyer.accountId, watcher.accountId].sort().map(person_id => ({ person_id, step: events[0].id })));
        assert.equal(persisted.events.filter(event => event.action === "quote").length, before.events.length);
        if (replay) {
          await page.goto(link(target.sibling));
          await expect(page.locator("#factory-linked-request")).toHaveText("Request unavailable.");
          await page.goto(link(closed.id));
          await expect(page.locator("[data-state=closed]")).toBeVisible();
          await expect(page.getByRole("button", { name: label })).toHaveCount(0);
          const revoked = await offer("new");
          await page.goto(link(revoked.id));
          await page.getByRole("button", { name: label }).click();
          await dialog.getByRole("textbox").fill("Synthetic reason");
          await as(null, "UPDATE souqak.memberships SET permissions=$1 WHERE user_id=$2 AND merchant_id=$3",
            [[read, quote], actor.accountId, store]);
          await page.evaluate(() => window.runFactoryAccessPoll());
          await expect(dialog).toHaveCount(0);
          await expect(page.getByRole("button", { name: label })).toBeDisabled();
          assert.equal((await snapshot(revoked)).events.length, 0);
          await as(null, "UPDATE souqak.memberships SET permissions=$1 WHERE user_id=$2 AND merchant_id=$3",
            [[read, quote, reject], actor.accountId, store]);
          const expiring = await offer("new");
          await page.goto(link(expiring.id));
          await page.getByRole("button", { name: label }).click();
          await dialog.getByRole("textbox").fill("Synthetic reason");
          await as(null, "UPDATE auth_private.sessions SET expires_at=0 WHERE account_id=$1", [actor.accountId]);
          await dialog.getByRole("button", { name: label }).click();
          await expect(page).toHaveURL(url => url.pathname === "/sign-in", { timeout: 25_000 });
          assert.equal((await snapshot(expiring)).events.length, 0);
        }
        assert.deepEqual(contacts, []);
        assert.deepEqual(external, []);
        assert.deepEqual(errors, []);
        console.log(`Factory rejection passed for ${lang} at ${width}px`);
      } finally { await context.close(); }
    }
  } finally { await browser.close(); }
}
