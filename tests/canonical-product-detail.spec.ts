import { expect, test } from "@playwright/test";

const claims = {
  ar: [
    /الأكثر\s+مبيع(?:ً?ا)?|(?:تم\s+بيع|بيع)\s+[0-9٠-٩۰-۹]+|[0-9٠-٩۰-۹]+\s+(?:مبيعات|عملية\s+بيع)/u,
    /متوفر\s+في\s+المخزون|نفد\s+(?:المخزون|من\s+المخزون)|(?:بقي|تبق[ىي]|متبقي)\s+[0-9٠-٩۰-۹]+/u,
    /(?:شحن|توصيل)\s+مجاني|(?:الشحن|التوصيل|يصل)\s+(?:خلال|اليوم|غد(?:ً?ا)?|في\s+نفس\s+اليوم)/u,
  ],
  en: [
    // Ratings in related cards can precede a separate seller attribution.
    /\b(?:best[ -]?sell(?:er|ing)|\d[\d,.]*\+?\s+(?:sold(?!\s+by\b)|sales|(?:units|items)\s+(?:sold|sales))|sold\s+\d[\d,.]*)\b/i,
    /\b(?:in stock|out of stock|low stock|sold out|\d+\s+(?:(?:units|items)\s+)?(?:left|remaining))\b/i,
    /\b(?:free (?:shipping|delivery)|(?:ships?|shipping|delivers?|delivery|arrives?)\s+(?:in\s+\d|within|by|today|tomorrow)|(?:same[ -]day|next[ -]day|\d+[ -]day) (?:shipping|delivery))\b/i,
  ],
};

for (const lang of ["ar", "en"] as const) {
  test(`WEB-035 canonical unavailable products have the same guest result · ${lang}`, async ({
    page,
  }) => {
    const missingPath = `/product/web-035-missing?lang=${lang}`;
    const missing = await page.goto(missingPath);
    expect(missing?.status()).toBe(404);
    await expect(page).toHaveURL(missingPath);

    const body = page.locator("body");
    const heading = page.getByRole("heading", { level: 1 });
    await expect(heading).toBeVisible();
    const missingHeading = await heading.innerText();
    const missingText = await body.innerText();
    expect(missingText.trim()).not.toBe("");
    await expect(page.getByTestId("product-title")).toHaveCount(0);
    await expect(page.getByTestId("add-cart")).toHaveCount(0);
    for (const claim of claims[lang]) {
      await expect(body).not.toContainText(claim, { useInnerText: true });
    }

    // Sample catalog fixtures cover an unpublished listing and an inactive store.
    for (const slug of ["draft-demo", "inactive-demo"]) {
      const path = `/product/${slug}?lang=${lang}`;
      const hidden = await page.goto(path);
      expect(hidden?.status(), slug).toBe(404);
      await expect(page).toHaveURL(path);
      await expect(heading).toHaveText(missingHeading, { useInnerText: true });
      await expect(body).toHaveText(missingText, { useInnerText: true });
      await expect(page.getByTestId("product-title")).toHaveCount(0);
      await expect(page.getByTestId("add-cart")).toHaveCount(0);
      expect(await hidden?.text()).not.toMatch(
        /restricted-fixture-marker|data-testid="(?:product-title|add-cart)"/,
      );
    }
  });

  test(`WEB-035 eligible canonical detail has no unsupported claims · ${lang}`, async ({
    page,
  }) => {
    const path = `/product/iphone?lang=${lang}`;
    const response = await page.goto(path);
    expect(response?.status()).toBe(200);
    await expect(page).toHaveURL(path);

    const main = page.getByRole("main");
    const title = main.getByTestId("product-title");
    await expect(title).toHaveText(
      lang === "ar" ? "آيفون 17 مع معالج A19، سعة 256 جيجابايت" : "Apple iPhone 17, 256 GB",
    );
    await expect(title).toBeVisible();
    for (const claim of claims[lang]) {
      await expect(main).not.toContainText(claim, { useInnerText: true });
    }
  });
}
