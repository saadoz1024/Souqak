import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

for (const lang of ["ar", "en"]) {
  test(`compare two current results without leaving the list (${lang})`, async ({ page }) => {
    await page.goto("/?category=electronics&sort=price-asc");
    if (lang === "en") await page.getByTestId("language").click();
    const first = page.getByTestId("compare-cases");
    const second = page.getByTestId("compare-charger");
    const dialog = page.getByRole("dialog");
    await expect(page.getByTestId("product-link")).toHaveCount(6);
    await expect(page.locator("#item-cases")).toHaveAttribute("href", "?product=cases");
    const before = await page.evaluate(() => [location.href, history.length, JSON.stringify(localStorage)]);
    const requests: string[] = [];
    page.on("request", (request) => {
      if (["fetch", "xhr"].includes(request.resourceType())) requests.push(request.url());
    });

    await first.press("Enter");
    await expect(first).toHaveAttribute("aria-pressed", "true");
    await first.press("Space");
    await expect(first).toHaveAttribute("aria-pressed", "false");
    await first.press("Space");
    await second.press("Enter");
    await expect(dialog).toHaveAccessibleName(lang === "ar" ? "مقارنة المنتجين" : "Compare products");
    const close = dialog.getByRole("button");
    await expect(close).toBeFocused();
    const table = dialog.getByRole("table");
    for (const slug of ["cases", "charger"]) {
      const title = await page.locator(`#item-${slug} h2`).textContent();
      await expect(table).toContainText(title!);
    }
    await expect(table).toContainText("99.00");
    await expect(table).toContainText("145.00");
    await expect(table).toContainText("4.4");
    await expect(table).toContainText("4.7");
    await expect(table).not.toContainText("3,899.00");
    await expect(dialog.getByRole("link")).toHaveCount(0);
    expect(await dialog.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
    expect(await table.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
    await page.keyboard.press("Tab");
    await expect(dialog.getByRole("region")).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(close).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(dialog.getByRole("region")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(second).toBeFocused();
    await expect(first).toHaveAttribute("aria-pressed", "false");
    await first.click();
    await second.click();
    await close.click();
    await expect(second).toBeFocused();
    expect(await page.evaluate(() => [location.href, history.length, JSON.stringify(localStorage)])).toEqual(before);
    expect(requests).toEqual([]);
    await first.press("Enter");
    await page.getByTestId("search").fill("AirPods");
    await page.getByTestId("search").press("Enter");
    await expect(page.getByTestId("product-link")).toHaveCount(1);
    await expect(page.locator('[data-testid^="compare-"]')).toHaveCount(0);
    await page.goBack();
    await expect(first).toHaveAttribute("aria-pressed", "false");
    await first.press("Enter");
    await second.press("Enter");
    await expect(close).toBeFocused();
    const audit = await new AxeBuilder({ page }).include("dialog[open]").analyze();
    expect(audit.violations.map((violation) => violation.id)).toEqual([]);
  });
}
