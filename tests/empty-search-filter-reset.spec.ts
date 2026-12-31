import { expect, test } from "@playwright/test";

const cases = [
  {
    lang: "ar",
    query: "جهاز ألعاب منزلي مع وحدة تحكم",
    resetLabel: "إعادة ضبط الفلاتر",
    clearLabel: "مسح البحث وعرض الكل",
  },
  {
    lang: "en",
    query: "Home game console and controller",
    resetLabel: "Reset filters",
    clearLabel: "Clear search and show all",
  },
];

for (const { lang, query, resetLabel, clearLabel } of cases) {
  test(`guest filter reset recalculates an empty search and restores Back focus (${lang})`, async ({ page }) => {
    // The sample console matches this term but is unpublished. Its price is
    // outside the starting range, so it could only appear after reset.
    const sort = "price-asc";
    const filters = { category: "electronics", min: "10", max: "20" };
    const filtered = new URLSearchParams({ q: query, ...filters, sort });
    const matchesReset = (url: URL) => {
      const params = url.searchParams;
      return params.size === 2 && params.get("q") === query && params.get("sort") === sort;
    };

    await page.goto(`/search?${filtered}`);
    if (lang === "en") await page.getByTestId("language").click();
    await expect(page.locator("html")).toHaveAttribute("lang", lang);

    const input = page.getByTestId("search");
    const empty = page.getByTestId("empty");
    const status = empty.getByTestId("result-status");
    const reset = empty.getByTestId("reset");
    await expect(status).toContainText(query);
    await expect(status).toContainText("(0)");
    await expect(reset).toHaveAccessibleName(resetLabel);

    const recalculation = page.waitForResponse((response) => {
      const url = new URL(response.url());
      return url.pathname === "/api/catalog" && matchesReset(url);
    });
    await reset.press("Enter");
    const result = await recalculation;
    expect(result.status()).toBe(200);
    expect(await result.json()).toMatchObject({ count: 0, items: [] });
    await expect(page).toHaveURL((url) => url.pathname === "/search" && matchesReset(url));
    await expect(input).toHaveValue(query);
    await expect(status).toContainText(query);
    await expect(status).toContainText("(0)");
    await expect(reset).toHaveAccessibleName(clearLabel);
    await expect(page.getByTestId("product-link")).toHaveCount(0);

    await page.goBack();
    await expect(page).toHaveURL(`/search?${filtered}`);
    await expect(input).toHaveValue(query);
    await expect(status).toContainText("(0)");
    await expect(reset).toHaveAccessibleName(resetLabel);
    await expect(reset).toBeFocused();
  });
}
