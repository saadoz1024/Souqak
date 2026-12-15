import { choose } from "./choose";
import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test.use({ reducedMotion: "reduce" });

for (const lang of ["ar", "en"]) {
  const ar = lang === "ar";
  test(
    "readable mobile search prompt and mixed short query " + lang,
    async ({ page }, info) => {
      await page.goto("/");
      if (!ar) await page.getByTestId("language").click();
      const form = page.getByRole("search");
      const input = page.getByTestId("search");
      const clear = page.getByTestId("search-clear");
      await expect(input).toHaveAccessibleName(
        ar ? "البحث" : "Search products",
      );
      await page.evaluate(() => document.fonts.ready);
      for (const width of [320, 390]) {
        await page.setViewportSize({ width, height: 844 });
        await choose(page,"catalog-category",ar ? "pets" : "beauty");
        const fits = () =>
          input.evaluate((el: HTMLInputElement) => {
            const s = getComputedStyle(el);
            const ctx = document.createElement("canvas").getContext("2d")!;
            ctx.font = s.fontWeight + " " + s.fontSize + " " + s.fontFamily;
            const space =
              el.clientWidth -
              parseFloat(s.paddingLeft) -
              parseFloat(s.paddingRight);
            return ctx.measureText(el.value || el.placeholder).width <= space;
          });
        expect(await fits()).toBe(true);
        await form.screenshot({
          path: info.outputPath("prompt-" + width + ".png"),
        });
        await input.fill(ar ? "Apple Watch" : "ساعة آبل");
        expect(await fits()).toBe(true);
        await form.screenshot({
          path: info.outputPath("short-query-" + width + ".png"),
        });
        await clear.press("Enter");
        await expect(input).toBeFocused();
        await expect(input).toHaveValue("");
      }
    },
  );
  test(
    "clear edits the draft and Escape recovers the submitted search " + lang,
    async ({ page }) => {
      const q = ar ? "unmatched watch" : "ساعة غير متاحة";
      const url =
        "/search?" +
        new URLSearchParams({
          q,
          category: "electronics",
          min: "99.00",
          sort: "rating",
        });
      await page.goto(url);
      if (!ar) await page.getByTestId("language").click();
      const input = page.getByTestId("search");
      const clear = page.getByTestId("search-clear");
      await expect(page.getByTestId("empty")).toBeVisible();
      await expect(clear).toHaveAccessibleName(
        ar ? "مسح البحث" : "Clear search",
      );
      const length = await page.evaluate(() => history.length);
      await clear.press("Enter");
      await expect(input).toBeFocused();
      await expect(input).toHaveValue("");
      await expect(clear).toHaveCount(0);
      await expect(page).toHaveURL(url);
      await expect(page.getByTestId("result-status")).toContainText(q);
      await input.press("Escape");
      await expect(input).toHaveValue(q);
      await expect(page.locator("#results-title")).toBeFocused();
      await expect(page).toHaveURL(url);
      expect(await page.evaluate(() => history.length)).toBe(length);
      await input.fill("Apple Watch");
      await page.getByTestId("search-submit").press("Enter");
      await expect(page.locator("#item-watch")).toBeVisible();
      const applied = new URL(page.url()).searchParams;
      expect(Object.fromEntries(applied)).toEqual({
        q: "Apple Watch",
        category: "electronics",
        min: "99.00",
        sort: "rating",
      });
      await page.goBack();
      await expect(page.getByTestId("empty")).toBeVisible();
      await expect(input).toHaveValue(q);
      await expect(page.getByTestId("search-submit")).toBeFocused();
    },
  );

  test(
    "search and category fit long bilingual input and retain the chosen scope " +
      lang,
    async ({ page }, info) => {
      await page.goto("/");
      if (!ar) await page.getByTestId("language").click();
      const form = page.getByRole("search");
      const select = form.locator("select[name=category]");
      const input = page.getByTestId("search");
      const clear = page.getByTestId("search-clear");
      await expect(clear).toHaveCount(0);
      await expect(page.getByTestId("search-submit")).toHaveAccessibleName(
        ar ? "ابحث" : "Search",
      );
      await choose(page,"catalog-category",ar ? "pets" : "beauty");
      const draft = (ar ? "Apple Watch" : "ساعة آبل").repeat(36);
      await input.fill(draft);
      await expect(input).toHaveValue(draft);
      await expect(input).toHaveCSS("direction", ar ? "ltr" : "rtl");
      await page.evaluate(() => document.fonts.ready);
      for (const width of info.project.name === "phone"
        ? [320, 390]
        : [768, 1366]) {
        await page.setViewportSize({ width, height: 900 });
        const problems = await form.evaluate((el) => {
          const box = el.getBoundingClientRect();
          const controls = Array.from(
            el.querySelectorAll("button, select:not([hidden]), input[type=search]"),
          );
          return controls
            .filter((control) => {
              const r = control.getBoundingClientRect();
              return (
                r.width < 44 ||
                r.height < 44 ||
                r.left < box.left - 1 ||
                r.right > box.right + 1 ||
                r.top < box.top - 1 ||
                r.bottom > box.bottom + 1 ||
                getComputedStyle(control).transitionDuration !== "0s"
              );
            })
            .map((c) => c.tagName);
        });
        expect(problems).toEqual([]);
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth - innerWidth,
          ),
        ).toBeLessThanOrEqual(0);
        await form.screenshot({
          path: info.outputPath("search-" + width + ".png"),
        });
      }
      expect(
        (
          await new AxeBuilder({ page }).include("header .search").analyze()
        ).violations.map((v) => v.id),
      ).toEqual([]);
      if (info.project.name === "phone") await clear.tap();
      else await clear.click();
      await expect(input).toBeFocused();
      await expect(input).toHaveValue("");
      await expect(select).toHaveValue(ar ? "pets" : "beauty");
      await choose(page,"catalog-category","electronics");
      await input.fill("Apple Watch");
      await input.press("Enter");
      await expect(page.locator("#item-watch")).toBeVisible();
      await expect(page.locator("select[name=category]")).toHaveCount(1);
      await expect(page.locator("aside select[name=category]")).toHaveValue(
        "electronics",
      );
      await input.fill(draft);
      await choose(page,"sort-products","rating");
      await expect(page).toHaveURL(/sort=rating/);
      await expect(input).toHaveValue(draft);
      await clear.click();
      await input.press("Enter");
      await expect(page).toHaveURL(
        (url) =>
          !url.searchParams.has("q") &&
          url.searchParams.get("category") === "electronics" &&
          url.searchParams.get("sort") === "rating",
      );
    },
  );
}
