import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

for (const lang of ["ar", "en"]) {
  const ar = lang === "ar";
  test(
    "failed guest search retries to a valid zero result " + lang,
    async ({ page }) => {
      const q = ar ? "منتج تجريبي غير متاح" : "synthetic unmatched product";
      const matchesSearch = (url: URL) =>
        url.searchParams.get("q") === q &&
        url.searchParams.get("sort") === "rating";
      await page.goto("/search?sort=rating");
      if (!ar) await page.getByTestId("language").click();

      await page.route(
        // A suggestion request can run before the query is applied.
        (url) =>
          url.pathname === "/api/catalog" &&
          matchesSearch(url) &&
          matchesSearch(new URL(page.url())),
        (route) => route.fulfill({ status: 503, json: {} }),
        { times: 1 },
      );
      const input = page.getByTestId("search");
      await input.fill(q);
      await input.press("Enter");
      const main = page.getByRole("main");
      const failure = main.getByRole("alert");
      const empty = main.getByTestId("empty");
      await expect(failure).toBeVisible();
      await expect(empty).toHaveCount(0);

      const response = page.waitForResponse((res) => {
        const url = new URL(res.url());
        return url.pathname === "/api/catalog" && matchesSearch(url);
      });
      await failure.getByRole("button").press("Enter");
      const result = await response;
      expect(result.status()).toBe(200);
      expect(await result.json()).toMatchObject({ count: 0, items: [] });
      await expect(failure).toHaveCount(0);
      await expect(empty).toBeVisible();
      await expect(main.getByTestId("result-status")).toContainText(q);
      await expect(main.getByTestId("result-status")).toContainText("(0)");
      await expect(input).toHaveValue(q);
      await expect(page).toHaveURL(
        (url) => url.pathname === "/search" && matchesSearch(url),
      );
    },
  );

  test(
    "Escape restores the applied empty search and allows resubmit " + lang,
    async ({ page }) => {
      const q = ar ? "unmatched" : "منتج تجريبي غير متاح";
      const path = "/search?" + new URLSearchParams({ q, category: "electronics" });
      await page.goto(path);
      if (!ar) await page.getByTestId("language").click();
      await page.getByTestId("edit-search").press("Enter");
      const input = page.getByTestId("search");
      await expect
        .soft(input)
        .toHaveCSS("direction", ar ? "ltr" : "rtl", { timeout: 1000 });
      await input.fill("draft");
      await input.press("Escape");
      await expect.soft(input).toHaveValue(q, { timeout: 1000 });
      await expect(page.locator("#results-title")).toBeFocused({
        timeout: 1000,
      });
      await expect(page).toHaveURL(path);
      await page.getByTestId("edit-search").press("Enter");
      await expect(input).toBeFocused();
      await input.fill("Apple Watch");
      await input.press("Enter");
      await expect(page.locator("#item-watch")).toBeVisible();
      await expect(page).toHaveURL(
        (url) =>
          url.pathname === "/search" &&
          url.searchParams.get("q") === "Apple Watch" &&
          url.searchParams.get("category") === "electronics",
      );
    },
  );
  test(
    "empty search keeps the applied query through reset, edit and Back " + lang,
    async ({ page }, info) => {
      const q = ar ? "ساعة آبل" : "Apple Watch";
      await page.goto(
        "/search?" +
          new URLSearchParams({
            q,
            category: "fashion",
            min: "10",
            max: "20",
            sort: "price-asc",
          }),
      );
      if (!ar) await page.getByTestId("language").click();
      const empty = page.getByTestId("empty");
      const input = page.getByTestId("search");
      const reset = page.getByTestId("reset");
      await expect(empty).toBeVisible();
      await expect(empty.getByRole("heading", { level: 1 })).toContainText(q);
      await expect(page.getByTestId("result-status")).toContainText("0");
      await expect(reset).toHaveAccessibleName(
        ar ? "إعادة ضبط الفلاتر" : "Reset filters",
      );
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({
        path: info.outputPath("empty-search.png"),
        fullPage: true,
      });
      expect(
        (await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id),
      ).toEqual([]);
      await page.getByTestId("edit-search").press("Enter");
      await expect(input).toBeFocused();
      expect(
        await input.evaluate((el: HTMLInputElement) =>
          el.value.slice(el.selectionStart!, el.selectionEnd!),
        ),
      ).toBe(q);
      await input.fill(q + " " + q);
      await reset.press("Enter");
      await expect(page.locator("#item-watch")).toBeVisible();
      await expect(input).toHaveValue(q);
      const after = new URL(page.url());
      expect(after.pathname).toBe("/search");
      expect(after.searchParams.get("q")).toBe(q);
      expect(after.searchParams.get("sort")).toBe("price-asc");
      expect(after.searchParams.has("category")).toBe(false);
      expect(after.searchParams.has("min")).toBe(false);
      expect(after.searchParams.has("max")).toBe(false);
      await page.goBack();
      await expect(empty).toBeVisible();
      await expect(reset).toBeFocused();
      await expect(input).toHaveValue(q);
      const restored = new URL(page.url()).searchParams;
      expect(restored.get("category")).toBe("fashion");
      expect(restored.get("min")).toBe("10");
      expect(restored.get("max")).toBe("20");
    },
  );
  test(
    "unfiltered empty query has an explicit way back to browsing " + lang,
    async ({ page }) => {
      const q = (ar ? "ساعة" : "Watch").repeat(36) + " & < >";
      await page.goto("/?" + new URLSearchParams({ q }));
      if (!ar) await page.getByTestId("language").click();
      const empty = page.getByTestId("empty");
      await expect(empty.getByRole("heading")).toContainText(q);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth - innerWidth,
        ),
      ).toBeLessThanOrEqual(0);
      const clear = page.getByTestId("reset");
      await expect(clear).toHaveAccessibleName(
        ar ? "مسح البحث وعرض الكل" : "Clear search and show all",
      );
      await clear.press("Enter");
      await expect(page.getByTestId("product-link").first()).toBeVisible();
      await expect(page.getByTestId("search")).toHaveValue("");
      await page.goBack();
      await expect(clear).toBeFocused();
      await page.getByTestId("edit-search").press("Enter");
      await page.keyboard.insertText("Apple Watch");
      await page.keyboard.press("Enter");
      await expect(page.locator("#item-watch")).toBeVisible();
    },
  );
}
