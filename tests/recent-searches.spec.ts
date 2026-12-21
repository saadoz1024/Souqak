import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test.use({ reducedMotion: "reduce" });

for (const lang of ["ar", "en"]) {
  const ar = lang === "ar";
  const label = ar ? "عمليات البحث الأخيرة" : "Recent searches";
  const empty = ar ? "لا توجد عمليات بحث أخيرة." : "No recent searches yet.";
  const clear = ar ? "مسح عمليات البحث الأخيرة" : "Clear recent searches";

  test(
    "recent submissions, draft isolation and scoped reuse " + lang,
    async ({ page }, info) => {
      await page.setViewportSize(
        info.project.name === "phone"
          ? { width: 390, height: 844 }
          : { width: 1366, height: 900 },
      );
      await page.goto("/search?category=electronics&min=99.00&sort=rating");
      if (!ar) await page.getByTestId("language").click();

      const input = page.getByTestId("search");
      const results = page.getByRole("main");
      const trigger = page.getByRole("button", { name: label, exact: true });
      const panel = page.getByRole("region", { name: label });
      const suggestions = page.getByRole("listbox", {
        name: ar ? "اقتراحات البحث" : "Search suggestions",
      });

      await input.fill(ar ? "ساعة" : "Apple");
      await expect(suggestions).toBeVisible();
      await trigger.press("Enter");
      await expect(panel.getByText(empty)).toBeVisible();
      await expect(suggestions).toBeHidden();
      await trigger.press("Escape");
      await expect(trigger).toBeFocused();
      await expect(panel).toBeHidden();
      await expect(input).toHaveValue(ar ? "ساعة" : "Apple");

      await input.fill("Apple Watch");
      await input.press("Enter");
      // The URL and old results can be visible before the search form remounts.
      await expect(results).toBeFocused();
      await expect(page.locator("#item-watch")).toBeVisible();
      const scoped = new URL(page.url());
      expect(Object.fromEntries(scoped.searchParams)).toEqual({
        q: "Apple Watch",
        category: "electronics",
        min: "99.00",
        sort: "rating",
      });
      await input.fill("second synthetic search");
      await input.press("Enter");
      await expect(page).toHaveURL(
        (url) => url.searchParams.get("q") === "second synthetic search",
      );
      await expect(results).toBeFocused();
      const secondSearch = page.url();
      await input.fill("synthetic draft");
      await trigger.press("Enter");
      const previous = panel.getByRole("button", {
        name: "Apple Watch",
        exact: true,
      });
      await expect(previous).toBeVisible();
      await expect(panel.getByText("synthetic draft")).toHaveCount(0);
      await expect(suggestions).toBeHidden();
      expect((await previous.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      expect((await trigger.boundingBox())!.width).toBeGreaterThanOrEqual(44);
      expect(
        (
          await new AxeBuilder({ page })
            .include("#catalog-recent-searches")
            .analyze()
        ).violations,
      ).toEqual([]);
      await page.screenshot({
        path: info.outputPath("recent-" + lang + ".png"),
      });

      const beforeReuse = await page.evaluate(() => history.length);
      await trigger.press("Tab");
      await expect(
        panel.getByRole("button", {
          name: "second synthetic search",
          exact: true,
        }),
      ).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(previous).toBeFocused();
      await previous.press("Enter");
      await expect(page).toHaveURL(scoped.href);
      await expect(results).toBeFocused();
      await expect(input).toHaveValue("Apple Watch");
      await expect(panel).toBeHidden();

      expect(await page.evaluate(() => history.length)).toBe(beforeReuse + 1);
      expect(await page.goBack()).toBeNull();
      await expect(page).toHaveURL(secondSearch);
      await expect(input).toHaveValue("second synthetic search");
      await expect(input).toBeFocused();
      expect(await page.goForward()).toBeNull();
      await expect(page).toHaveURL(scoped.href);
      await expect(input).toHaveValue("Apple Watch");
      expect(await page.goBack()).toBeNull();
      await expect(page).toHaveURL(secondSearch);
      await expect(input).toHaveValue("second synthetic search");
      await expect(input).toBeFocused();
      await trigger.click();

      const capture = () =>
        page.evaluate(() => ({
          local: { ...localStorage },
          session: { ...sessionStorage },
          length: history.length,
          state: history.state,
          url: location.href,
        }));
      const beforeClear = await capture();
      await panel
        .getByRole("button", { name: clear, exact: true })
        .press("Enter");
      await expect(panel.getByText(empty)).toBeVisible();
      await expect(trigger).toBeFocused();
      await expect(input).toHaveValue("second synthetic search");
      expect(await capture()).toEqual(beforeClear);

      // A URL or a reload does not populate recent submissions.
      await input.fill("another synthetic search");
      await input.press("Enter");
      await expect(page).toHaveURL(
        (url) => url.searchParams.get("q") === "another synthetic search",
      );
      await expect(results).toBeFocused();
      await page.reload();
      await trigger.click();
      await expect(panel.getByText(empty)).toBeVisible();
    },
  );
}
