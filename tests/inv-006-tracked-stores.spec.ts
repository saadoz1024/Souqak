import { expect, test } from "@playwright/test";
import type { DemoHome } from "../lib/demo-contract";

for (const lang of ["ar", "en"] as const) {
  test(`INV-006 searches and resets tracked stores within the returned period (${lang})`, async ({ page }) => {
    await page.goto(`/investor/home?tab=stores&lang=${lang}`);
    const home = page.getByTestId("investor-home");
    const search = home.getByTestId("investor-search");
    await expect(search).toBeVisible();
    if (await page.locator("html").getAttribute("lang") !== lang) await page.getByTestId("language").click();
    await expect(page.locator("html")).toHaveAttribute("lang", lang);

    const periodRead = page.waitForResponse(response => {
      const request = response.request();
      return new URL(request.url()).pathname === "/api/dashboard" && request.method() === "POST" &&
        request.postDataJSON()?.action === "investor.home.read" && request.postDataJSON()?.period === "7d";
    });
    await page.getByTestId("period-7d").click();
    const response = await periodRead;
    expect(response.ok()).toBe(true);
    const data: DemoHome = await response.json();
    expect(data.period).toBe("7d");
    const stores = data.tabs.find(tab => tab.id === "stores")?.items ?? [];
    expect(stores.map(store => store.id)).toEqual(["store-paper", "store-planters", "store-linen"]);

    const rows = home.locator('button[data-testid^="row-"] strong');
    await expect(rows).toHaveText(stores.map(store => store.title[lang]));
    for (const status of ["saved", "watching"] as const) {
      const filter = home.getByTestId(`status-${status}`);
      const match = stores.find(store => store.status === status)!;
      await filter.click();
      await expect(filter).toHaveAttribute("aria-pressed", "true");
      await search.fill(match.title[lang]);
      await expect(rows).toHaveText([match.title[lang]]);

      await search.fill("Reading Lamps");
      await expect(rows).toHaveCount(0);
      await expect(home.getByText(lang === "ar" ? /لا توجد نتائج مطابقة/ : /No matches/)).toBeVisible();
      await home.getByTestId("reset-filters").click();
      await expect(search).toHaveValue("");
      await expect(filter).toHaveAttribute("aria-pressed", "false");
      await expect(rows).toHaveText(stores.map(store => store.title[lang]));
      await expect(page.getByTestId("period-7d")).toHaveAttribute("aria-pressed", "true");
    }
  });
}
