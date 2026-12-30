// Production Chrome checks with synthetic accounts. SOUQAK_SHOTS keeps private evidence outside Git.
import assert from "node:assert/strict";
import { addManufacturing, factoryWork, makers, otherShop, rights, shop } from "../../tests/fixtures/manufacturing-stores.mjs";
import { today } from "../../lib/supplier-quotes.ts";
import { openBrowser } from "./supplier-browser.mjs";

const factory = "sand-loom";
const directory = `/supplier/factories?store=${shop}`;
const start = `/supplier/manufacturing?store=${shop}&factory=${factory}`;
const preferred = "2027-01-18";
const requirements = "فحص الجودة\nBoxes of 20";

export default async function check({ origin, people, addPerson, as }) {
  const admin = (sql, values) => as(null, sql, values);
  const { join } = await addManufacturing(admin);
  const { open, rest, run, shot, sound } = await openBrowser({ origin, world: { people } });
  async function person(name, store = shop, permissions = rights) {
    const { accountId } = await addPerson(name);
    await join(accountId, store, permissions);
    return accountId;
  }
  const cases = {};

  async function enter(name, lang, width, fromDirectory = true) {
    const at = await open(name, lang, width), { page } = at;
    const t = (ar, en) => lang === "ar" ? ar : en;
    const button = (ar, en) => page.getByRole("button", { name: t(ar, en), exact: true });
    const next = () => button("التالي", "Next").click();
    const back = () => button("العودة", "Back").click();
    const save = () => button("حفظ كمسودة", "Save as a draft").click();
    const saved = () => page.getByText(t("تم حفظ المسودة.", "Draft saved."), { exact: true }).waitFor();
    const date = page.locator("#draft-wishedOn"), notes = page.locator("#draft-requirements");
    const value = field => page.locator(`[data-line=${field}] dd`).innerText();
    const posts = [];
    page.on("request", request => {
      if (request.method() === "POST" && request.url().includes("/api/supplier/manufacturing/")) posts.push(request.postDataJSON());
    });
    await at.go(fromDirectory ? directory : start);
    if (fromDirectory) {
      await page.getByTestId("factory-card").filter({ hasText: makers[factory][lang] }).getByTestId("factory-open").click();
      await page.getByRole("link", { name: t("ابدأ مسودة طلب تصنيع", "Start a manufacturing draft") }).click();
      await page.waitForURL(origin + start);
      await at.ready();
    }
    return { ...at, t, button, next, back, save, saved, date, notes, value, posts };
  }

  function layout(page, step, width) {
    return page.evaluate(({ step, width }) => {
      const bar = document.querySelector("main ol"), marks = [...bar.querySelectorAll("li b")];
      const middle = element => { const box = element.getBoundingClientRect(); return box.left + box.width / 2; };
      const summary = document.querySelector("main aside"), panel = document.querySelector(`#step-${step}`).closest("section");
      return marks.length === 3 && Math.abs(middle(marks[1]) - middle(bar)) < 2 &&
        Math.abs(middle(marks[0]) + middle(marks[2]) - 2 * middle(bar)) < 2 &&
        (width !== 390 || summary.getBoundingClientRect().bottom <= panel.getBoundingClientRect().top) &&
        document.documentElement.scrollWidth <= innerWidth;
    }, { step, width });
  }

  for (const lang of ["ar", "en"]) for (const width of [390, 1366, 1440]) {
    if (width === 1440 && lang !== "ar") continue;
    const name = `delivery-${lang}-${width}`;
    await person(name);
    cases[name] = async () => {
      const at = await enter(name, lang, width);
      const { page, t, button, next, back, save, saved, date, notes, value, posts } = at;
      const primary = width === 1440;
      if (primary) await page.setViewportSize({ width, height: 1535 });
      const look = async state => {
        await rest(page);
        await page.evaluate(() => window.scrollTo(0, 0));
        await shot(page, `${name}-${state}`, !primary);
      };
      const unset = t("غير محدد", "Not specified"), none = t("بدون تغليف مخصص", "No custom packaging");
      const radio = copy => page.getByRole("radio", { name: copy, exact: true });
      const calendar = button("تقويم التسليم", "Delivery calendar");
      const future = preferred < today() ? today() : preferred;
      if (!primary) {
        await page.locator("#draft-quantity").fill("500");
        await page.locator("#draft-sku").fill(name);
      }
      await next();
      await page.locator("#step-delivery").waitFor();
      assert.equal(await page.locator('main li[aria-current="step"] b').innerText(), "2");
      assert.ok(await layout(page, "delivery", width));
      await page.getByText(t("كل الحقول اختيارية. حفظ المسودة لا يؤكد موعد التسليم أو سرعته.",
        "All fields are optional. Saving a draft does not confirm your delivery date or speed."), { exact: true }).waitFor();
      const saveAction = button("حفظ كمسودة", "Save as a draft");
      const backAction = button("العودة", "Back");
      const nextAction = button("التالي", "Next");
      if (width >= 1366) {
        for (const field of ["speed", "packaging"]) {
          const tiles = await page.locator(`#draft-${field}`).getByRole("radio").evaluateAll(choices => choices.map(choice => {
            const { top, width } = choice.getBoundingClientRect();
            return { top, width, fits: choice.scrollWidth <= choice.clientWidth + 1 && choice.scrollHeight <= choice.clientHeight + 1 };
          }));
          assert.equal(tiles.length, 4, `${field} keeps all four choices`);
          assert.ok(tiles.every(tile => tile.fits && Math.abs(tile.top - tiles[0].top) <= 2),
            `${field} tiles stay in one row and their copy fits`);
          assert.ok(tiles.slice(1).every(tile => tile.width > tiles[0].width), `${field} unset tile is narrower`);
        }
      }
      if (width === 1366) {
        const [saveBox, backBox, nextBox] = await Promise.all(
          [saveAction, backAction, nextAction].map(action => action.boundingBox()),
        );
        assert.ok(saveBox && backBox && nextBox, "All three desktop actions have bounds");
        const endGap = lang === "ar" ? backBox.x - (nextBox.x + nextBox.width) : nextBox.x - (backBox.x + backBox.width);
        assert.ok(Math.abs(endGap - 16) <= 2, "Back and Next are paired 16px apart in both directions");
        assert.ok(lang === "ar" ? saveBox.x > backBox.x + backBox.width : saveBox.x + saveBox.width < backBox.x,
          "Save sits at the opposite inline edge from Back and Next");
        await notes.focus();
        for (const action of [saveAction, backAction, nextAction]) {
          await page.keyboard.press("Tab");
          assert.ok(await action.evaluate(node => node === document.activeElement && node.matches(":focus-visible")),
            "Desktop tab order follows the visible Save, Back, Next order");
        }
        await page.locator("#step-delivery").focus();
      }
      if (primary) {
        await rest(page);
        await radio("عادية").click();
        await radio("تغليف مخصص").click();
        await page.locator("#step-delivery").focus();
        await page.locator("header a.logo img").evaluate(image => image.decode());
        await look("s018-reference-state");
        assert.deepEqual(await page.evaluate(() => [innerWidth, innerHeight]), [1440, 1535]);
        const bounds = await page.evaluate(() => {
          const box = selector => {
            const { top, bottom, left, right } = document.querySelector(selector).getBoundingClientRect();
            return { top, bottom, left, right };
          };
          return {
            factory: box("aside[aria-labelledby=factory-title]"),
            date: box("div:has(> label[for=draft-wishedOn])"),
            speed: box("div:has(> #draft-speed)"),
            notes: box("#draft-requirements"),
            actions: [...document.querySelectorAll("[data-draft] > fieldset + div > div button")].map(button => {
              const { top, bottom, left, right, height, width } = button.getBoundingClientRect();
              return { top, bottom, left, right, height, width, visible: button.checkVisibility({ visibilityProperty: true }) };
            }),
            viewport: { width: innerWidth, height: innerHeight },
            actionRow: box("[data-draft] > fieldset + div > div"),
          };
        });
        assert.ok(Math.abs(bounds.factory.top - bounds.date.top) <= 2, "Factory and date share a row");
        assert.ok(bounds.factory.right <= bounds.date.left, "Arabic date sits to the right of the factory");
        assert.ok(bounds.speed.top >= Math.max(bounds.factory.bottom, bounds.date.bottom) &&
          bounds.speed.top <= 690, "Speed follows both cards and starts above its old position");
        assert.equal(bounds.actions.length, 3);
        for (const { top, bottom, left, right, height, width, visible } of bounds.actions) {
          assert.ok(visible && width > 0 && height >= 48, "Each action is visible and at least 48px tall");
          assert.ok(top >= bounds.actionRow.top && bottom <= bounds.actionRow.bottom &&
            left >= bounds.actionRow.left && right <= bounds.actionRow.right &&
            top >= 0 && left >= 0 && right <= bounds.viewport.width && bottom <= bounds.viewport.height,
            "Each action fits inside the action row and viewport");
        }
        assert.ok(bounds.notes.bottom < bounds.actionRow.top &&
          Math.abs(bounds.actionRow.top - 1467) <= 12 && bounds.actionRow.bottom <= 1535,
          "All three actions fit in the reference viewport after the notes");
        const [saveBox, backBox, nextBox] = await Promise.all(
          [saveAction, backAction, nextAction].map(action => action.boundingBox()),
        );
        assert.ok(saveBox && backBox && nextBox, "All three named reference actions have bounds");
        console.log("S018 footer", JSON.stringify({ saveBox, backBox, nextBox }));
        const actual = { saveLeft: saveBox.x, saveRight: saveBox.x + saveBox.width, backLeft: backBox.x, nextLeft: nextBox.x };
        for (const [edge, expected] of Object.entries({ saveLeft: 992, saveRight: 1150, backLeft: 163, nextLeft: 40 })) {
          assert.ok(Math.abs(actual[edge] - expected) <= 12, `S018 ${edge} is ${actual[edge]}, expected ${expected} ±12`);
        }
        assert.ok(Math.abs(backBox.x - (nextBox.x + nextBox.width) - 16) <= 2, "S018 Back–Next gap is 16px");
        assert.ok(Math.abs(saveBox.y - backBox.y) <= 2 && Math.abs(saveBox.y - nextBox.y) <= 2,
          "All three S018 actions share a row");
        return at;
      }
      await look("01-empty");
      await sound(page, width, "main section[aria-labelledby=step-delivery]");
      await next();
      await page.locator("#step-review").waitFor();
      assert.ok(await layout(page, "review", width));
      assert.equal(await value("packaging"), unset);
      await look("02-review-empty");
      await save();
      await saved();
      assert.equal(posts[0].packaging, null);
      await page.reload();
      await at.ready();
      await next();
      await rest(page);
      await next();
      assert.equal(await value("packaging"), unset);
      await back();
      await rest(page);

      if (lang === "ar" && width === 1366) {
        const delivery = page.locator("section[aria-labelledby=step-delivery]");
        const packaging = delivery.locator("#draft-packaging");
        const review = page.locator("#step-review");
        const language = page.locator("header button.language");
        const custom = "تغليف مخصص";
        const assertDelivery = async (choice, expectedNotes) => {
          await packaging.getByRole("radio", { name: choice, exact: true, checked: true }).waitFor();
          assert.equal(await date.inputValue(), future);
          assert.equal(await notes.inputValue(), expectedNotes);
        };

        await packaging.getByRole("radio", { name: custom, exact: true }).click();
        await date.fill(future);
        await notes.fill(requirements);
        await next();
        await review.waitFor();
        assert.equal(await value("packaging"), custom);
        await back();
        await assertDelivery(custom, requirements);

        const editedNotes = requirements + "\nKeep dry";
        await packaging.getByRole("radio", { name: none, exact: true }).click();
        await notes.fill(editedNotes);
        await language.and(page.locator('[lang="en"]')).click();
        await assertDelivery("No custom packaging", editedNotes);
        await language.and(page.locator('[lang="ar"]')).click();
        await assertDelivery(none, editedNotes);

        const draftUrl = page.url();
        const entries = await page.evaluate(() => window.history.length);
        await next();
        await review.waitFor();
        assert.equal(await value("packaging"), none);
        assert.equal(await page.locator("[data-line=requirements] dd bdi").textContent(), editedNotes);
        await back();
        await assertDelivery(none, editedNotes);
        await back();
        await page.locator("#step-needs").waitFor();
        await next();
        await assertDelivery(none, editedNotes);
        assert.equal(page.url(), draftUrl);
        assert.equal(await page.evaluate(() => window.history.length), entries);
        assert.equal(posts.length, 1, "wizard navigation and language changes do not save edits");

        await packaging.getByRole("radio", { name: unset, exact: true }).click();
        await date.fill("");
        await notes.fill("");
      }

      await date.fill("٢٠٢٧-");
      assert.equal(await page.locator("main p[data-saved]").getAttribute("data-saved"), "changed");
      if (lang === "ar" && width === 1366) {
        const language = page.locator("header button.language");
        await language.click();
        await page.getByText("All fields are optional. Saving a draft does not confirm your delivery date or speed.", { exact: true }).waitFor();
        await rest(page);
        assert.equal(await date.inputValue(), "٢٠٢٧-");
        await language.click();
        await page.getByText("كل الحقول اختيارية. حفظ المسودة لا يؤكد موعد التسليم أو سرعته.", { exact: true }).waitFor();
      }
      await next();
      await page.locator("#draft-wishedOn[aria-invalid=true]").waitFor();
      assert.equal(await date.inputValue(), "٢٠٢٧-");
      assert.equal(posts.length, 1);
      await date.fill("2000-01-01");
      await save();
      await page.locator("#draft-wishedOn-error").waitFor();
      assert.equal(posts.length, 1);
      await date.fill("");
      await calendar.press("Enter");
      const current = page.locator("#delivery-calendar [aria-current=date]");
      await current.waitFor();
      assert.equal(await current.evaluate(node => node === document.activeElement), true);
      const first = await current.getAttribute("data-day");
      await page.keyboard.press(t("ArrowLeft", "ArrowRight"));
      const moved = page.locator("#delivery-calendar [data-day]:focus");
      assert.notEqual(await moved.getAttribute("data-day"), first);
      assert.ok(await moved.evaluate(node => node.matches(":focus-visible")));
      await look("03-calendar");
      assert.ok(await page.locator("#delivery-calendar [data-day]").evaluateAll(days => days.every(node => {
        const { width, height } = node.getBoundingClientRect(); return width >= 44 && height >= 44;
      })));
      await page.keyboard.press("Enter");
      assert.equal(await date.evaluate(node => node === document.activeElement), true);
      assert.ok(await date.inputValue());
      await calendar.press("Enter");
      await page.keyboard.press("Escape");
      assert.equal(await calendar.getAttribute("aria-expanded"), "false");
      assert.equal(await date.evaluate(node => node === document.activeElement), true);
      await rest(page);
      await date.fill(future.replace(/\d/g, n => "۰۱۲۳۴۵۶۷۸۹"[Number(n)]));
      const speedGroup = page.locator("#draft-speed");
      const arrow = t("ArrowLeft", "ArrowRight");
      await speedGroup.getByRole("radio", { name: unset }).focus();
      await page.keyboard.down(arrow);
      try {
        await speedGroup.getByRole("radio", { name: t("اقتصادية", "Economy"), checked: true }).and(page.locator(":focus")).waitFor();
      } finally {
        await page.keyboard.up(arrow);
      }
      await radio(none).click();
      await notes.fill("📦".repeat(2001));
      await next();
      await page.locator("#draft-requirements-error").waitFor();
      assert.equal(await notes.inputValue(), "📦".repeat(2001));
      await notes.fill(requirements);
      await look("04-filled");
      await next();
      await page.locator("#step-review").waitFor();
      const expectedReviewDate = new Intl.DateTimeFormat(t("ar-SA", "en-GB"), {
        calendar: "gregory", timeZone: "UTC", day: "numeric", month: "long", year: "numeric",
      }).format(new Date(`${future}T00:00:00Z`));
      assert.equal(await value("wishedOn"), expectedReviewDate, "Review displays the chosen delivery date");
      assert.equal(await value("packaging"), none);
      assert.equal(await value("speed"), t("اقتصادية", "Economy"));
      assert.match(await value("requirements"), /Boxes of 20/);
      await look("05-review-filled");
      await back();
      await rest(page);
      assert.equal(await notes.inputValue(), requirements);
      await next();
      await save();
      await saved();
      assert.deepEqual(posts.map(({ action, packaging, quantity, factories }) => [action, packaging, quantity, factories]),
        [[undefined, null, 500, [factory]], ["edit", "none", 500, [factory]]]);
      assert.deepEqual([posts[1].wishedOn, posts[1].speed, posts[1].requirements], [future, "economy", requirements]);
      await look("06-saved");
      const id = new URL(page.url()).searchParams.get("draft");
      assert.ok(id);
      await page.getByRole("link", { name: t("مسودات التصنيع", "Manufacturing drafts"), exact: true }).click();
      await page.waitForURL(origin + `/supplier/manufacturing?store=${shop}`);
      await at.ready();
      await page.locator(`main a[href*="draft=${id}"]`).click();
      await at.ready();
      assert.equal(await page.locator("#draft-quantity").inputValue(), "500");
      await next();
      assert.deepEqual([await date.inputValue(), await notes.inputValue()], [future, requirements]);
      await rest(page);
      await next();
      assert.equal(await value("packaging"), none);
      assert.equal(await value("speed"), t("اقتصادية", "Economy"));
      assert.equal(await page.getByRole("button", { name: /^(Send|إرسال)$/i }).count(), 0);
      return at;
    };
  }

  await person("rollover");
  cases.rollover = async () => {
    const at = await open("rollover", "en", 1366), { page } = at, posts = [];
    await page.addInitScript(() => {
      const now = Date.now;
      window.testClockOffset = 12 * 3_600_000;
      Date.now = () => now() + window.testClockOffset;
    });
    page.on("request", request => {
      if (request.method() === "POST" && request.url().includes("/api/supplier/manufacturing/")) posts.push(request.url());
    });
    await at.go(start);
    const serverDay = today();
    const date = page.locator("#draft-wishedOn");
    const next = () => page.getByRole("button", { name: "Next", exact: true }).click();
    await next();
    await date.fill(serverDay);
    await rest(page);
    await next();
    await page.locator("#step-review").waitFor();
    await rest(page);
    // Move only the browser wall clock past Riyadh midnight. The page uses elapsed time
    // from the server timestamp embedded in the real response.
    const midnight = Date.parse(serverDay + "T21:00:00Z");
    await page.evaluate(elapsed => { window.testClockOffset += elapsed; }, midnight - Date.now() + 60_000);
    await page.getByRole("button", { name: "Save as a draft" }).click();
    await page.locator("#draft-wishedOn-error").waitFor();
    assert.match(await page.locator("#draft-wishedOn-error").innerText(), /past|today/i);
    assert.equal(await date.inputValue(), serverDay);
    assert.equal(posts.length, 0);
    return at;
  };

  const owner = await person("delivery-owner");
  await person("delivery-other-store", otherShop);
  await person("delivery-read-only", shop, [rights[0]]);
  cases.access = async () => {
    const at = await enter("delivery-owner", "en", 1366, false);
    const { page, next, save, saved, notes } = at;
    await next();
    await notes.fill("Private synthetic packaging detail");
    await save();
    await saved();
    const address = new URL(page.url()).pathname + new URL(page.url()).search;
    for (const account of ["delivery-other-store", "delivery-read-only"]) {
      const stranger = await open(account, "en", 1366);
      await stranger.go(address);
      assert.equal(await stranger.page.locator("#draft-requirements").count(), 0);
      assert.doesNotMatch(await stranger.page.locator("main").innerText(), /Private synthetic packaging detail/);
      await stranger.context.close();
    }
    await notes.fill("Unsaved synthetic packaging detail");
    await admin("UPDATE souqak.memberships SET permissions=$2 WHERE user_id=$1", [owner, [rights[0]]]);
    const denied = page.waitForResponse(response => response.url().includes("/access") && response.status() === 403);
    await page.evaluate(() => dispatchEvent(new Event("focus")));
    assert.equal((await (await denied).json()).error, "denied");
    await page.getByRole("alert").getByText(/no longer have the right/).waitFor();
    assert.equal(await notes.count(), 0);
    await shot(page, "delivery-no-access-en-1366", true);
    const expected = at.errors.indexOf("Failed to load resource: the server responded with a status of 403 (Forbidden)");
    if (expected >= 0) at.errors.splice(expected, 1);
    return at;
  };

  await person("delivery-failure");
  cases.failure = async () => {
    const at = await enter("delivery-failure", "ar", 390, false);
    const { page, next, save, saved, notes, posts } = at;
    await next();
    await notes.fill(requirements);
    let release, arrived;
    const hold = new Promise(resolve => { release = resolve; });
    const intercepted = new Promise(resolve => { arrived = resolve; });
    const access = "**/api/supplier/manufacturing/*/access*";
    const refused = async route => {
      arrived();
      await hold;
      await route.fulfill({ json: {} });
    };
    await page.route(access, refused);
    try {
      await save();
      await intercepted;
      await page.getByRole("button", { name: "جارٍ الحفظ…" }).waitFor();
      assert.equal(await notes.isDisabled(), true);
      await shot(page, "delivery-saving-ar-390", true);
    } finally { release(); }
    await page.getByRole("alert").getByText("لم يُحفظ شيء. حاول مرة أخرى بعد قليل.").waitFor();
    assert.equal(await notes.inputValue(), requirements);
    assert.equal(posts.length, 0);
    await shot(page, "delivery-failed-ar-390", true);
    await page.unroute(access, refused);
    await save();
    await saved();
    return at;
  };

  await run(cases);
  const [{ offers, batches, steps }] = await admin(factoryWork);
  assert.deepEqual([offers, batches, steps], [0, 0, 0]);
  assert.deepEqual(await admin("SELECT kind FROM souqak.notifications WHERE merchant_id IS NOT NULL"), []);
}
