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
    const chart = main.getByTestId("daily-chart");
    const notices = main.getByRole("region", { name: lang === "ar" ? "الإشعارات" : "Notifications", exact: true });
    await expect(chart).toBeVisible();
    await expect(notices.getByTestId(/^row-notice-/)).toHaveCount(4);
    const fourthNotice = notices.getByTestId("row-notice-stamps");
    await expect(fourthNotice.locator("time")).toHaveAttribute("datetime", "2026-11-25");
    const chartBox = (await chart.boundingBox())!;
    const noticesBox = (await notices.boundingBox())!;
    if (page.viewportSize()!.width > 1120) {
      expect(chartBox.y).toBe(noticesBox.y);
      expect(chartBox.width).toBeGreaterThan(noticesBox.width);
      if (lang === "ar") expect(chartBox.x + chartBox.width).toBeLessThan(noticesBox.x);
      else expect(noticesBox.x + noticesBox.width).toBeLessThan(chartBox.x);
    } else {
      expect(noticesBox.y + noticesBox.height).toBeLessThan(chartBox.y);
    }
    await fourthNotice.press("Enter");
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("heading", { level: 1 })).toHaveText(
      lang === "ar" ? "متجر جديد في قائمة المتابعة" : "New store on the watchlist",
    );
    await page.keyboard.press("Escape");
    await expect(fourthNotice).toBeFocused();
    await chart.locator("summary").press("Enter");
    const days = chart.getByTestId("daily-values").locator("tbody tr");
    await expect(days).toHaveCount(30);
    const dayPicker = chart.getByRole("slider");
    await dayPicker.press("Home");
    await expect(dayPicker).toHaveAttribute("aria-valuetext", (await days.first().getByRole("cell").allTextContents()).join(" · "));
    await dayPicker.press("End");
    await expect(dayPicker).toHaveAttribute("aria-valuetext", (await days.last().getByRole("cell").allTextContents()).join(" · "));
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
