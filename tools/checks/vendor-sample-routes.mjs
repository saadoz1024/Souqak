// What a vendor sees at /vendor and /vendor/conversations, in Chrome. After a build:
//   node tools/app-local.mjs <unused port> tools/checks/vendor-sample-routes.mjs
// With SOUQAK_TEST_PG_BIN it runs on a temporary native PostgreSQL. SOUQAK_SHOTS=<folder> keeps pictures.
// tests/vendor-sample-routes-native.mjs reads what the server sends, on every pull request.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import AxeBuilder from "@axe-core/playwright";
import { chromium, expect } from "@playwright/test";
import { supplierProfiles } from "../../lib/demo-directory.ts";
import { vendorTabs } from "../../lib/demo-vendor.ts";

// One language, so that two of these can run side by side, each on a port of its own.
const languages = process.env.SOUQAK_CHECK_LANG ? [process.env.SOUQAK_CHECK_LANG] : ["ar", "en"];
const store = "test-one", other = "test-two";
const words = {
  ar: { overview: "إجمالي المتجر", choose: "اختر المتجر", refused: "لا يمكنك عرض هذه اللوحة.", closed: "الرسائل غير متاحة هنا بعد.", back: "العودة إلى اللوحة", messages: "الرسائل", sample: "المحادثات" },
  en: { overview: "Store totals", choose: "Choose a store", refused: "You can’t view this dashboard.", closed: "Messages are not available here yet.", back: "Back to dashboard", messages: "Messages", sample: "Conversations" },
};
const samples = [...vendorTabs.flatMap(({ items }) => items.flatMap(({ title }) => [title.ar, title.en])), ...supplierProfiles.flatMap(({ name }) => [name.ar, name.en]),
  "مورّد تجريبي", "Demo supplier", "تحديث المخزون", "Stock update", "موعد التسليم", "Delivery schedule", 'id="workspace"', "conversations_page"];

export default async function check({ origin, as, people, addPerson }) {
  process.env.SOUQAK_LOCAL_CONVERSATIONS = "1";
  delete process.env.SOUQAK_MESSAGES;
  await addPerson("bothStores", { [store]: "all", [other]: "all" });
  await addPerson("withoutOrders", { [store]: "read" });
  await as(null, "UPDATE souqak.memberships SET permissions=permissions || '{business.message.read}' WHERE user_id=$1", [people.vendor.accountId]);
  const shots = process.env.SOUQAK_SHOTS;
  if (shots) await mkdir(shots, { recursive: true });
  const browser = await chromium.launch({ channel: "chrome" });
  const session = { nobody: [] };
  try {
    for (const who of ["vendor", "bothStores", "withoutOrders", "shopper"]) {
      const context = await browser.newContext(), { email, password } = people[who];
      assert.equal((await context.request.post(origin + "/api/account/sign-in", { headers: { Origin: origin }, data: { email, password } })).status(), 200, who);
      session[who] = await context.cookies();
      await context.close();
    }

    for (const lang of languages) for (const viewport of [{ width: 390, height: 844 }, { width: 1366, height: 900 }]) {
      const t = words[lang], phone = viewport.width === 390, name = `${lang}-${viewport.width}`;
      /** A new browser window of one person, that has been on the sign-in page before. */
      async function open(who, work) {
        const context = await browser.newContext({ viewport, isMobile: phone, hasTouch: phone });
        await context.addCookies([...session[who], { name: "souqak-lang", value: lang, url: origin }]);
        const page = await context.newPage(), problems = [], asked = [];
        page.setDefaultTimeout(10_000);
        page.on("pageerror", error => problems.push(error.message));
        page.on("console", message => { if (message.type() === "error") problems.push(message.text()); });
        page.on("request", request => { if (/^\/api\/(dashboard|local-conversations)/.test(new URL(request.url()).pathname)) asked.push(request.url()); });
        try {
          await page.goto(origin + "/privacy");
          await work(page, asked, problems);
          assert.deepEqual(problems, []);
        } finally { await context.close(); }
      }
      async function clean(page, asked, label) {
        await page.waitForLoadState("networkidle");
        const seen = await page.content() + await page.locator("body").innerText();
        for (const sample of samples) assert.ok(!seen.includes(sample), `${name} ${label}: ${sample}`);
        assert.deepEqual(asked, [], "nothing is asked of the sample routes");
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), label + " scrolls sideways");
        if (shots) await page.screenshot({ path: `${shots}/${name}-${label}.png` });
      }

      const cases = [["vendor", "", t.overview], ["vendor", `?store=${store}&lang=${lang}`, t.overview], ["bothStores", "", t.choose], ["bothStores", `?store=${other}&lang=${lang}`, t.overview],
        ["vendor", "?store=no-such-store", t.refused], ["withoutOrders", `?store=${store}`, t.refused], ["shopper", "", t.refused], ["nobody", `?store=${store}`, null]];
      for (const [index, [who, query, shown]] of cases.entries()) await open(who, async (page, asked) => {
        const label = `${index + 1}-${who}`;
        await page.goto(origin + "/vendor" + query);
        if (shown) {
          await expect(page.locator("main").getByText(shown, { exact: true })).toBeVisible();
          assert.equal(new URL(page.url()).pathname, "/vendor/home");
          await expect(page.locator("main > div")).toHaveAttribute("lang", lang);
        } else assert.equal(new URL(page.url()).pathname, "/sign-in");
        await clean(page, asked, label + "-vendor");
        await page.goBack();
        assert.equal(new URL(page.url()).pathname, "/privacy", "Back leaves, and does not come round again");

        await page.goto(origin + "/vendor/conversations" + query);
        await expect(page.getByText(t.closed, { exact: true })).toBeVisible();
        await clean(page, asked, label + "-chats");
        const link = page.getByRole("link", { name: t.back, exact: true });
        assert.ok((await link.boundingBox()).height >= 44);
        const { violations } = await new AxeBuilder({ page }).include("main").analyze();
        assert.deepEqual(violations.map(({ id }) => id), []);
        await link.focus();
        await page.keyboard.press("Enter");
        await page.waitForURL(url => url.pathname === (shown ? "/vendor/home" : "/sign-in"));
        if (shown) await expect(page.locator("main").getByText(shown, { exact: true })).toBeVisible();
        await clean(page, asked, label + "-back");
        await page.goBack();
        await expect(page.getByText(t.closed, { exact: true })).toBeVisible();
      });
      console.log(`ok - ${name}: ${cases.length} visitors at both addresses, the way back, and Back`);

      // The way people come here: the link in the menu of the stored home.
      await open("vendor", async (page, asked) => {
        await page.goto(origin + "/vendor");
        await page.locator("main nav").getByRole("link", { name: t.messages, exact: true }).click();
        await page.getByRole("link", { name: t.back, exact: true }).click();
        await expect(page.locator("main").getByText(t.overview, { exact: true })).toBeVisible();
        assert.equal(new URL(page.url()).searchParams.get("store"), store);
        await clean(page, asked, "menu");
      });
      process.env.SOUQAK_MESSAGES = "1";
      await open("vendor", async (page, asked) => {
        await page.goto(`${origin}/vendor/conversations?store=${store}&lang=${lang}`);
        await expect(page.getByRole("searchbox")).toBeVisible();
        await clean(page, asked, "inbox");
      });
      delete process.env.SOUQAK_MESSAGES;
      console.log(`ok - ${name}: from the menu and back, and the stored inbox with messages switched on`);

      const { SOUQAK_DATABASE_URL: url } = process.env, database = globalThis.souqakDatabase;
      delete process.env.SOUQAK_DATABASE_URL;
      delete globalThis.souqakDatabase;
      try {
        await open("nobody", async (page, asked, problems) => {
          await page.goto(origin + "/vendor");
          await expect(page.locator("#workspace")).toBeVisible();
          await expect(page.getByTestId("language")).toBeEnabled();
          assert.equal(new URL(page.url()).pathname, "/vendor");
          await page.waitForLoadState("networkidle");
          if (shots) await page.screenshot({ path: `${shots}/${name}-demo-vendor.png` });
          await page.goto(origin + "/vendor/conversations?lang=" + lang);
          await expect(page.getByRole("heading", { level: 1, name: t.sample, exact: true })).toBeVisible();
          await page.waitForLoadState("networkidle");
          // A demo session has no chats of its own until a launcher gives it some, so the sample reader is refused them.
          assert.deepEqual(problems.splice(0).filter(text => !text.includes("403")), []);
          if (shots) await page.screenshot({ path: `${shots}/${name}-demo-chats.png` });
        });
      } finally { process.env.SOUQAK_DATABASE_URL = url; globalThis.souqakDatabase = database; }
      console.log(`ok - ${name}: without a database both samples open`);
    }

    // The stored home reads its language from the cookie alone. Said here, so that a change is noticed.
    const context = await browser.newContext();
    await context.addCookies([...session.vendor, { name: "souqak-lang", value: "ar", url: origin }]);
    const page = await context.newPage();
    await page.goto(`${origin}/vendor?store=${store}&lang=en`);
    console.log("note - cookie ar, address lang=en: the home speaks", await page.locator("main > div").getAttribute("lang"), "at", new URL(page.url()).search);
    await page.goto(`${origin}/vendor/conversations?store=${store}&lang=en`);
    console.log("note - and the notice speaks", await page.locator("main").getAttribute("lang"));
    await context.close();
    console.log("ALL PASS");
  } finally { await browser.close(); }
}
