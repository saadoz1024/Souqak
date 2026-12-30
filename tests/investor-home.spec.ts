import { expect, test, type Page } from "@playwright/test";

async function open(page: Page, tab: string, lang: "ar" | "en") {
  await page.goto(`/investor/home?tab=${tab}&lang=${lang}`);
  const main = page.locator("main");
  await expect(main.getByTestId("investor-home")).toBeVisible();
  if (await page.locator("html").getAttribute("lang") !== lang) {
    await page.getByTestId("language").click();
  }
  await expect(page.locator("html")).toHaveAttribute("dir", lang === "ar" ? "rtl" : "ltr");
  await expect(main.getByRole("heading", { level: 1 })).toHaveCount(1);
  return main;
}

for (const lang of ["ar", "en"] as const) {
  test(`investor home ${lang} shows scoped metrics, daily points and functional shortcuts`, async ({ page }) => {
    const main = await open(page, "home", lang);
    const kpis = main.locator('button[data-testid^="kpi-"]');
    await expect(kpis.first()).toBeVisible();
    await expect(main.getByTestId("daily-chart")).toBeVisible();
    await main.locator("details summary").first().press("Enter");
    await expect(main.getByTestId("daily-values").locator("tbody tr").first()).toBeVisible();
    await expect(page.locator('a[href="/investor"], a[href^="/investor?"]').first()).toBeVisible();
    const stores = main.getByTestId("investor-overview-stores");
    const store = stores.getByRole("row").filter({ has: page.getByTestId("row-store-paper") });
    const title = lang === "ar" ? "متجر الورق الملوّن" : "Colour Paper Shop";
    await expect(stores.getByRole("columnheader")).toHaveCount(4);
    await expect(store.getByRole("rowheader")).toHaveText(title);
    await expect(store.getByRole("cell").first()).toContainText(lang === "ar" ? "محفوظ" : "Saved");
    await expect(store.locator("time")).toHaveAttribute("datetime", "2026-12-13");
    const details = store.getByTestId("row-store-paper");
    await details.press("Enter");
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("heading", { level: 1 })).toHaveText(title);
    await page.keyboard.press("Escape");
    await expect(details).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await expect(main.getByTestId("quick-stores")).toBeVisible();
    await expect(kpis).toHaveCount(4);
    await expect(main.getByTestId("kpi-stores-saved")).toBeVisible();
    await main.getByTestId("kpi-stores-saved").press("Enter");
    await expect(main.getByTestId("investor-search")).toBeVisible();
    await expect(main.getByTestId("status-saved")).toHaveAttribute("aria-pressed", "true");
    await expect(main.getByTestId("daily-chart")).toHaveCount(0);
  });

  for (const tab of ["stores", "opportunities", "notifications"]) {
    test(`investor ${lang} searches, filters and inspects ${tab}`, async ({ page }) => {
      const main = await open(page, tab, lang);
      const search = main.getByTestId("investor-search");
      const rows = main.locator('button[data-testid^="row-"]');
      await expect(rows.first()).toBeVisible();
      const original = await rows.count();
      await search.fill("x".repeat(36));
      await expect(rows).toHaveCount(0);
      await main.getByTestId("reset-filters").click();
      await expect(rows).toHaveCount(original);
      const status = main.locator('button[data-testid^="status-"]').first();
      await status.click();
      await expect(status).toHaveAttribute("aria-pressed", "true");
      await expect(rows.first()).toBeVisible();
      const first = rows.first();
      const title = await first.locator("strong").innerText();
      await first.press("Enter");
      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();
      await expect(dialog.getByRole("heading", { level: 1 })).toHaveText(title);
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
      await expect(first).toBeFocused();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    });
  }

  test(`investor ${lang} compares only the two selected stores`, async ({ page }) => {
    const main = await open(page, "home", lang);
    await main.getByTestId("quick-compare").click();
    await expect(main.getByTestId("nav-compare")).toHaveAttribute("aria-current","page");
    await expect(main.getByTestId("investor-comparison").getByRole("table")).toBeVisible();
    await main.getByTestId("nav-stores").click();
    const choices = main.locator('button[data-testid^="choose-"]');
    const compare = main.getByTestId("compare-stores");
    await expect(choices.nth(1)).toBeVisible();
    await choices.first().click();
    await expect(compare).toBeDisabled();
    await choices.nth(1).click();
    await expect(compare).toBeEnabled();
    const names = await main.locator('button[data-testid^="row-"] strong').allTextContents();
    await compare.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.locator("thead th")).toHaveCount(3);
    await expect(dialog.locator("thead th").nth(1)).toHaveText(names[0]);
    await expect(dialog.locator("thead th").nth(2)).toHaveText(names[1]);
    await page.keyboard.press("Escape");
    await expect(compare).toBeFocused();
  });
}
