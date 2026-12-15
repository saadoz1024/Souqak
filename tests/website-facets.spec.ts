import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

async function expand(page: Page) {
  const toggle = page.getByTestId("filter-switch");
  if (
    (await toggle.isVisible()) &&
    (await toggle.getAttribute("aria-expanded")) === "false"
  )
    await toggle.press("Enter");
}

for (const lang of ["ar", "en"]) {
  const ar = lang === "ar";
  test(
    "price distribution and brand counts follow visible results " + lang,
    async ({ page }, info) => {
      await page.goto("/?category=electronics&sort=price-asc");
      if (!ar) await page.getByTestId("language").click();
      await expand(page);
      const chart = page.getByRole("img", {
        name: ar ? /توزيع الأسعار/ : /Price distribution/,
      });
      await expect(chart).toBeVisible();
      await expect(chart).toHaveAccessibleName(/99\.00.*3,899\.00/);
      const unusedWidth = await chart.locator(".priceBars").evaluate((el) => {
        const first = el.firstElementChild!.getBoundingClientRect();
        const last = el.lastElementChild!.getBoundingClientRect();
        return (
          el.clientWidth -
          (Math.max(first.right, last.right) - Math.min(first.left, last.left))
        );
      });
      expect(unusedWidth).toBeLessThanOrEqual(1);
      const brands = page.locator("aside select[name=brand]");
      await expect(brands.locator("option")).toHaveText([
        ar ? "كل العلامات" : "All brands",
        "Apple (5)",
        "Studio (1)",
      ]);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: info.outputPath("price-range.png") });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth - innerWidth,
        ),
      ).toBeLessThanOrEqual(0);
      expect(
        (await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id),
      ).toEqual([]);
      await page.locator('#brand-options [data-brand="Apple"]').click();
      await page.locator("aside input[name=max]").fill(ar ? "٧٢٩" : "729");
      await page.locator("aside form button.primary").press("Enter");
      await expect(page.getByTestId("product-link")).toHaveCount(2);
      await expand(page);
      await expect(chart).toHaveAccessibleName(/145\.00.*729\.00/);
      await expect(brands.locator("option:checked")).toHaveText("Apple (2)");
      const remove = page.getByRole("link", {
        name: ar ? /إزالة.*Apple/ : /Remove.*Apple/,
      });
      await expect(remove).toBeVisible();
      expect((await remove.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await remove.press("Enter");
      await expect(page.getByTestId("product-link")).toHaveCount(3);
      await expect(page.getByTestId("sort")).toHaveValue("price-asc");
      await expect(page.locator("aside select[name=category]")).toHaveValue(
        "electronics",
      );
      await page.goBack();
      await expect(remove).toBeFocused();
      await expect(page.getByTestId("product-link")).toHaveCount(2);
    },
  );
  test(
    "single and empty prices never show an unrelated distribution " + lang,
    async ({ page }) => {
      await page.goto("/?category=pets");
      if (!ar) await page.getByTestId("language").click();
      await expand(page);
      const chart = page.locator("aside [role=img]");
      await expect(chart).toHaveAccessibleName(/14\.95/);
      await page.locator("aside input[name=min]").fill("15");
      await page.locator("aside form button.primary").press("Enter");
      await expect(page.getByTestId("empty")).toBeVisible();
      await expand(page);
      await expect(chart).toHaveCount(0);
      await expect(page.locator("aside select[name=brand] option")).toHaveCount(
        1,
      );
    },
  );
  test(
    "featured actions stay clear of artwork and open their product " + lang,
    async ({ page }, info) => {
      await page.goto("/");
      if (!ar) await page.getByTestId("language").click();
      await page.evaluate(() => document.fonts.ready);
      const features = page.locator(".features");
      await features.scrollIntoViewIfNeeded();
      const first = features.locator("a").first();
      await expect(first).toHaveAccessibleName(
        ar ? /عرض المنتج/ : /View product/,
      );
      for (const card of (await features.locator("a").all()).slice(0, 2)) {
        const action = await card.locator("span").boundingBox();
        const image = await card.locator("img").boundingBox();
        expect(
          action &&
            image &&
            (action.y + action.height <= image.y ||
              action.x + action.width <= image.x ||
              action.x >= image.x + image.width),
        ).toBeTruthy();
      }
      await page.screenshot({ path: info.outputPath("promos.png") });
      await first.press("Enter");
      await expect(page).toHaveURL(/product=watch/);
    },
  );
}
