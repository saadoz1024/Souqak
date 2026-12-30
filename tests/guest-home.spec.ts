import { expect, test } from "@playwright/test";

for (const initial of ["ar", "en"] as const) {
  const arabic = initial === "ar";
  const next = arabic ? "en" : "ar";
  const direction = arabic ? "ltr" : "rtl";
  const categories = arabic ? "Browse categories" : "تصفّح الأقسام";
  const categoryUrl = "/?category=electronics";

  test(`WEB-006/007 guest switches from ${initial} and browses a home category`, async ({
    page,
    context,
    request,
    baseURL,
  }) => {
    // A fresh guest context starts in Arabic. Seed only the English starting case.
    if (!arabic) {
      await context.addCookies([
        { name: "souqak-lang", value: initial, url: baseURL! },
      ]);
    }

    expect((await page.goto("/"))?.status()).toBe(200);
    const html = page.locator("html");
    await expect(html).toHaveAttribute("lang", initial);
    await expect(html).toHaveAttribute("dir", arabic ? "rtl" : "ltr");
    const title = arabic ? "اختر اللغة" : "Choose language";
    await page.getByRole("button", { name: title, exact: true }).click();
    const picker = page.getByRole("region", { name: title });
    await picker
      .getByRole("button", { name: arabic ? "الإنجليزية (EN)" : "Arabic (AR)" })
      .click();
    await expect(picker).toBeHidden();
    await expect(page).toHaveURL("/");
    await expect(html).toHaveAttribute("lang", next);
    await expect(html).toHaveAttribute("dir", direction);
    await expect(page.getByRole("heading", { name: categories })).toBeVisible();

    const catalog = await request.get("/api/catalog?category=electronics");
    expect(catalog.ok()).toBe(true);
    const { items } = (await catalog.json()) as {
      items: { slug: string; category: string }[];
    };
    expect(items.length).toBeGreaterThan(0);
    expect([...new Set(items.map(({ category }) => category))]).toEqual([
      "electronics",
    ]);
    const expectedLinks = items.map(({ slug }) => `?product=${slug}`).sort();

    const tile = page.getByTestId("category-electronics");
    await tile.click();
    await expect(page).toHaveURL(categoryUrl);
    await expect(html).toHaveAttribute("lang", next);
    await expect(html).toHaveAttribute("dir", direction);
    await expect(page.getByTestId("result-status")).toContainText(
      arabic ? "Results" : "نتائج البحث",
    );
    const cards = page.getByTestId("product-link");
    await expect(cards).toHaveCount(expectedLinks.length);
    expect(
      await cards.evaluateAll((links) =>
        links.map((link) => link.getAttribute("href")).sort(),
      ),
    ).toEqual(expectedLinks);

    await page.goBack();
    await expect(page).toHaveURL("/");
    await expect(page.getByRole("heading", { name: categories })).toBeVisible();
    await expect(page.getByTestId("category-electronics")).toBeVisible();
    await page.reload();
    await expect(html).toHaveAttribute("lang", next);
    await expect(html).toHaveAttribute("dir", direction);
    await expect(page.getByRole("heading", { name: categories })).toBeVisible();
  });
}
