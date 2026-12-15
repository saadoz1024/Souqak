import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

for (const lang of ["ar", "en"]) {
  test(
    "category menu shows only eligible product covers and counts " + lang,
    async ({ page, request }, info) => {
      const visible = (await (await request.get("/api/catalog")).json())
        .items as { category: string; image: string }[];
      await page.goto("/");
      if (lang === "en") await page.getByTestId("language").click();
      const trigger = page.locator("button#catalog-category");
      await trigger.press("Enter");
      const panel = page.getByRole("listbox");
      await expect(panel).toBeVisible();
      const groups = new Set(visible.map((p) => p.category));
      await expect(panel.locator("[data-category]")).toHaveCount(groups.size);
      for (const group of groups) {
        const row = panel.locator('[data-category="' + group + '"]');
        const items = visible.filter((p) => p.category === group);
        expect(items.map((p) => p.image)).toContain(
          await row.locator("img").getAttribute("src"),
        );
        await expect(row.locator("small")).toHaveText(String(items.length));
      }
      await expect(panel.locator('img[src="/design/cup.webp"]')).toHaveCount(0);
      await page.screenshot({ path: info.outputPath("categories.png") });
      expect(
        (
          await new AxeBuilder({ page }).include("header").analyze()
        ).violations.map((v) => v.id),
      ).toEqual([]);
      await trigger.press("Escape");
      await expect(trigger).toBeFocused();
    },
  );
}
