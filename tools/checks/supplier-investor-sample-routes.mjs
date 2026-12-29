// What people see at /supplier, /investor, /investor/home and /dashboards, in Chrome. After a build:
//   node tools/app-local.mjs <unused port> tools/checks/supplier-investor-sample-routes.mjs
// SOUQAK_CHECK_LANG=ar or en runs one language, SOUQAK_SHOTS=<folder> keeps pictures.
// tests/supplier-investor-sample-routes-native.mjs reads what the server sends, on every pull request.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import AxeBuilder from "@axe-core/playwright";
import { chromium, expect } from "@playwright/test";
import { addInvestors } from "../../tests/fixtures/investor-people.mjs";

const languages = process.env.SOUQAK_CHECK_LANG ? [process.env.SOUQAK_CHECK_LANG] : ["ar", "en"];
const words = {
  ar: { closed: "لوحة التحكم غير متاحة هنا بعد.", messages: "الرسائل", overview: "الرئيسية", chats: "الدردشات", store: "العودة إلى الصفحة الرئيسية", other: "English" },
  en: { closed: "The dashboard is not available here yet.", messages: "Messages", overview: /^(Home|Overview)$/, chats: /Chats|Conversations/, store: "Back to the home page", other: "العربية" },
};
const lists = {
  ar: { stored: "يعتمد ما يظهر لك على صلاحيات حسابك. لا يغيّر اختيار اللوحة صلاحياتك.", sample: "بيانات تجريبية للمعاينة فقط. لا يغيّر اختيار اللوحة صلاحياتك." },
  en: { stored: "What you see depends on your account’s permissions. Opening a dashboard does not change your permissions.", sample: "Sample data only. Opening a dashboard does not change your permissions." },
};
const samples = ["متجر الورق الملوّن", "Colour Paper Shop", "بيانات تجريبية", "Sample data", "Illustrative data", "إجمالي الطلبات", "Total orders", "قائمة الطلبات", "Order list"];

export default async function check({ origin, as, people, addPerson }) {
  Object.assign(process.env, { SOUQAK_LOCAL_CONVERSATIONS: "1", SOUQAK_MESSAGES: "1" });
  await addInvestors(as, addPerson);
  const shots = process.env.SOUQAK_SHOTS;
  if (shots) await mkdir(shots, { recursive: true });
  const browser = await chromium.launch({ channel: "chrome" }), session = { nobody: [] };
  try {
    for (const who of ["reader", "withoutMessages", "mill"]) {
      const context = await browser.newContext(), { email, password } = people[who];
      assert.equal((await context.request.post(origin + "/api/account/sign-in", { headers: { Origin: origin }, data: { email, password } })).status(), 200, who);
      session[who] = await context.cookies();
      await context.close();
    }
    for (const lang of languages) for (const viewport of [{ width: 390, height: 844 }, { width: 1366, height: 900 }]) {
      const t = words[lang], phone = viewport.width === 390, name = `${lang}-${viewport.width}`, other = lang === "ar" ? "en" : "ar";
      async function open(who, work, cookie = lang) {
        const context = await browser.newContext({ viewport, isMobile: phone, hasTouch: phone });
        await context.addCookies([...session[who], { name: "souqak-lang", value: cookie, url: origin }]);
        const page = await context.newPage(), problems = [], asked = [], hops = [];
        page.setDefaultTimeout(10_000);
        page.on("pageerror", error => problems.push(error.message));
        page.on("console", message => { if (message.type() === "error") problems.push(message.text()); });
        page.on("request", request => {
          const { pathname } = new URL(request.url());
          if (/^\/api\/(dashboard|local-conversations)/.test(pathname)) asked.push(pathname);
          if (request.isNavigationRequest()) hops.push(pathname);
        });
        try { await work(page, { asked, hops, problems }); assert.deepEqual(problems, []); } finally { await context.close(); }
      }
      const shot = (page, label) => shots && page.screenshot({ path: `${shots}/${name}-${label}.png` });
      async function clean(page, asked, label) {
        await page.waitForLoadState("networkidle");
        const seen = await page.content() + await page.locator("body").innerText();
        for (const sample of samples) assert.ok(!seen.includes(sample), `${name} ${label}: ${sample}`);
        assert.deepEqual(asked, [], label + " asks nothing of the sample routes");
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), label + " scrolls sideways");
        await shot(page, label);
      }
      const shown = async page => {
        await expect(page.getByText(t.closed, { exact: true })).toBeVisible();
        await expect(page.locator("html")).toHaveAttribute("lang", lang);
        await expect(page.locator("html")).toHaveAttribute("dir", lang === "ar" ? "rtl" : "ltr");
      };

      for (const who of ["nobody", "withoutMessages", "reader"]) await open(who, async (page, { asked }) => {
        for (const path of ["/investor", "/investor/home"]) {
          await page.goto(origin + path);
          await shown(page);
          await expect(page.locator("main").getByRole("link", { name: t.messages, exact: true })).toHaveCount(who === "reader" ? 1 : 0);
          for (const link of await page.locator("main a").all()) assert.ok((await link.boundingBox()).height >= 44);
          await clean(page, asked, who + path.replaceAll("/", "-"));
        }
        const { violations } = await new AxeBuilder({ page }).include("main").analyze();
        assert.deepEqual(violations.map(({ id }) => id), []);
      });
      console.log(`ok - ${name}: the notice for three visitors at both addresses`);

      // To the messages by keyboard and back by the page's own link, with a cookie in the other language: the address keeps it.
      await open("reader", async (page, { asked, hops }) => {
        await page.goto(`${origin}/investor/home?lang=${lang}`);
        await shown(page);
        await page.locator("main").getByRole("link", { name: t.messages, exact: true }).focus();
        await page.keyboard.press("Enter");
        await page.waitForURL(`${origin}/investor/conversations?lang=${lang}`);
        await expect(page.getByRole("heading", { name: t.chats }).first()).toBeVisible();
        await page.waitForLoadState("networkidle");
        await shot(page, "messages");
        await page.locator(`a[href="/investor/home?lang=${lang}"]:visible`).first().click();
        await page.waitForURL(`${origin}/investor/home?lang=${lang}`);
        await shown(page);
        await clean(page, asked, "returned");
        assert.deepEqual(hops, ["/investor/home", "/investor/conversations", "/investor/home"], "no redirect on the way");
        await page.goBack();
        assert.equal(new URL(page.url()).pathname, "/investor/conversations");
        await page.goForward();
        await shown(page);
      }, other);
      // The language button of the frame changes the notice and its link.
      await open("reader", async page => {
        await page.goto(origin + "/investor");
        await shown(page);
        await page.getByTestId("language").click();
        await expect(page.getByText(words[other].closed, { exact: true })).toBeVisible();
        await expect(page.locator("main").getByRole("link", { name: words[other].messages, exact: true })).toHaveAttribute("href", "/investor/conversations?lang=" + other);
      });
      console.log(`ok - ${name}: to the messages and back, and the language button`);

      for (const [who, path] of [["nobody", "/sign-in"], ["mill", "/supplier/overview"]]) await open(who, async (page, { asked }) => {
        await page.goto(origin + "/privacy");
        await page.goto(origin + "/supplier?store=paper-mill");
        await page.waitForURL(url => url.pathname === path);
        const { searchParams } = new URL(page.url());
        assert.equal(who === "nobody" ? searchParams.get("next") : searchParams.get("store"), who === "nobody" ? "/supplier/overview?store=paper-mill" : "paper-mill");
        await clean(page, asked, who + "-supplier");
        if (who === "mill") await expect(page.getByText(/ليست لديك صلاحية|You do not have the right/)).toHaveCount(0);
        await page.goBack();
        assert.equal(new URL(page.url()).pathname, "/privacy", "Back leaves, and does not come round again");
      });
      console.log(`ok - ${name}: /supplier leads on, signed in and signed out`);

      for (const who of ["nobody", "mill"]) await open(who, async (page, { asked }) => {
        await page.goto(origin + "/dashboards");
        await expect(page.getByText(lists[lang].stored, { exact: true })).toBeVisible();
        await page.getByText(lists[lang].stored, { exact: true }).scrollIntoViewIfNeeded();
        await clean(page, asked, who + "-dashboards");
        await page.getByTestId("language").click();
        await expect(page.getByText(lists[other].stored, { exact: true })).toBeVisible();
      });
      console.log(`ok - ${name}: the list of dashboards does not speak of samples`);

      const { SOUQAK_DATABASE_URL: url } = process.env, database = globalThis.souqakDatabase;
      delete process.env.SOUQAK_DATABASE_URL;
      delete globalThis.souqakDatabase;
      try {
        await open("nobody", async page => {
          for (const [path, sample] of [["/supplier", /قائمة الطلبات|Order list/], ["/supplier/home", /لوحة المورّد|Supplier dashboard/], ["/investor", /إجمالي الطلبات|Total orders/], ["/investor/home", /متجر الورق الملوّن|Colour Paper Shop/]]) {
            await page.goto(origin + path);
            await expect(page.locator("main").getByText(sample).first()).toBeVisible();
            await expect(page.getByText(t.closed, { exact: true })).toHaveCount(0);
            assert.equal(new URL(page.url()).pathname, path);
            await shot(page, "demo" + path.replaceAll("/", "-"));
          }
          await page.goto(origin + "/dashboards");
          await expect(page.getByText(lists[lang].sample, { exact: true })).toBeVisible();
        });
      } finally { process.env.SOUQAK_DATABASE_URL = url; globalThis.souqakDatabase = database; }
      console.log(`ok - ${name}: without a database the samples open`);
    }
    console.log("ALL PASS");
  } finally { await browser.close(); }
}
