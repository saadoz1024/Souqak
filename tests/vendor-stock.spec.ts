import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

for (const lang of ["ar", "en"]) {
  test(
    "only the authorized Vendor row shows sample stock " + lang,
    async ({ page, context }, info) => {
      const ar = lang === "ar";
      const label = ar ? "المخزون" : "Stock";
      const units = ar ? "١٢ قطعة" : "12 units";
      const capacity = ar ? "٣٥٠ مل" : "350 ml";
      await page.goto("/vendor");
      const drawer = page.getByRole("dialog");
      if (!ar) await page.getByTestId("drawer-language").click();
      await expect(drawer).toContainText(units);
      await expect(drawer).toContainText(capacity);
      await page.keyboard.press("Escape");
      const trigger = page.getByTestId("open-record");
      await expect(trigger).toBeFocused();
      const table = page.locator("main table");
      const cell = table.locator("td").filter({ hasText: units });
      await expect(table.locator("tbody tr")).toHaveCount(1);
      await expect(table.locator("th").nth(2)).toHaveText(label);
      await expect(cell).toBeVisible();
      await expect(cell).toHaveAttribute("data-label", label);
      await expect(table).not.toContainText(capacity);
      await expect(page.locator("main")).toContainText(
        ar ? "بيانات تجريبية" : "Sample data",
      );
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({
        path: info.outputPath("authorized-stock.png"),
        fullPage: true,
      });
      expect(
        (await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id),
      ).toEqual([]);
      const original = page.viewportSize()!;
      for (const width of [320, 390, 768, 1024, 1366]) {
        await page.setViewportSize({ width, height: original.height });
        const layout = await table.evaluate((table) => {
          const cells = Array.from(table.querySelectorAll("td"));
          const box = cells[2].getBoundingClientRect();
          return {
            fits:
              document.documentElement.scrollWidth <= innerWidth &&
              cells.every((c) => c.scrollWidth <= c.clientWidth + 1) &&
              box.left >= 0 &&
              box.right <= innerWidth,
            mobileLabel: getComputedStyle(cells[2], "::before").content,
          };
        });
        expect(layout.fits, "Stock row fits at " + width).toBe(true);
        if (width <= 390) expect(layout.mobileLabel).toContain(label);
      }
      await page.setViewportSize(original);
      await context.clearCookies({ name: /^souqak-dashboard-preview-/ });
      await expect(trigger).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(drawer.getByRole("alert")).toBeVisible();
      await expect(page.locator("main")).not.toContainText(units);
      await expect(page.locator("main")).not.toContainText(capacity);
      await expect(table).toHaveCount(0);
    },
  );
}
