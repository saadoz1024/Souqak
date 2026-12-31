import { expect, test } from "@playwright/test";

for (const lang of ["ar", "en"]) {
  test(`clearing provisional price bounds restores the preview · ${lang}`, async ({ page }) => {
    const ar = lang === "ar";
    await page.goto("/?category=electronics");
    const html = page.locator("html");
    if ((await html.getAttribute("lang")) !== lang)
      await page.getByTestId("language").click();
    await expect(html).toHaveAttribute("lang", lang);

    const toggle = page.getByTestId("filter-switch");
    if (await toggle.isVisible()) await toggle.click();

    const min = page.locator("#price-min");
    const max = page.locator("#price-max");
    const price = page.locator(".priceFacet");
    const chart = price.getByRole("img");
    const status = price.getByRole("status");
    const products = page.getByTestId("product-link");
    const productLinks = () => products.evaluateAll(links => links.map(link => link.getAttribute("href")));
    await expect(products).toHaveCount(6);
    await expect(chart).toHaveAccessibleName(/99\.00.*3,899\.00/);
    const initialProducts = await productLinks();
    const initialUrl = page.url();

    const bound = ar ? "٧٢٩" : "729";
    await max.fill(bound);
    await expect(status).toHaveText(
      ar ? /^المنتجات ضمن النطاق \(3\)\./ : /^3 products in this range\./,
    );
    await expect(page).toHaveURL(initialUrl);
    expect(await productLinks()).toEqual(initialProducts);

    await min.fill(bound);
    await expect(status).toContainText(ar ? "المنتجات ضمن النطاق (1)" : "1 product in this range");
    await expect(chart).toHaveAccessibleName(/729\.00/);
    await expect(chart).not.toHaveAccessibleName(/3,899\.00/);
    await expect(page).toHaveURL(initialUrl);
    expect(await productLinks()).toEqual(initialProducts);

    const clear = price.getByRole("link", { name: ar ? "مسح السعر" : "Clear price" });
    await clear.click();
    await expect(min).toHaveValue("");
    await expect(max).toHaveValue("");
    await expect(min).toBeFocused();
    await expect(status).toBeEmpty();
    await expect(chart).toHaveAccessibleName(/99\.00.*3,899\.00/);
    await expect(clear).toHaveCount(0);
    await expect(page).toHaveURL(initialUrl);
    expect(await productLinks()).toEqual(initialProducts);
  });
}
