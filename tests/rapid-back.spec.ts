import { expect, test } from "@playwright/test";

for (const lang of ["ar", "en"]) {
  test(
    "immediate Back returns to the Apple rating filter even when the products do not change " +
      lang,
    async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      if (lang === "en") {
        await page.goto("/");
        await page.getByTestId("language").click();
      }
      await page.goto(
        "/?category=electronics&min=99.00&max=729.00&rating=4.5&sort=rating",
      );
      await expect(page.locator("html")).toHaveAttribute("lang", lang);
      const search = page.getByTestId("search");
      await search.fill("Apple");
      await search.press("Enter");
      await expect(page).toHaveURL(/q=Apple/);
      await expect(page.locator("#main")).toBeFocused();

      const original = new URL(page.url());
      expect(original.searchParams.get("rating")).toBe("4.5");
      const removed = new URL(original);
      removed.searchParams.delete("rating");
      const chip = page.locator("#remove-rating");
      await expect(page.getByTestId("product-link")).toHaveCount(2);
      const sort = page.locator("button#sort-products");
      await sort.focus();
      await expect(sort).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(
        page.getByRole("button", {
          name: lang === "ar" ? "عرض شبكي" : "Grid view",
        }),
      ).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(
        page.getByRole("button", {
          name: lang === "ar" ? "عرض قائمة" : "List view",
        }),
      ).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(page.locator("#remove-category")).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(chip).toBeFocused();
      await expect(page.getByTestId("product-link")).toHaveCount(2);
      await chip.evaluate((el) => el.scrollIntoView({ block: "center" }));
      const top = await page.evaluate(() => scrollY);

      // Both URLs have the same two products. Go Back as soon as history changes.
      for (let i = 0; i < 6; i++) {
        await page.keyboard.press("Enter");
        await expect(page).toHaveURL(removed.href);
        await page.goBack();
        await expect(page).toHaveURL(original.href);
        await expect(chip).toBeFocused();
        await expect(page.getByTestId("product-link")).toHaveCount(2);
        await expect
          .poll(() => page.evaluate(() => scrollY))
          .toBeCloseTo(top, 0);
      }
      // A completed return must not affect the next navigation.
      await page.keyboard.press("Enter");
      await expect(page).toHaveURL(removed.href);
      await expect(chip).toHaveCount(0);
      await expect(page.locator("#main")).toBeFocused();
      await expect(page.getByTestId("product-link")).toHaveCount(2);
    },
  );
}
