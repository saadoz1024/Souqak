// The settings pages of a store in a real browser, signed in: drawn in both languages and six widths, saved, and after a lost answer.
//   node tools/app-local.mjs 3150 tools/checks/settings.mjs          (after a build, or with --dev)
// The logo and the cover need one more run with SOUQAK_TEST_UPLOADS=1, the simulated storage. Without it the page must say that uploading is closed.
// SOUQAK_SHOTS=<folder> keeps pictures. SOUQAK_STEPS=<pattern> runs only the cases with such a name, so that
// several of these can share the work: "-ar-" and "-en-" are the two halves.
// coupons.mjs and investment.mjs use the helpers of this file.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { png } from "../../tests/file-samples.ts";
import { launch, settle } from "../frames/gallery.mjs";

const out = process.env.SOUQAK_SHOTS, wanted = new RegExp(process.env.SOUQAK_STEPS ?? "");
export const widths = [1440, 1280, 1024, 768, 390, 360];
/** The store of the test person "vendor", who has every right of a vendor in it. "twoStores" may only look at products in the other. */
export const mine = "test-one", readOnly = "test-three";

/** A browser with one session for each person, and the list of cases. `paths` are fetched once first: with --dev that compiles them. */
export async function start({ origin, people, paths }) {
  if (out) mkdirSync(out, { recursive: true });
  await Promise.all([...paths, "/vendor/start", "/sign-in", "/api/account/sign-in"].map(path => fetch(origin + path, { redirect: "manual" }).then(answer => answer.text())));
  const browser = await launch(), sessions = new Map(), together = [], alone = [], failures = [];
  let passed = 0;

  async function enter(name) {
    const context = await browser.newContext(), page = await context.newPage();
    await page.goto(origin + "/vendor/start");
    await page.waitForURL(url => url.pathname === "/sign-in", { timeout: 60_000 });
    await settle(page);
    await page.fill("#email", people[name].email);
    await page.fill("#password", people[name].password);
    await page.press("#password", "Enter");
    await page.waitForURL(url => url.pathname === "/vendor/start", { timeout: 60_000 });
    const cookies = await context.cookies();
    await context.close();
    return cookies;
  }
  /** Sign in once for each person: five tries a minute are allowed. */
  const session = name => { if (!sessions.has(name)) sessions.set(name, enter(name)); return sessions.get(name); };

  /** `before` gets the page before it loads, to hold or lose an answer. The context closes after the case, also when it fails. */
  async function visit(name, address, lang, width, work, before) {
    const context = await browser.newContext({ viewport: { width, height: width > 500 ? 1024 : 844 }, reducedMotion: "reduce", ...(width < 500 && { isMobile: true, hasTouch: true }) });
    try {
      await context.addCookies([...(await session(name)).filter(one => one.name !== "souqak-lang"), { name: "souqak-lang", value: lang, url: origin }]);
      const page = await context.newPage(), errors = [], sent = [];
      page.on("pageerror", error => errors.push(error.message));
      page.on("console", entry => entry.type() === "error" && errors.push(entry.text()));
      page.on("request", request => request.method() !== "GET" && sent.push(new URL(request.url()).pathname));
      await before?.(page);
      await page.goto(origin + address);
      await settle(page);
      const main = page.locator("main"), n = lang === "ar" ? 0 : 1;
      await work({ context, page, errors, main, n, sent: end => sent.filter(path => path.endsWith(end)).length, status: words => says(main, "status", words), alert: words => says(main, "alert", words) });
    } finally { await context.close(); }
  }
  const shot = (page, name) => out && page.screenshot({ path: `${out}/${name}.png`, fullPage: true });

  async function healthy(page, errors, width) {
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 0, "no sideways scrolling");
    assert.deepEqual(await page.evaluate(() => [...document.images].filter(i => i.complete && !i.naturalWidth).map(i => i.src)), [], "no broken picture");
    if (width < 500) assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("main a, main button, nav[aria-labelledby] button")].filter(e => e.checkVisibility() && (e.getBoundingClientRect().height < 43.5 || e.getBoundingClientRect().width < 43.5)).map(e => e.textContent)), [], "at least 44 px");
    // Where the press lands counts, not what is drawn: a switch is drawn 38 x 20.
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("main [role=switch]")].filter(e => {
      e.scrollIntoView({ block: "center" });
      const { x, y, width, height } = e.getBoundingClientRect();
      return [[-1, -1], [1, -1], [-1, 1], [1, 1]].some(([across, down]) => document.elementFromPoint(x + width / 2 + across * 21.5, y + height / 2 + down * 21.5) !== e);
    }).map(e => e.id)), [], "every switch takes the press on 44 x 44 px");
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("main *")].filter(e => e.childElementCount === 0 && e.textContent.trim() && !e.closest(".spoken,[aria-hidden=true]") && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX !== "visible").map(e => e.textContent)), [], "no cut words");
    const { violations } = await new AxeBuilder({ page }).include("main").include("nav[aria-labelledby]").analyze();
    assert.deepEqual(violations.map(v => v.id + ": " + v.nodes[0].html.slice(0, 120)), []);
    assert.deepEqual(errors, []);
  }
  /** One page as it stands: its title, the direction, a picture, and what every page must have. */
  const drawn = (id, name, address, title, lang, width, more) => together.push([`${id}-${lang}-${width}`, () => visit(name, address, lang, width, async at => {
    await at.main.getByRole("heading", { level: 1, name: title[at.n], exact: true }).waitFor();
    assert.equal(await at.page.locator("html").getAttribute("dir"), at.n ? "ltr" : "rtl");
    await shot(at.page, `${id}-${lang}-${width}`);
    await more?.(at);
    await healthy(at.page, at.errors, width);
  })]);
  /** Somebody without the right gets a notice, and nothing of the page. */
  const denied = (id, address, lang) => together.push([`${id}-denied-${lang}-390`, () => visit("twoStores", address + "?store=" + readOnly, lang, 390, async ({ page, main, errors }) => {
    await main.getByRole("heading").first().waitFor();
    assert.equal(await main.locator("form, table, input").count(), 0, "nothing of the page is there");
    await shot(page, `${id}-denied-${lang}-390`);
    await healthy(page, errors, 390);
  })]);

  async function finish() {
    const chosen = list => list.filter(([id]) => wanted.test(id)), side = chosen(together), last = chosen(alone);
    const run = async ([id, work]) => { try { await work(); passed++; console.log("ok   " + id); } catch (error) { failures.push(id); console.log("FAIL " + id + "\n     " + error.message.split("\n").slice(0, 9).join("\n     ")); } };
    try {
      assert.ok(side.length + last.length, "no case has such a name");
      await Promise.all([1, 2, 3].map(async () => { for (let one; (one = side.shift());) await run(one); }));
      // These change what is stored, so nothing else runs beside them.
      for (const one of last) await run(one);
    } finally { await browser.close(); }
    console.log(`${passed} of ${passed + failures.length} passed`);
    assert.deepEqual(failures, []);
  }
  return { visit, healthy, shot, drawn, denied, alone: (id, work) => alone.push([id, work]), finish };
}

/** The words stand in the message itself, so looking inside it would find nothing. */
export const says = (place, role, words) => place.getByRole(role).filter({ hasText: words }).first().waitFor();
/** The next change reaches the server, and its answer gets lost on the way back. */
export async function lose(page, address) {
  let lost = false;
  await page.route(address, async route => {
    if (lost || route.request().method() === "GET") return route.continue();
    lost = true;
    await route.fetch();
    await route.abort();
  });
}
/** The lines with a hint, and how far each stands below what is above it. */
export const apart = async (place, count) => assert.deepEqual(await place.locator('p[class*="_info_"]').evaluateAll(all =>
  all.map(e => Math.round(e.getBoundingClientRect().top - e.previousElementSibling.getBoundingClientRect().bottom))), Array(count).fill(24), "24 px above every hint line");
export const focused = (page, id) => page.waitForFunction(id => document.activeElement?.id === id, id);

const base = "/vendor/settings", pages = {
  "": ["مرحبًا بك في مركز إدارة متجرك", "Welcome to your store management centre"], investment: ["الملف الاستثماري", "Investment profile"], appearance: ["المظهر", "Appearance"],
  store: ["إعدادات المتجر", "Store settings"], notifications: ["الإشعارات", "Notifications"], security: ["الأمان", "Security"],
};
const to = name => base + (name && "/" + name), at = name => to(name) + "?store=" + mine;
/** A picture of one dot, drawn here: a picture is never kept as text. */
const dot = png(1, 1);
const links = main => main.getByRole("link").evaluateAll(all => all.map(one => one.pathname));
/** What else is measured on a page as it stands. */
const looks = {
  // This person has every right of a vendor, but not "business.plan.manage", so the plan is not offered.
  "": async ({ main }) => assert.deepEqual(await links(main), [to("investment"), "/vendor/products", "/vendor/documents", to("shipping"), to("appearance"), to("store"), to("notifications"), to("security")]),
  investment: ({ main }) => apart(main, 2),
  notifications: async ({ page, main }) => {
    await apart(main, 3);
    // On a phone an alert's name stands above its boxes, on the same edge.
    if (page.viewportSize().width < 760) assert.deepEqual([...new Set(await main.locator("tbody tr").evaluateAll(rows => rows.map(row => {
      const name = document.createRange(), side = document.documentElement.dir === "rtl" ? "right" : "left";
      name.selectNodeContents(row.querySelector("th"));
      return Math.round(name.getBoundingClientRect()[side] - row.querySelector("input").getBoundingClientRect()[side]);
    })))], [0], "the name and its boxes begin on one edge");
  },
};
const saved = ["تم الحفظ", "Saved"], saveWords = ["حفظ التغييرات", "Save changes"];

export default async function check({ origin, people, as }) {
  const kit = await start({ origin, people, paths: Object.keys(pages).map(to) });
  for (const lang of ["ar", "en"]) {
    for (const width of widths) for (const [name, title] of Object.entries(pages)) kit.drawn("settings" + (name && "-" + name), "vendor", at(name), title, lang, width, looks[name]);
    // Somebody who may only look at products is not offered a page that would refuse.
    for (const width of [1440, 390]) kit.drawn("settings-few", "twoStores", to("") + "?store=" + readOnly, pages[""], lang, width, async ({ main }) => assert.deepEqual(await links(main), ["/vendor/products", to("notifications"), to("security")]));
    kit.denied("settings-investment", to("investment"), lang);

    for (const width of [1440, 390]) {
      const open = (name, work) => kit.visit("vendor", at(name), lang, width, async all => work({ ...all, save: all.main.getByRole("button", { name: saveWords[all.n], exact: true }) }));
      const goal = `هدف مختلق ${lang} ${width}`, share = String(width === 390 ? 11 : 12);

      kit.alone(`investment-saves-${lang}-${width}`, () => open("investment", async ({ context, page, errors, main, n, sent, status, alert, save }) => {
        await page.fill("#offer-share", "");
        await page.fill("#offer-goal", "");
        await save.click();
        await focused(page, "offer-share");
        assert.equal(await page.getAttribute("#offer-goal", "aria-invalid"), "true");
        assert.equal(sent("/investment"), 0, "a form with mistakes is not sent");
        await page.fill("#offer-share", share);
        await page.fill("#offer-goal", goal);
        await save.dblclick();
        await status(saved[n]);
        assert.equal(sent("/investment"), 1, "two presses save once");
        await page.reload();
        assert.deepEqual([await page.inputValue("#offer-share"), await page.inputValue("#offer-goal")], [share, goal], "it is stored");
        // The answer gets lost. The page reads again and sees that the change is there.
        await lose(page, "**/api/vendor/store/*/investment");
        await page.fill("#offer-goal", goal + " 2");
        await save.click();
        await status(saved[n]);
        assert.equal(sent("/investment"), 2, "it is read again, not sent again");
        errors.length = 0;
        // Another window saves first. What was typed here stays.
        const other = await context.newPage();
        await other.goto(origin + at("investment"));
        await other.fill("#offer-goal", goal + " 3");
        await other.getByRole("button", { name: saveWords[n], exact: true }).click();
        await says(other, "status", saved[n]);
        await other.close();
        await page.fill("#offer-goal", goal + " 4");
        await save.click();
        await alert(["غيّر شخص آخر هذه الإعدادات قبل حفظك", "Somebody changed these settings before you saved"][n]);
        assert.equal(await page.inputValue("#offer-goal"), goal + " 4");
        await kit.shot(page, `investment-stale-${lang}-${width}`);
        // Leaving with something typed asks first.
        const asked = page.waitForEvent("dialog");
        await page.close({ runBeforeUnload: true });
        assert.equal((await asked).type(), "beforeunload");
        await (await asked).accept();
      }));

      kit.alone(`consent-${lang}-${width}`, () => open("investment", async ({ page, main, n, status, alert }) => {
        const [{ open: isOpen }] = await as(null, "SELECT EXISTS (SELECT FROM souqak.open_shops WHERE id=$1) AS open", [mine]);
        const button = main.getByRole("button", { name: ["حفظ ما يراه المستثمرون", "Save what investors see"][n], exact: true });
        await page.locator("#seen-sales").check();
        await button.click();
        if (!isOpen) return alert(["لا يظهر للمستثمرين إلا متجر مفتوح", "Only an open store can be shown to investors"][n]);
        await status(saved[n]);
        await page.locator("#seen-sales").uncheck();
        await button.click();
        await main.getByText(["متجرك لا يظهر للمستثمرين الآن.", "Your store is not shown to investors now."][n]).waitFor();
      }));

      kit.alone(`appearance-saves-${lang}-${width}`, () => open("appearance", async ({ page, n, status, save }) => {
        for (const size of ["large", "medium"]) {
          await page.locator(`input[name=size][value=${size}]`).check({ force: true });
          await save.click();
          await status(saved[n]);
          await page.reload();
          assert.ok(await page.locator(`input[name=size][value=${size}]`).isChecked(), size + " is stored");
        }
      }));

      kit.alone(`store-saves-${lang}-${width}`, () => open("store", async ({ page, main, n, sent, status, save }) => {
        const name = ["متجر مختلق", "Made-up shop"][n] + " " + width, handle = `made-up-${lang}-${width}`;
        await page.fill("#store-name", "");
        await save.click();
        await focused(page, "store-name");
        assert.equal(sent("/" + mine), 0, "a form with mistakes is not sent");
        await page.fill("#store-name", name);
        await page.fill("#store-handle", handle);
        await page.fill("#store-city", ["مدينة مختلقة", "Made-up city"][n]);
        await page.fill("#store-address", ["شارع مختلق 1", "Made-up street 1"][n]);
        await save.dblclick();
        await status(saved[n]);
        assert.equal(sent("/" + mine), 1, "two presses save once");
        await page.reload();
        assert.deepEqual([await page.inputValue("#store-name"), await page.inputValue("#store-handle")], [name, handle], "it is stored");
        // Customers do not see it yet, and publishing asks first. Escape closes the question, and nothing is published.
        await main.getByRole("button", { name: ["نشر التغييرات", "Publish the changes"][n], exact: true }).click();
        await page.getByRole("dialog").waitFor();
        await page.keyboard.press("Escape");
        await page.getByRole("dialog").waitFor({ state: "hidden" });
        assert.equal(sent("/" + mine), 1, "nothing was published");
      }));

      kit.alone(`store-pictures-${lang}-${width}`, () => open("store", async ({ page, main, n, sent, status, save }) => {
        const logo = page.locator("#store-logoFileId"), text = (...words) => main.getByText(words[n], { exact: true }).waitFor();
        if (process.env.SOUQAK_TEST_UPLOADS !== "1") {
          await text("رفع الصور غير متاح بعد. باقي الإعدادات تعمل كالمعتاد.", "Uploading pictures is not available yet. Everything else on this page works as usual.");
          return assert.ok(await logo.isDisabled(), "nobody can choose a picture");
        }
        await page.fill("#store-name", ["متجر مختلق", "Made-up shop"][n]);
        await page.fill("#store-handle", `made-up-${lang}-${width}`);
        await logo.setInputFiles({ name: "made-up.webp", mimeType: "image/webp", buffer: dot });
        await text("هذا النوع غير مقبول. اختر صورة JPG أو PNG أو GIF.", "This type is not accepted. Choose a JPG, PNG or GIF picture.");
        // Somebody types while the picture is on its way. Saving waits for it, and nothing typed is lost when it arrives.
        const words = ["وصف مختلق", "Made-up description"][n] + " " + width;
        await page.route("**/store-picture", async route => {
          if (route.request().method() === "POST") await new Promise(done => setTimeout(done, 1500));
          await route.continue();
        });
        await logo.setInputFiles({ name: "made-up.png", mimeType: "image/png", buffer: dot });
        await page.fill("#store-description", words);
        await save.click();
        await text("انتظر حتى يكتمل رفع الصورة، ثم احفظ.", "Wait until the picture is uploaded, then save.");
        assert.equal(sent("/" + mine), 0, "nothing is saved without the picture");
        await text("رُفعت الصورة. احفظ التغييرات لتبقى.", "The picture is uploaded. Save the changes to keep it.");
        assert.equal(await page.inputValue("#store-description"), words, "what was typed meanwhile is still there");
        await save.click();
        await status(saved[n]);
        await page.reload();
        assert.equal(await page.inputValue("#store-description"), words, "it is stored");
        // Taken away, brought back, and taken away for good.
        const press = (...name) => main.getByRole("button", { name: name[n], exact: true }).click();
        await press("إزالة الشعار", "Remove logo");
        await press("تراجع عن تغيير الشعار", "Undo change of logo");
        await press("إزالة الشعار", "Remove logo");
        await save.click();
        await status(saved[n]);
        await page.reload();
        await text("رفع الشعار", "Upload logo");
      }));

      kit.alone(`notifications-saves-${lang}-${width}`, () => open("notifications", async ({ page, main, n, sent, status, save }) => {
        const shipped = page.locator('[id="vendor.order.shipped"]'), mail = main.getByRole("checkbox", { name: ["تم شحن الطلب: البريد الإلكتروني", "Order shipped: Email"][n], exact: true });
        await shipped.uncheck();
        assert.ok(await mail.isDisabled(), "a switched off alert has no channels");
        await shipped.check();
        assert.ok(await mail.isEnabled());
        assert.ok(await page.locator('[id="vendor.payment.received"]').isDisabled(), "payments cannot be switched off");
        await page.fill("#quiet-from", "22:00");
        await page.fill("#quiet-to", "22:00");
        await save.click();
        await focused(page, "quiet-to");
        assert.equal(sent("/settings"), 0);
        for (const [end, quiet] of [["07:30", true], ["07:00", false]]) {
          await page.fill("#quiet-to", end);
          await page.locator("#quiet-on").setChecked(quiet);
          await save.click();
          await status(saved[n]);
          await page.reload();
          // The next round types at once. Before the page is ready that would be lost.
          await settle(page);
          assert.deepEqual([await page.inputValue("#quiet-to"), await page.locator("#quiet-on").isChecked()], [end, quiet], "it is stored");
        }
      }));

      // A wrong password counts as a try, so only once for each language.
      if (width === 1440) kit.alone(`security-refuses-${lang}-${width}`, () => open("security", async ({ page, errors, main, n, sent }) => {
        await main.getByRole("button", { name: ["عرض الجلسات", "Show the sessions"][n], exact: true }).click();
        await main.getByRole("listitem").getByText(["هذا الجهاز", "This device"][n], { exact: true }).waitFor();
        await main.getByRole("button", { name: ["تغيير كلمة المرور", "Change password"][n], exact: true }).click();
        const now = main.getByLabel(["كلمة المرور الحالية", "Current password"][n], { exact: true }), send = main.getByRole("button", { name: ["حفظ كلمة المرور الجديدة", "Save the new password"][n], exact: true });
        await send.click();
        await page.waitForFunction(() => document.activeElement?.getAttribute("autocomplete") === "current-password");
        assert.equal(sent("/password"), 0, "an empty form is not sent");
        await now.fill("made-up-wrong-one");
        await main.getByLabel(["كلمة المرور الجديدة", "New password"][n], { exact: true }).fill("made-up-new-one-" + lang);
        await send.dblclick();
        await main.getByText(["كلمة المرور غير صحيحة.", "The password is wrong."][n]).waitFor();
        assert.equal(sent("/password"), 1, "two presses ask once");
        assert.equal(await now.getAttribute("aria-invalid"), "true");
        errors.length = 0;
        await kit.shot(page, `security-wrong-${lang}-${width}`);
        await kit.healthy(page, errors, width);
      }));
    }
  }
  await kit.finish();
}
