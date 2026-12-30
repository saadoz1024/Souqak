// VEN-064: the browser's Back from an opened notice restores the exact place in the list. After a build, run through
// tools/app-local.mjs on an unused loopback port. Needs Chrome. SOUQAK_CASES=<regular expression> runs only some cases.
// The rule: with the same list, layout and window, Back gives the same row the keyboard, the same address, the scroll
// within 1 CSS px and the same next Tab stop. If one of them changed, the row stays in view and keeps the keyboard.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium, expect } from "@playwright/test";
import { createCases } from "./cases.mjs";

const list = "/vendor/home?tab=notifications&store=test-one&status=unread&topic=orders";
const older = { ar: "الإشعارات الأقدم", en: "Older notifications" };
const pages = { ar: "صفحات الإشعارات", en: "Notification pages" };
const views = [["ar", 390, 844], ["en", 390, 844], ["ar", 1366, 900], ["en", 1366, 900]];

export default async function check({ origin, as, addPerson }) {
  async function order(person, number) {
    const subject = randomUUID();
    await as(null, `SELECT souqak.notify('vendor.order.new', $1, person => $2, business => 'test-one',
      permission => 'vendor.order.read', vals => jsonb_build_object('number', $3::text))`, [subject, person.accountId, String(number)]);
  }
  const people = [];
  // One after another: addPerson() keeps one confirmation code at a time.
  for (const [lang, width] of views) {
    const person = await addPerson(`back${lang}${width}`);
    await as(null, "INSERT INTO souqak.memberships VALUES ($1,'test-one',true,$2)", [person.accountId, ["vendor.order.read", "vendor.catalog.read"]]);
    for (let n = 1; n <= 36; n++) await order(person, 7000 + n);
    people.push(person);
  }

  const cases = createCases({ seconds: 60 });
  const browser = await chromium.launch({ channel: "chrome" });
  // Playwright starts Chrome without the cache for Back that every person has.
  const cached = await chromium.launch({ channel: "chrome", ignoreDefaultArgs: ["--disable-back-forward-cache"] });
  try {
    const done = await Promise.allSettled(views.map((view, at) => journey(...view, people[at])));
    for (const { status, reason } of done) if (status === "rejected") cases.fail(String(reason?.stack ?? reason));
    cases.end();
  } finally {
    await Promise.all([browser.close(), cached.close()]);
  }

  async function visitor(from, lang, width, height, person) {
    const phone = width < 500;
    const context = await from.newContext({ viewport: { width, height }, isMobile: phone, hasTouch: phone });
    await context.addCookies([{ url: origin, name: "souqak-lang", value: lang }]);
    const page = await context.newPage();
    page.setDefaultNavigationTimeout(90_000);
    await page.goto(origin + "/vendor/home?tab=notifications");
    await page.locator("#email").fill(person.email);
    await page.locator("#password").fill(person.password);
    await page.locator("#password").press("Enter");
    await expect(page).toHaveURL(url => url.pathname === "/vendor/home", { timeout: 90_000 });
    return page;
  }

  async function journey(lang, width, height, person) {
    const name = `${lang}-${width}`;
    const page = await visitor(browser, lang, width, height, person);
    let alive = true;
    const run = async (title, work) => {
      if (alive) alive = await cases.run(`${name}: ${title}`, work, { abandon: () => page.context().close() });
      else cases.fail(`${name}: ${title}: not run, an earlier case hung`);
    };

    for (const second of [false, true]) for (const [where, at] of [["near-top", 0], ["middle", second ? 8 : 10], ["last", -1]])
      await run(`${second ? "older page" : "first page"}, ${where} row, Enter`, async () => {
        await show(page, lang, second);
        const row = await rowAt(page, at), next = await nextStop(page, lang, row);
        await put(page, row, where === "last" ? null : 120);
        const before = await leave(page, row);
        await same(page, row, before);
        await page.keyboard.press("Tab");
        assert.equal(await stop(page), next, "the next Tab stop");
      });

    // Opened by mouse, a row can stand half outside the window. Nothing changed, so it has to come back like that.
    for (const cut of ["top", "bottom"]) await run(`mouse, row cut off at the ${cut}`, async () => {
      await show(page, lang);
      const row = await rowAt(page, 10), next = await nextStop(page, lang, row);
      const before = await clickCut(page, row, cut);
      await same(page, row, before);
      assert.ok(await visiblePart(page, row) < .9, "the row was moved into view");
      await page.keyboard.press("Tab");
      assert.equal(await stop(page), next, "the next Tab stop");
    });

    // Ticks are lost on Back, as before. Only a bar with another height is another layout.
    await run("ticked notices before opening", async () => {
      await show(page, lang);
      const row = await rowAt(page, 10), bar = page.getByTestId("notice-bar");
      const tall = () => bar.evaluate(one => one.getBoundingClientRect().height);
      const empty = await tall();
      for (const at of [2, 3]) await page.locator("main li[data-read] input[type=checkbox]").nth(at).press("Space");
      await expect(bar).toHaveAttribute("data-chosen", "true");
      const ticked = await tall();
      await put(page, row, 120);
      const before = await leave(page, row);
      await expect(page.locator("#" + row)).toBeFocused({ timeout: 20_000 });
      await settle(page);
      await expect(page.locator("main li[data-read] input:checked")).toHaveCount(0);
      const now = await tall();
      console.log(`   ${name}: the bar is ${empty} high without ticks, ${ticked} with two, ${now} after Back`);
      assert.equal(now, empty, "the bar after Back is the bar without ticks");
      if (Math.abs(now - ticked) < .5) await same(page, row, before);
      else await kept(page, row, before);
    });

    // The other cases once on a phone in Arabic and once on a computer in English.
    if (name !== "ar-390" && name !== "en-1366") return void await page.context().close().catch(() => {});

    await run("two notices opened in a row, each Back to its own place", async () => {
      await show(page, lang);
      const first = await rowAt(page, 5), then = await rowAt(page, 12);
      await put(page, first, 120);
      const one = await open(page, first);
      await put(page, then, 200);
      const two = await open(page, then);
      await page.goBack();
      await same(page, then, two);
      await page.goBack();
      await same(page, first, one);
    });

    await run("Forward to the notice and Back again", async () => {
      await show(page, lang);
      const row = await rowAt(page, 10);
      await put(page, row, 120);
      const before = await leave(page, row);
      await same(page, row, before);
      await page.goForward();
      await expect(page.locator("#vendor-notification")).toBeFocused({ timeout: 20_000 });
      await page.goBack();
      await same(page, row, before);
    });

    await run("a reload after Back does not use the place", async () => {
      await show(page, lang);
      const row = await rowAt(page, 10), before = await clickCut(page, row, "top");
      await same(page, row, before);
      await page.reload();
      await inView(page, row);
    });

    await run("a page from the browser's cache, which loads itself again", async () => {
      await show(page, lang);
      const row = await rowAt(page, 10);
      await put(page, row, 120);
      const before = await leave(page, row);
      await same(page, row, before);
      await page.evaluate(() => { scrollTo({ top: 0, behavior: "instant" }); window.before = true; });
      await page.evaluate(() => dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }))).catch(() => {});
      await page.waitForFunction(() => !window.before);
      await same(page, row, before);
      // That was for this one return. A reload after it is a reload again.
      const cut = await clickCut(page, row, "top");
      await same(page, row, cut);
      await page.evaluate(() => { window.before = true; dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })); }).catch(() => {});
      await page.waitForFunction(() => !window.before);
      await same(page, row, cut);
      await page.reload();
      await inView(page, row);
    });

    await run("with the browser's cache for Back switched on", async () => {
      const other = await visitor(cached, lang, width, height, person);
      try {
        await show(other, lang);
        const row = await rowAt(other, 10);
        await put(other, row, 120);
        const before = await leave(other, row);
        await same(other, row, before);
        console.log(`   ${name}: with the cache on, Back was a "${await other.evaluate(() => performance.getEntriesByType("navigation")[0].type)}" load`);
      } finally {
        await other.context().close();
      }
    });

    await run("a session check after Back keeps the later place", async () => {
      await show(page, lang);
      const row = await rowAt(page, 10), later = await rowAt(page, 4);
      await put(page, row, 120);
      const before = await leave(page, row);
      await same(page, row, before);
      await put(page, later, 160);
      const now = await measure(page, later);
      await page.evaluate(() => dispatchEvent(new Event("focus")));
      await same(page, later, now);
    });

    for (const [what, size] of [["lower", { width, height: 480 }], ["narrower", { width: width - 60, height }]])
      await run(`a ${what} window`, async () => {
        await show(page, lang);
        const row = await rowAt(page, 10);
        // Low in the window, so that the old place is outside the lower window.
        await put(page, row, height - 120);
        await open(page, row);
        try {
          await page.setViewportSize(size);
          await page.goBack();
          await inView(page, row);
        } finally {
          await page.setViewportSize({ width, height });
        }
      });

    await run("the other language", async () => {
      await show(page, lang);
      const row = await rowAt(page, 10);
      await put(page, row, 120);
      const before = await open(page, row);
      try {
        await page.context().addCookies([{ url: origin, name: "souqak-lang", value: lang === "ar" ? "en" : "ar" }]);
        await page.goBack();
        await expect(page.locator("main > [lang]")).toHaveAttribute("lang", lang === "ar" ? "en" : "ar");
        await kept(page, row, before);
      } finally {
        await page.context().addCookies([{ url: origin, name: "souqak-lang", value: lang }]);
      }
    });

    await run("a missing or invalid place works as without one", async () => {
      await show(page, lang);
      const row = await rowAt(page, 10), other = await rowAt(page, 3);
      await put(page, row, 120);
      await leave(page, row);
      await inView(page, row);
      for (const wrong of [undefined, null, "x", {}, { id: other, top: 0, offset: 0, width, height }, { id: row, top: "0", offset: 0, width, height }]) {
        await page.evaluate(place => history.replaceState({ ...history.state, souqakPlace: place }, ""), wrong);
        await page.goForward();
        await expect(page.locator("#vendor-notification")).toBeFocused({ timeout: 20_000 });
        await page.goBack();
        await inView(page, row);
      }
    });

    await run("what the history entry held before is still there", async () => {
      await show(page, lang);
      const row = await rowAt(page, 10);
      await page.evaluate(() => history.replaceState({ ...history.state, somebodyElse: "kept" }, ""));
      await put(page, row, 120);
      await leave(page, row);
      await inView(page, row);
      assert.equal(await page.evaluate(() => history.state?.somebodyElse), "kept");
    });

    // These two change the list, so they come last.
    await run("a new notice on top", async () => {
      await show(page, lang);
      const row = await rowAt(page, 10);
      await put(page, row, 120);
      const before = await open(page, row);
      await order(person, 7099);
      await page.goBack();
      await expect(page.locator("main li[data-read]").first()).toContainText("7099");
      await kept(page, row, before);
      assert.ok(await page.evaluate(() => scrollY) > before.scroll + 20, "the new notice must have moved the row, or this proves nothing");
    });

    await run("the row is gone", async () => {
      await show(page, lang);
      const row = await rowAt(page, 10);
      await put(page, row, 120);
      const before = await open(page, row);
      await as(null, "UPDATE souqak.notifications SET read_at=now() WHERE id=$1", [row.slice("notice-".length)]);
      await page.goBack();
      await expect(page.locator("main li[data-read]")).toHaveCount(20);
      await expect(page.locator("#" + row)).toHaveCount(0);
      await settle(page);
      assert.equal(await page.evaluate(() => document.activeElement === document.body), true, "nothing has the keyboard");
      near(await page.evaluate(() => scrollY), before.scroll, "scroll");
    });
    await page.context().close().catch(() => {});
  }

  async function show(page, lang, second = false) {
    await page.goto(origin + list);
    if (second) await page.getByRole("link", { name: older[lang], exact: true }).press("Enter");
    await expect(page.locator("main li[data-read]")).toHaveCount(second ? 16 : 20);
    await settle(page);
  }
}

/** The fonts are there, and neither the scroll nor the height of the page changes any more. */
async function settle(page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    for (let calm = 0, last = ""; calm < 5;) {
      await new Promise(requestAnimationFrame);
      const now = `${scrollY} ${document.documentElement.scrollHeight}`;
      calm = now === last ? calm + 1 : 0;
      last = now;
    }
  });
}

const rowAt = (page, at) => page.locator("main li[data-read] a[id^=notice-]").nth(at).getAttribute("id");
const near = (now, before, what) => assert.ok(Math.abs(now - before) <= 1, `${what} ${before} before, ${now} after Back`);

/** The keyboard on the row, `offset` px below the top of the window. Without an offset, wherever focus itself scrolls. */
async function put(page, id, offset) {
  const now = await page.evaluate(([id, offset]) => {
    const row = document.getElementById(id);
    if (offset !== null) scrollTo({ top: row.getBoundingClientRect().top + scrollY - offset, behavior: "instant" });
    row.focus({ preventScroll: offset !== null });
    return { offset: row.getBoundingClientRect().top, scroll: scrollY };
  }, [id, offset]);
  assert.ok(now.scroll > 0, "the page must be scrolled, or this proves nothing");
  if (offset !== null) assert.ok(Math.abs(now.offset - offset) <= 1, `the row stands at ${now.offset}, not at ${offset}`);
  await settle(page);
}

const measure = (page, id) => page.evaluate(id => ({ address: location.href.split("#")[0], scroll: scrollY,
  offset: document.getElementById(id).getBoundingClientRect().top }), id);

/** Opens the row that has the keyboard, and says where it stood. */
async function open(page, id, act = () => page.keyboard.press("Enter")) {
  const before = await measure(page, id);
  await act();
  await expect(page).toHaveURL(url => url.searchParams.get("notice") === id.slice("notice-".length));
  await expect(page.locator("#vendor-notification")).toBeFocused({ timeout: 20_000 });
  return before;
}

async function leave(page, id, act) {
  const before = await open(page, id, act);
  await page.goBack();
  return before;
}

/** Half of the row's link stands outside the window. The mouse opens it on the other half, and Back follows. */
async function clickCut(page, id, cut) {
  const at = await page.evaluate(([id, cut]) => {
    const row = document.getElementById(id), { top, height } = row.getBoundingClientRect();
    scrollTo({ top: top + scrollY - (cut === "top" ? -height / 2 : innerHeight - height / 2), behavior: "instant" });
    const box = row.getBoundingClientRect();
    const x = box.left + box.width / 2, y = cut === "top" ? box.bottom / 2 : (box.top + innerHeight) / 2;
    return { x, y, hit: row.contains(document.elementFromPoint(x, y)) };
  }, [id, cut]);
  assert.ok(at.hit, "the mouse must meet the row's link");
  await settle(page);
  const part = await visiblePart(page, id);
  assert.ok(part > .2 && part < .8, `the row must be cut off, but ${part} of it is in the window`);
  return leave(page, id, () => page.mouse.click(at.x, at.y));
}

const visiblePart = (page, id) => page.evaluate(id => {
  const { top, bottom, height } = document.getElementById(id).getBoundingClientRect();
  return Math.max(0, Math.min(bottom, innerHeight) - Math.max(top, 0)) / height;
}, id);

/** Nothing changed: the same row, address and scroll. */
async function same(page, id, before) {
  await expect(page.locator("#" + id)).toBeFocused({ timeout: 20_000 });
  await settle(page);
  const now = await measure(page, id);
  assert.equal(now.address, before.address, "the address");
  near(now.scroll, before.scroll, "scroll");
  near(now.offset, before.offset, "the row in the window");
  console.log(`   ${id.slice(0, 15)}: scroll ${before.scroll} before, ${now.scroll} after Back`);
}

/** Something above the row changed: it stands at the same distance from the top of the window. */
async function kept(page, id, before) {
  await inView(page, id);
  near((await measure(page, id)).offset, before.offset, "the row in the window");
}

async function inView(page, id) {
  await expect(page.locator("#" + id)).toBeFocused({ timeout: 20_000 });
  await settle(page);
  assert.ok(await visiblePart(page, id) > .99, "the row must be fully in the window");
}

/** The stop after this row, read from the list: the tick box of the next row, or the first link to another page. */
const nextStop = (page, lang, id) => page.evaluate(([id, name]) => {
  const next = document.getElementById(id).closest("li").nextElementSibling;
  return next ? "choose-" + next.querySelector("a[id^=notice-]").id.slice("notice-".length)
    : document.querySelector(`nav[aria-label="${name}"] a`).getAttribute("href");
}, [id, pages[lang]]);
const stop = page => page.evaluate(() => document.activeElement.id || document.activeElement.getAttribute("href"));
