import { expect, test } from "@playwright/test";
import { entries } from "../lib/data.ts";

for (const lang of ["ar", "en"] as const) {
  test(`WEB-043 shows missing detailed specifications only in Specifications · ${lang}`, async ({ page }) => {
    const product = entries.find((entry) => entry.slug === "dove")!;
    const notice = lang === "ar"
      ? "لا تتوفر مواصفات تفصيلية لهذا المنتج."
      : "No detailed specifications are available for this product.";

    await page.goto("/?product=dove");
    const html = page.locator("html");
    if (await html.getAttribute("lang") !== lang) {
      await page.getByTestId("language").click();
    }
    await expect(html).toHaveAttribute("lang", lang);

    const info = page.locator(".information");
    const about = info.getByRole("button", {
      name: lang === "ar" ? "حول المنتج" : "About this product",
    });
    const specs = info.getByTestId("specs");
    const missing = info.getByText(notice, { exact: true });

    await expect(info.getByText(product.description[lang], { exact: true })).toBeVisible();
    await expect(missing).toHaveCount(0);
    await about.focus();
    await page.keyboard.press("Tab");
    await expect(specs).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(specs).toBeFocused();
    await expect(specs).toHaveAttribute("aria-pressed", "true");
    await expect(info.locator("dd").first()).toHaveText(product.brand);
    await expect(info.locator("dd")).toHaveCount(3);
    await expect(missing).toBeVisible();

    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Space");
    await expect(about).toBeFocused();
    await expect(info.getByText(product.description[lang], { exact: true })).toBeVisible();
    await expect(missing).toHaveCount(0);
  });
}
