import { expect, test } from "@playwright/test";

const demo = process.env.SOUQAK_LOCAL_INVESTOR_DEMO === "1";
const watchlist = process.env.SOUQAK_LOCAL_INVESTOR_WATCHLIST === "1";
const directory = "/investor/demo/directory?lang=en";

test.beforeEach(async ({ page, baseURL }) => {
  const session = await page.request.post("/api/dashboard/session", {
    headers: { Origin: new URL(baseURL!).origin },
  });
  expect(session.status()).toBe(204);
});

if (demo && !watchlist) {
  test("Investor demo Back restores the previous Directory search and category", async ({ page }) => {
    await page.goto(directory);
    const search = page.getByRole("searchbox");
    const perfume = page.getByRole("button", { name: "Perfume", exact: true });
    await search.fill("no-match-fixture");
    await perfume.click();
    await page.getByRole("link", { name: "Compare stores", exact: true }).click();
    await expect(page).toHaveURL(/\/investor\/demo\/comparison\?lang=en$/);
    await page.getByRole("link", { name: "Explore stores", exact: true }).click();
    await expect(search).toHaveValue("");
    await page.goBack();
    await expect(page).toHaveURL(/\/investor\/demo\/comparison\?lang=en$/);
    await page.goBack();
    await expect(search).toHaveValue("no-match-fixture");
    await expect(perfume).toHaveAttribute("aria-pressed", "true");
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
    expect((await page.request.get(directory)).status()).toBe(404);
  });
}
