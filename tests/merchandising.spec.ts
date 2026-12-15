import { choose } from "./choose";
import { test, expect } from "@playwright/test";
for (const lang of ["ar", "en"]) {
  test(
    "verified product labels, one category picker and live result counts " +
      lang,
    async ({ page }, info) => {
      await page.goto("/");
      if (lang === "en") await page.getByTestId("language").click();
      await expect(page.locator("#item-goodlands")).toContainText(
        lang === "ar" ? "قطط" : "cat food",
      );
      await page.locator("#item-goodlands").click();
      await page.getByTestId("specs").click();
      await expect(page.locator(".information dl")).toContainText(
        lang === "ar" ? "الحيوانات الأليفة" : "Pet care",
      );
      await page.locator('nav a[href="?shop=1"]').click();
      await expect(page.locator("select[name=category]")).toHaveCount(1);
      const status = page.getByTestId("result-status");
      await expect(status).toContainText("19");
      await expect(status).toHaveAttribute("aria-live", "polite");
      const toggle = page.getByTestId("filter-switch");
      if (await toggle.isVisible()) await toggle.click();
      const field = page.locator("aside input[name=min]");
      await expect(field).toBeVisible();
      const contrast = await field.evaluate((el) => {
        const style = getComputedStyle(el);
        const lum = (value: string) => {
          const rgb = value
            .match(/\d+/g)!
            .slice(0, 3)
            .map((x) => Number(x) / 255)
            .map((x) =>
              x < 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4,
            );
          return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
        };
        return (
          (lum(style.backgroundColor) + 0.05) /
          (lum(style.borderTopColor) + 0.05)
        );
      });
      expect(contrast).toBeGreaterThanOrEqual(3);
      await page.screenshot({ path: info.outputPath("expanded.png") });
      await choose(page,"filter-category","pets");
      await page.locator("aside form button.primary").click();
      await expect(status).toContainText("1");
      await expect(page.getByTestId("product-link")).toHaveCount(1);
      await page.getByTestId("search").fill("absent-demo");
      await page.getByTestId("search").press("Enter");
      await expect(status).toContainText("0");
      await expect(page.getByTestId("empty")).toBeVisible();
    },
  );
}
