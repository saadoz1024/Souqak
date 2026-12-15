import { expect, test } from "@playwright/test";
for (const lang of ["ar", "en"]) {
  test(
    "compact links, localized prompt and brand selection " + lang,
    async ({ page }, info) => {
      await page.goto("/");
      if (lang === "en") await page.getByTestId("language").click();
      const input = page.getByTestId("search");
      await expect(input).toHaveCSS("direction", lang === "ar" ? "rtl" : "ltr");
      await input.fill(lang === "ar" ? "watch" : "ساعة");
      await expect(input).toHaveCSS("direction", lang === "ar" ? "ltr" : "rtl");
      await page.getByTestId("search-clear").click();
      for (const width of [320, 390, 768]) {
        await page.setViewportSize({ width, height: 844 });
        const more = page.getByTestId("more-links");
        await expect(more).toBeVisible();
        for (const link of await page
          .locator("header nav > a, header nav > button,header .lang")
          .all()) {
          await expect(link).toBeInViewport({ ratio: 1 });
          const box = (await link.boundingBox())!;
          expect(Math.min(box.height, box.width)).toBeGreaterThanOrEqual(44);
        }
        await more.press("Enter");
        await expect(page.locator("#extra-links button:visible")).toHaveCount(
          4,
        );
        await page.keyboard.press("Escape");
        await expect(more).toBeFocused();
        await expect(more).toHaveAttribute("aria-expanded", "false");
      }
      await page.getByTestId("category-electronics").click();
      await page.getByTestId("filter-switch").click();
      const field = page.getByRole("searchbox", {
        name: lang === "ar" ? "ابحث عن علامة تجارية" : "Search brands",
      });
      await field.fill("app");
      await field.press("ArrowDown");
      const list = page.locator("#brand-options");
      await expect(list).toBeFocused();
      await expect(list.getByRole("option", { selected: true })).toContainText(
        "Apple",
      );
      await expect(page.locator("#brand-list")).toHaveValue("Apple");
      await list.press("Home");
      await expect(page.locator("#brand-list")).toHaveValue("");
      await list.press("End");
      await expect(
        list.getByRole("option", { selected: true }),
      ).toHaveAccessibleName(/Apple.*5/);
      await list.press("Escape");
      await expect(field).toBeFocused();
      await page.screenshot({
        path: info.outputPath("brand-focus.png"),
        fullPage: true,
      });
    },
  );
}
