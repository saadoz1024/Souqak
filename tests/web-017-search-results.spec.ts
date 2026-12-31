import { expect, test } from "@playwright/test";

// The guest catalogue has a rating value but supplies no rating or sales counts.
const volumeLabel =
  /(?:\b(?:reviews?|ratings?|sales volume|units sold)\b|\b\d[\d,.]*\+?\s+sold\b|\bsold\s*:?\s*\d|عدد التقييمات|مراجعات|عدد المبيعات|تم بيع|قطعة مباعة)/i;

// The built-in guest products all have ratings and sale prices. Supply one
// unrated product at full price through the guest search response.
const unrated = {
  slug: "airpods",
  name: { ar: "منتج اختبار البحث", en: "Search fixture product" },
  description: { ar: "منتج تجريبي", en: "Synthetic search fixture" },
  category: "electronics",
  brand: "Sample",
  store: "apple",
  image: "/design/airpods.webp",
  priceHalalas: 12345,
  originalHalalas: 12345,
  rating: 0,
};

for (const lang of ["ar", "en"] as const) {
  const ar = lang === "ar";
  const currency = ar ? "ر.س" : "SAR";

  test(`WEB-017 shows the eligible search total and card values in ${lang}`, async ({
    page,
    context,
    baseURL,
  }) => {
    await context.addCookies([{ name: "souqak-lang", value: lang, url: baseURL! }]);
    // This query matches all 19 public demo products and the unpublished console.
    await page.goto("/search?q=a");
    const count = page.getByTestId("result-status");
    const cards = page.locator("main .results article").filter({
      has: page.getByTestId("product-link"),
    });
    const airpods = cards.filter({ has: page.locator("#item-airpods") });
    const price = airpods.getByTestId("product-price");
    const rating = airpods.getByRole("img", {
      name: ar ? "التقييم 4.8 من 5" : "Rating 4.8 out of 5",
      exact: true,
    });

    await expect(count).toHaveText(ar ? "نتائج البحث (19)" : "Results (19)");
    await expect(cards).toHaveCount(18);
    await expect(price).toBeVisible();
    await expect(price).toHaveText(`729.00 ${currency}`);
    await expect(airpods.locator("del")).toBeVisible();
    await expect(airpods.locator("del")).toHaveText(`899.00 ${currency}`);
    await expect(airpods.locator(".badge")).toBeVisible();
    await expect(airpods.locator(".badge")).toContainText("−19%");
    await expect(rating).toBeVisible();
    await expect(rating).toHaveText("4.8");
    await expect(cards.getByText(volumeLabel)).toHaveCount(0);

    await page
      .getByRole("navigation", { name: ar ? "صفحات النتائج" : "Result pages" })
      .getByRole("link", { name: ar ? "التالي" : "Next", exact: true })
      .click();
    await expect(page.locator("#item-home")).toBeVisible();
    await expect(cards).toHaveCount(1);
    await expect(count).toHaveText(ar ? "نتائج البحث (19)" : "Results (19)");
    await expect(cards.getByText(volumeLabel)).toHaveCount(0);
  });

  test(`WEB-017 omits absent sale, rating and volume values in ${lang}`, async ({
    page,
    context,
    baseURL,
  }) => {
    await context.addCookies([{ name: "souqak-lang", value: lang, url: baseURL! }]);
    const query = "web-017-unrated";
    await page.route(
      (url) => url.pathname === "/api/catalog" && url.searchParams.get("q") === query,
      (route) => route.fulfill({ json: { items: [unrated], count: 1 } }),
    );
    await page.goto("/");
    const search = page.getByTestId("search");
    await search.fill(query);
    await page.getByTestId("search-submit").click();

    const card = page.locator("main .results article").filter({
      has: page.locator("#item-airpods"),
    });
    await expect(card.getByRole("heading", { name: unrated.name[lang] })).toBeVisible();
    const price = card.getByTestId("product-price");
    await expect(price).toBeVisible();
    await expect(price).toHaveText(`123.45 ${currency}`);
    await expect(card.locator("del, .badge, .rating")).toHaveCount(0);
    await expect(card.getByText(volumeLabel)).toHaveCount(0);
  });
}
