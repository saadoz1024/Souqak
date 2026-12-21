import { expect, test } from "@playwright/test";

const demo = process.env.SOUQAK_LOCAL_INVESTOR_DEMO === "1";
const directory = "/investor/demo/directory";
const analytics = "/investor/demo/analytics";

test("Investor demo denies direct entry without a fixture session", async ({ request }) => {
  for (const page of [directory, analytics]) {
    expect((await request.get(page)).status()).toBe(404);
  }
});

test.describe("Investor with a local fixture session", () => {
  test.beforeEach(async ({ page, baseURL }) => {
    const session = await page.request.post("/api/dashboard/session", {
      headers: { Origin: new URL(baseURL!).origin },
    });
    expect(session.status()).toBe(204);
  });

  if (!demo) {
    test("both demo views require the local opt-in", async ({ page }) => {
      for (const route of [directory, analytics]) {
        expect((await page.request.get(route)).status()).toBe(404);
      }
    });
  } else {
    for (const lang of ["ar", "en"] as const) {
      const ar = lang === "ar";
      const query = ar ? "" : "?lang=en";

      test(`Directory drawer returns focus with Close and Escape (${lang})`, async ({ page }, testInfo) => {
        await page.goto(directory + query);
        await expect(page.locator("html")).toHaveAttribute("dir", ar ? "rtl" : "ltr");
        const trigger = page.getByRole("button", {
          name: ar ? "اشترك لمعلومات أكثر عن التاجر — دار السوسن" : "Subscribe for more merchant information — Iris House",
          exact: true,
        });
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
        await page.goto(analytics + query);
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
    }

    test("Directory Back restores filters without putting the search term in the URL", async ({ page }) => {
      await page.goto(directory + "?lang=en");
      const search = page.getByRole("searchbox");
      const perfume = page.getByRole("button", { name: "Perfume", exact: true });
      await search.fill("no-match-fixture");
      await perfume.click();
      await page.getByRole("link", { name: "Store analytics" }).click();
      await expect(page).toHaveURL(/\/investor\/demo\/analytics\?lang=en$/);
      await page.goBack();
      await expect(search).toHaveValue("no-match-fixture");
      await expect(perfume).toHaveAttribute("aria-pressed", "true");
      expect(page.url()).not.toContain("no-match-fixture");
    });
  }
});
