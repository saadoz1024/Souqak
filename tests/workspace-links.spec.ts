import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

for (const lang of ["ar", "en"]) {
  test(
    "storefront opens dashboards and the supplier workspace by keyboard " +
      lang,
    async ({ page }, info) => {
      await page.goto("/");
      if (lang === "en") await page.getByTestId("language").click();
      const directory = page.locator('header a[href="/dashboards"]');
      const supplier = page.locator('header a[href="/supplier/home"]');
      await expect(directory).toHaveAccessibleName(
        lang === "ar" ? "لوحات التحكم" : "Dashboards",
      );
      await expect(supplier).toHaveAccessibleName(
        lang === "ar" ? "لوحة المورّد" : "Supplier dashboard",
      );
      await page.evaluate(() => document.fonts.ready);
      for (const link of [directory, supplier]) {
        await expect(link).toBeInViewport({ ratio: 1 });
        const box = (await link.boundingBox())!;
        expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
      }
      await page.screenshot({ path: info.outputPath("navigation.png") });
      expect(
        (
          await new AxeBuilder({ page }).include("header").analyze()
        ).violations.map((v) => v.id),
      ).toEqual([]);
      await directory.press("Enter");
      await expect(page).toHaveURL("/dashboards");
      await expect(page.locator("html")).toHaveAttribute("lang", lang);
      for (const role of ["vendor", "supplier", "investor", "factory"]) {
        await expect(
          page.locator('main a[href="/' + role + '/home"]'),
        ).toBeVisible();
      }
      await expect(page.locator('main a[href="/vendor/home?tab=suppliers"]')).toBeVisible();
      await page.goBack();
      await supplier.press("Enter");
      await expect(page).toHaveURL("/supplier/home");
      await page.locator('main a[href="/supplier"]').first().press("Enter");
      await expect(page).toHaveURL("/supplier");
      await expect(
        page.getByRole("dialog").getByRole("heading", { level: 1 }),
      ).toHaveText(lang === "ar" ? "حالة الطلب" : "Order status");
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("open-record")).toBeFocused();
      await page.goto("/?shop=1");
      await expect(page.locator('footer a[href="/dashboards"]')).toBeVisible();
      await expect(page.locator('footer a[href="/supplier/home"]')).toBeVisible();
    },
  );
}
