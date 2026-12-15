import { expect, test } from "@playwright/test";
test.use({ reducedMotion: "reduce" });
test("at 320px the logo retains a 44px hit area without enlarging the image", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto("/");
  for (const logo of await page.locator("a.logo").all()) {
    expect.soft((await logo.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    expect((await logo.locator("img").boundingBox())!.width).toBe(106);
  }
});
for (const lang of ["ar", "en"]) {
  test(
    "Back restores card after visiting a different list " + lang,
    async ({ page }) => {
      await page.goto("/?category=electronics");
      if (lang === "en") await page.getByTestId("language").click();
      const phone = page.locator("#item-iphone");
      await phone.focus();
      const top = await page.evaluate(() => scrollY);
      await phone.press("Enter");
      const seller = page.locator(".info .merchant");
      await seller.press("Enter");
      await expect(page.locator(".results #item-iphone")).toBeVisible();
      await page.goBack();
      await expect(seller).toBeVisible();
      await page.goBack();
      await expect(phone).toBeFocused();
      expect(Math.abs((await page.evaluate(() => scrollY)) - top)).toBeLessThan(
        3,
      );
      await page.goForward();
      await expect(seller).toBeFocused();
    },
  );
  test(
    "Back to footer and unchanged phone filters " + lang,
    async ({ page }, info) => {
      await page.goto("/");
      if (lang === "en") await page.getByTestId("language").click();
      const store = page.locator('footer a[href^="?store="]').first();
      await store.press("Enter");
      await expect(page.locator(".results")).toBeVisible();
      await page.goBack();
      await expect.soft(store).toBeFocused();
      if (info.project.name === "phone") {
        await page.locator('footer a[href="?shop=1"]').press("Enter");
        const toggle = page.getByTestId("filter-switch");
        await toggle.press("Enter");
        await page.locator("#filter-fields button.primary").press("Enter");
        await expect(toggle).toHaveAttribute("aria-expanded", "false");
        await expect.soft(toggle).toBeFocused();
        await page.goBack();
        await expect(page).toHaveURL("/");
      }
    },
  );
  test(
    "long brand stays inside the product card " + lang,
    async ({ page }, info) => {
      await page.goto("/");
      if (lang === "en") await page.getByTestId("language").click();
      const brand =
        lang === "en"
          ? "SyntheticLongBrandWithoutSpaces"
          : "العلامةالتجاريةالتجريبيةالطويلة";
      await page.route("**/api/catalog?*", async (route) => {
        const response = await route.fetch();
        const data = await response.json();
        const phone = data.items.find(
          (p: { slug: string }) => p.slug === "iphone",
        );
        await route.fulfill({
          json: { items: [{ ...phone, brand }], count: 1 },
        });
      });
      const search = page.getByTestId("search");
      await search.fill("iphone");
      await search.press("Enter");
      const label = page.locator("#item-iphone .summary .between bdi");
      await expect(label).toHaveText(brand);
      await label.scrollIntoViewIfNeeded();
      await page.evaluate(() => document.fonts.ready.then(() => {}));
      await page.screenshot({ path: info.outputPath("brand.png") });
      expect(
        await label.evaluate((node) => {
          const box = node.getBoundingClientRect(),
            card = node.closest("article")!.getBoundingClientRect();
          return (
            box.left >= card.left &&
            box.right <= card.right &&
            node.scrollWidth <= node.clientWidth + 1
          );
        }),
      ).toBe(true);
    },
  );
}
