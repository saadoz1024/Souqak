import { expect, test, type Page } from "@playwright/test";

const home = "/supplier/home?tab=home";
const tabs = ["quotes", "orders", "products", "notifications"];

async function visit(page: Page, lang: "ar" | "en") {
  await page.goto(home);
  const content = page.getByTestId("supplier-home");
  await expect(content).toBeVisible();
  if (lang === "en") await page.getByTestId("language").click();
  await expect(content).toHaveAttribute("lang", lang);
  await expect(content.locator("h1")).toHaveCount(1);
  return content;
}

async function layout(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const small = await page.getByTestId("supplier-home").locator("button,input,a[href]").evaluateAll(nodes =>
    nodes.filter(node => {
      const rect = node.getBoundingClientRect();
      return rect.height > 0 && (rect.width < 44 || rect.height < 44);
    }).map(node => node.getAttribute("data-testid") ?? node.tagName)
  );
  expect(small).toEqual([]);
}

for (const viewport of [{ width: 390, height: 844 }, { width: 1366, height: 900 }]) {
  for (const lang of ["ar", "en"] as const) {
    test.describe(`supplier home ${lang} ${viewport.width}`, () => {
      test.use({ viewport });

      test("KPI opens its period-scoped list and home activity opens a read-only detail", async ({ page }) => {
        const errors: string[] = [];
        page.on("pageerror", error => errors.push(error.message));
        const content = await visit(page, lang);
        await expect(content.getByTestId("supplier-chart")).toBeVisible();
        await expect(content.locator("select")).toHaveCount(0);
        await layout(page);
        const activity = content.locator('[data-testid^="row-"]').first();
        await activity.press("Enter");
        const dialog = page.getByRole("dialog");
        await expect(dialog).toBeVisible();
        await expect(dialog.locator("form, input, a[download]")).toHaveCount(0);
        await page.keyboard.press("Escape");
        await expect(activity).toBeFocused();

        const kpi = content.locator('[data-testid^="kpi-"]').first();
        const target = await kpi.getAttribute("data-tab");
        const status = await kpi.getAttribute("data-status");
        expect(tabs).toContain(target);
        await kpi.click();
        await expect.poll(() => new URL(page.url()).searchParams.get("tab")).toBe(target);
        if (status) await expect.poll(() => new URL(page.url()).searchParams.get("status")).toBe(status);
        await expect(content.getByRole("searchbox")).toBeVisible();
        await layout(page);
        expect(errors).toEqual([]);
      });

      test("each shortcut opens a searchable, filterable list with keyboard drill-down", async ({ page }) => {
        const content = await visit(page, lang);
        for (const tab of tabs) {
          await content.getByTestId("quick-" + tab).click();
          await expect.poll(() => new URL(page.url()).searchParams.get("tab")).toBe(tab);
          const search = content.getByRole("searchbox");
          const records = content.locator('[data-testid^="row-"]');
          await expect(records.first()).toBeVisible();
          await search.fill("not-a-match-".repeat(4));
          await expect(records).toHaveCount(0);
          await content.getByTestId("reset-filters").click();
          await expect(search).toHaveValue("");
          await expect(records.first()).toBeVisible();
          const chip = content.locator('[data-testid^="filter-"]').first();
          await chip.click();
          await expect(chip).toHaveAttribute("aria-pressed", "true");
          await expect(records.first()).toBeVisible();
          await content.getByTestId("show-all").click();
          await content.getByTestId("sort-date").click();
          await layout(page);

          const row = records.first();
          await row.press("Enter");
          const dialog = page.getByRole("dialog");
          await expect(dialog).toBeVisible();
          await expect(dialog.locator("h1")).toHaveCount(1);
          await expect(dialog.locator("a[download], form, iframe")).toHaveCount(0);
          const link = dialog.locator("a");
          if (tab === "orders" && await row.getAttribute("data-testid") === "row-o1") {
            await expect(link).toHaveAttribute("href", "/supplier");
          } else {
            await expect(link).toHaveCount(0);
          }
          await dialog.getByTestId("drawer-language").click();
          await expect(dialog).toHaveAttribute("lang", lang === "ar" ? "en" : "ar");
          await dialog.getByTestId("drawer-language").click();
          await dialog.getByTestId("drawer-close").click();
          await expect(row).toBeFocused();
          await content.getByTestId("supplier-overview").click();
          await expect(content.getByTestId("quick-" + tab)).toBeVisible();
        }
      });
    });
  }
}
