import { expect, test } from "@playwright/test";
import type { DemoHome, DemoItem } from "../lib/demo-contract";

const demo = process.env.SOUQAK_LOCAL_INVESTOR_DEMO === "1";
const watchlist = process.env.SOUQAK_LOCAL_INVESTOR_WATCHLIST === "1";
const directory = "/investor/demo/directory?lang=en";

test.beforeEach(async ({ page, baseURL }) => {
  const session = await page.request.post("/api/dashboard/session", {
    headers: { Origin: new URL(baseURL!).origin },
  });
  expect(session.status()).toBe(204);
});

test("all Investor demo routes deny anonymous requests", async ({ browser, baseURL }) => {
  const guest = await browser.newContext({ baseURL });
  try {
    for (const view of ["portfolio", "directory", "comparison", "analytics", "chat"]) {
      expect((await guest.request.get("/investor/demo/" + view)).status()).toBe(404);
    }
  } finally {
    await guest.close();
  }
});

if (demo) {
  for (const lang of ["en", "ar"] as const) {
    const ar = lang === "ar";
    const query = ar ? "" : "?lang=en";

    test(`Directory drawer returns focus with Close and Escape (${lang})`, async ({ page }, testInfo) => {
      await page.goto("/investor/demo/directory" + query);
      await expect(page.locator("html")).toHaveAttribute("dir", ar ? "rtl" : "ltr");
      const trigger = page.getByRole("button", {
        name: ar ? /^اشترك لمعلومات أكثر عن التاجر/ : /^Subscribe for more merchant information/,
      }).first();
      await expect(trigger).toBeVisible();
      const drawer = page.getByRole("dialog", { name: ar ? "افتح تحليلات المتجر" : "Unlock store analytics" });
      const close = drawer.getByRole("button", { name: ar ? "إغلاق" : "Close", exact: true });
      await trigger.focus();
      await page.keyboard.press("Enter");
      await expect(close).toBeFocused();
      const plans = drawer.getByRole("button", { name: ar ? "اختر الباقة" : "Choose plan", exact: true });
      await expect(plans).toHaveCount(3);
      for (const plan of await plans.all()) await expect(plan).toBeDisabled();
      await page.screenshot({ path: testInfo.outputPath("plan-drawer.png") });
      await close.click();
      await expect(drawer).toHaveCount(0);
      await expect(trigger).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(close).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(drawer).toHaveCount(0);
      await expect(trigger).toBeFocused();
    });

    test(`Quick market comparison explains the disabled report action (${lang})`, async ({ page }, testInfo) => {
      await page.goto("/investor/demo/analytics" + query);
      const comparison = page.getByRole("region", {
        name: ar ? "مقارنة سريعة مع السوق" : "Quick market comparison",
      });
      const report = comparison.getByRole("button", {
        name: ar ? "عرض تقرير المقارنة بالكامل" : "View full comparison report",
      });
      const reason = ar ? "غير متاح في العرض التجريبي" : "Unavailable in this demo";
      await expect(report).toBeVisible();
      await expect(report).toBeDisabled();
      await expect(report).toHaveAccessibleDescription(reason);
      await expect(comparison.getByText(reason)).toBeVisible();
      await page.screenshot({ path: testInfo.outputPath("quick-comparison.png") });
    });

    test(`Investor chat previews search and the selected frame in ${lang}`, async ({ page }, info) => {
      const ar = lang === "ar";
      const url = "/investor/demo/chat?lang=" + lang;
      await page.goto(url);
      const loom = page.getByRole("button", { name: ar ? /متجر النول التجريبي/ : /Loom Demo Store/ });
      const paper = page.getByRole("button", { name: ar ? /متجر الورق التجريبي/ : /Paper Demo Store/ });
      const search = page.getByRole("searchbox");
      await expect(paper).toHaveAccessibleName(ar ? /الرسائل غير المقروءة: 2/ : /Unread messages: 2/);
      const longSummary = page.getByText(ar ? "أصبح وصف المنتجات التجريبية جاهزًا." : "The demo product description is ready.", { exact: true });
      await expect(longSummary).toBeVisible();
      expect(await longSummary.evaluate(summary => summary.scrollWidth)).toBeLessThanOrEqual(
        await longSummary.evaluate(summary => summary.clientWidth),
      );
      await search.fill("no-match-fixture");
      await expect(page.getByRole("status")).toHaveText(ar ? "لا توجد دردشات مطابقة" : "No matching conversations");
      await search.fill(ar ? "الورق" : "Paper");
      await expect(loom).toHaveCount(0);
      await expect(paper).toContainText("2");
      await search.fill("");
      await loom.focus();
      await page.keyboard.press("Enter");
      const composer = page.getByRole("textbox", { name: ar ? "اكتب رسالتك…" : "Write your message…" });
      await expect(composer).toBeVisible();
      await expect(composer).toHaveAttribute("readonly", "");
      await expect(page.getByRole("button", { name: ar ? "إرسال" : "Send", exact: true })).toBeDisabled();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        await page.evaluate(() => innerWidth),
      );
      await page.screenshot({ path: info.outputPath(`investor-chat-${lang}.png`) });
      if (info.project.name === "phone") {
        const back = page.getByRole("button", { name: ar ? "العودة إلى الدردشات" : "Back to conversations" });
        await expect(back).toBeFocused();
        await back.press("Enter");
        await expect(loom).toBeFocused();
      }
      await paper.click();
      await expect(page.getByText(ar ? "يتوفر ملخص هذه الدردشة فقط." : "Only the summary is available for this conversation.")).toBeVisible();
      await expect(composer).toHaveCount(0);
    });
  }

  test("Investor chat clears the selected conversation when its session is lost", async ({ page, browser, baseURL }) => {
    const url = "/investor/demo/chat?lang=en";
    const sessionUrl = "/api/local-investor/chat-session";
    const guest = await browser.newContext({ baseURL });
    try {
      expect((await guest.request.get(url)).status()).toBe(404);
      expect((await guest.request.get(sessionUrl)).status()).toBe(403);
    } finally {
      await guest.close();
    }
    await page.goto(url);
    const loom = page.getByRole("button", { name: /Loom Demo Store/ });
    await loom.click();
    await expect(page.getByRole("textbox", { name: "Write your message…" })).toBeVisible();
    await page.context().clearCookies();
    const denied = page.waitForResponse(response => response.url().endsWith(sessionUrl) && response.status() === 403);
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    expect((await denied).headers()["cache-control"]).toBe("no-store");
    await expect(page.getByRole("status")).toHaveText("You can’t view conversations.");
    await expect(loom).toHaveCount(0);
    await expect(page.getByRole("textbox", { name: "Write your message…" })).toHaveCount(0);
  });
}

if (demo && !watchlist) {
  test("Investor demo Back restores the previous Directory search, category and city", async ({ page }) => {
    await page.goto(directory);
    const search = page.getByRole("searchbox");
    const perfume = page.getByRole("button", { name: "Perfume", exact: true });
    await search.fill("no-match-fixture");
    await perfume.click();
    const location = page.getByRole("combobox", { name: "Location" });
    await location.click();
    await page.getByRole("option", { name: "Riyadh", exact: true }).click();
    await page.getByRole("link", { name: "Compare stores", exact: true }).click();
    await expect(page).toHaveURL(/\/investor\/demo\/comparison\?lang=en$/);
    await page.getByRole("link", { name: "Explore stores", exact: true }).click();
    await expect(search).toHaveValue("");
    await page.goBack();
    await expect(page).toHaveURL(/\/investor\/demo\/comparison\?lang=en$/);
    await page.goBack();
    await expect(search).toHaveValue("no-match-fixture");
    await expect(perfume).toHaveAttribute("aria-pressed", "true");
    await expect(location).toContainText("Riyadh");
    expect(page.url()).not.toContain("no-match-fixture");
  });

  test("Investor demo updates document language and direction across navigation", async ({ page }) => {
    await page.goto("/investor/demo/chat?lang=en");
    const root = page.locator("html");
    await expect(root).toHaveAttribute("lang", "en");
    await expect(root).toHaveAttribute("dir", "ltr");
    await page.getByRole("link", { name: "العربية" }).click();
    await expect(root).toHaveAttribute("lang", "ar");
    await expect(root).toHaveAttribute("dir", "rtl");
    await page.goBack();
    await expect(root).toHaveAttribute("lang", "en");
    await expect(root).toHaveAttribute("dir", "ltr");
  });
} else if (demo) {
  for (const lang of ["en", "ar"] as const) {
    test(`Directory paginates filtered stores and restores the page on Back (${lang})`, async ({ page }, info) => {
      const ar = lang === "ar";
      const errors: string[] = [];
      page.on("pageerror", error => errors.push(error.message));
      page.on("console", message => {
        if (message.type() === "error") errors.push(message.text());
      });

      const fixtures: DemoItem[] = Array.from({ length: 16 }, (_, index) => ({
        id: `test-directory-${index + 1}`,
        title: {
          ar: `${index < 12 ? "ورق" : "نول"} تجريبي ${index + 1}`,
          en: `${index < 12 ? "Paper" : "Loom"} fixture ${index + 1}`,
        },
        detail: { ar: "متجر تجريبي", en: "Fictional store" },
        status: "listed",
        date: "2026-12-01",
      }));
      await page.route("**/api/local-investor/watchlist", async route => {
        const response = await route.fetch();
        if (!response.ok()) {
          await route.fulfill({ response });
          return;
        }
        const data: DemoHome = await response.json();
        const stores = data.tabs.find(tab => tab.id === "stores");
        expect(stores).toBeDefined();
        stores!.items = fixtures;
        await route.fulfill({ response, json: data });
      });

      await page.goto("/investor/demo/directory?lang=" + lang);
      const pagination = page.getByLabel(ar ? "ترقيم الصفحات" : "Pagination");
      const range = pagination.getByRole("status");
      const current = pagination.locator('[aria-current="page"]');
      const previous = pagination.getByRole("button", { name: ar ? "السابق" : "Previous" });
      const next = pagination.getByRole("button", { name: ar ? "التالي" : "Next" });
      const headings = page.getByRole("heading", { name: ar ? /تجريبي \d+$/ : /fixture \d+$/ });
      const search = page.getByRole("searchbox");
      const query = ar ? "ورق" : "Paper";

      await expect(range).toHaveText(ar ? "عرض 1 إلى 10 من 16 نتيجة" : "Showing 1–10 of 16 results");
      await expect(headings).toHaveCount(10);
      await expect(previous).toBeDisabled();
      await search.fill(query);
      await expect(range).toHaveText(ar ? "عرض 1 إلى 10 من 12 نتيجة" : "Showing 1–10 of 12 results");
      await next.focus();
      await expect(next).toBeFocused();
      await next.press("Enter");
      await expect(range).toHaveText(ar ? "عرض 11 إلى 12 من 12 نتيجة" : "Showing 11–12 of 12 results");
      await expect(headings).toHaveText(fixtures.slice(10, 12).map(item => item.title[lang]));
      await expect(current).toHaveText("2");
      await expect(next).toBeDisabled();
      await expect(next).toBeFocused();
      await next.press("Enter");
      await expect(current).toHaveText("2");
      await expect(previous).toBeEnabled();
      if (info.project.name === "phone") {
        expect(await previous.evaluate(button => button.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        await page.evaluate(() => innerWidth),
      );
      await page.screenshot({ path: info.outputPath(`directory-page-two-${lang}.png`), fullPage: true });

      await page.getByRole("navigation").getByRole("link", {
        name: ar ? "مقارنة المتاجر" : "Compare stores", exact: true,
      }).click();
      await expect(page).toHaveURL(/\/investor\/demo\/comparison/);
      await page.goBack();
      await expect(search).toHaveValue(query);
      await expect(current).toHaveText("2");
      await previous.click();
      await expect(current).toHaveText("1");
      await expect(headings).toHaveCount(10);
      await next.click();
      await search.fill(ar ? "نول" : "Loom");
      await expect(current).toHaveText("1");
      await expect(range).toHaveText(ar ? "عرض 1 إلى 4 من 4 نتيجة" : "Showing 1–4 of 4 results");
      await expect(headings).toHaveCount(4);
      await expect(previous).toBeDisabled();
      await expect(next).toBeDisabled();
      await search.fill("no-match-fixture");
      await expect(range).toHaveText(ar ? "0 نتائج" : "0 results");
      await expect(headings).toHaveCount(0);
      await expect(previous).toBeDisabled();
      await expect(next).toBeDisabled();
      expect(errors).toEqual([]);
    });

    test(`Investor watchlist stays scoped across ${lang} demo screens`, async ({ page }) => {
      const ar = lang === "ar";
      const names = ar ? {
        paper: "متجر الورق الملوّن", hidden: /متجر السلال المنسوجة|متجر الرفوف المعلّقة/,
        directory: "استكشف المتاجر", comparison: "مقارنة المتاجر", analytics: "تحليلات المتجر",
      } : {
        paper: "Colour Paper Shop", hidden: /Woven Baskets|Wall Shelves/,
        directory: "Explore stores", comparison: "Compare stores", analytics: "Store analytics",
      };
      await page.goto("/investor/demo/portfolio?lang=" + lang);
      const main = page.getByRole("main");
      await expect(page.locator("html")).toHaveAttribute("dir", ar ? "rtl" : "ltr");
      for (const view of ["portfolio", "directory", "comparison", "analytics"] as const) {
        if (view !== "portfolio") {
          await page.getByRole("navigation").getByRole("link", { name: names[view], exact: true }).click();
        }
        await expect(main.getByText(names.paper, { exact: true }).first()).toBeVisible();
        await expect(main.getByText(names.hidden)).toHaveCount(0);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
          await page.evaluate(() => innerWidth),
        );
      }
      const period = main.getByRole("combobox", { name: ar ? "الفترة" : "Period" });
      const allTime = ar ? "كل الفترات" : "All time";
      await period.evaluate(element => element.scrollIntoView({ block: "center" }));
      await period.click();
      await page.getByRole("option", { name: allTime, exact: true }).click();
      await expect(main.locator('time[datetime="2026-08-15"]')).toBeVisible();
      await expect(main.locator('time[datetime="2026-12-13"]')).toBeVisible();
      await main.getByRole("link", {
        name: ar ? "قارن بمتجر آخر" : "Compare with another store",
      }).click();
      await expect(page).toHaveURL(/\/investor\/demo\/comparison\?.*\bperiod=all$/);
      await expect(period).toContainText(allTime);
      await expect(main.locator('time[datetime="2026-08-15"]')).toBeVisible();
      await expect(main.locator('time[datetime="2026-12-13"]')).toBeVisible();
    });
  }

  test("a refreshed watchlist replaces an earlier result even when an old read arrives late", async ({ page }) => {
    await page.goto("/investor/demo/directory?lang=en");
    const paper = page.getByRole("heading", { name: "Colour Paper Shop" });
    await expect(paper).toBeVisible();
    let releaseOld!: () => void;
    let oldArrived!: () => void;
    const held = new Promise<void>(resolve => { releaseOld = resolve; });
    const ready = new Promise<void>(resolve => { oldArrived = resolve; });
    let reads = 0;
    await page.route("**/api/local-investor/watchlist", async route => {
      const read = ++reads;
      const response = await route.fetch();
      if (read === 1) {
        oldArrived();
        await held;
        await route.fulfill({ response });
        return;
      }
      const data = await response.json();
      const stores = data.tabs.find((tab: { id: string }) => tab.id === "stores");
      stores.items = stores.items.filter((item: { id: string }) => item.id !== "store-paper");
      await route.fulfill({ response, json: data });
    });
    try {
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));
      await ready;
      await expect(paper).toHaveCount(0);
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));
      await expect(page.getByRole("heading", { name: "Balcony Planters" })).toBeVisible();
      await expect(paper).toHaveCount(0);
    } finally {
      releaseOld();
      await page.unrouteAll({ behavior: "wait" });
    }
    await expect(paper).toHaveCount(0);
  });
} else {
  test("Investor demo returns 404 for a fixture session without the local opt-in", async ({ page }) => {
    for (const view of ["portfolio", "directory", "comparison", "analytics", "chat"]) {
      expect((await page.request.get("/investor/demo/" + view)).status()).toBe(404);
    }
  });
}
