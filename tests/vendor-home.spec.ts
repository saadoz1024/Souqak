import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

async function visit(page: Page, tab: string, lang: "ar" | "en") {
  await page.goto("/vendor/home?tab=" + tab);
  await expect(page.getByTestId("vendor-home")).toBeVisible();
  if ((await page.locator("html").getAttribute("lang")) !== lang) {
    await page.getByTestId("language").click();
  }
  await expect(page.getByTestId("vendor-home")).toHaveCSS("direction", lang === "ar" ? "rtl" : "ltr");
}

async function checkWidth(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const small = await page.getByTestId("vendor-home").locator("button, input, summary, a").evaluateAll(
    nodes => nodes.filter(node => {
      const box = node.getBoundingClientRect();
      return box.height > 0 && (box.width < 44 || box.height < 44);
    }).map(node => node.tagName),
  );
  expect(small).toEqual([]);
}

test("discovery opens from home and comparison shows only the selected supplier profiles", async ({ page }) => {
  await visit(page, "home", "en");
  const home = page.getByTestId("vendor-home");
  await home.getByTestId("discover-suppliers").press("Enter");
  await expect(home).toHaveAttribute("data-tab", "suppliers");
  const cards = home.locator('[data-testid^="supplier-card-"]');
  await expect(cards.nth(1)).toBeVisible();
  const names: string[] = [];
  for (const card of [cards.first(), cards.nth(1)]) {
    names.push(await card.getByRole("heading").innerText());
    await card.getByRole("button", { name: "Compare", exact: true }).click();
  }
  const compare = home.getByTestId("compare-suppliers");
  await compare.press("Enter");
  const table = page.getByRole("dialog").getByRole("table");
  await expect(table.getByRole("columnheader")).toHaveCount(3);
  for (const name of names) await expect(table).toContainText(name);
  await page.keyboard.press("Escape");
  await expect(compare).toBeFocused();
  await home.getByRole("button", { name: "Clear selection" }).click();
  await expect(compare).toHaveCount(0);
});

test("directory denial reveals no supplier card or profile", async ({ page }) => {
  let requests = 0;
  await page.route("**/api/dashboard", route => {
    if (route.request().postDataJSON().action !== "vendor.suppliers.read") return route.continue();
    requests++;
    return route.fulfill({ status: 404, json: { error: "unavailable" } });
  });
  await visit(page, "suppliers", "ar");
  const home = page.getByTestId("vendor-home");
  await expect(home.getByRole("alert")).toContainText("غير متاح");
  expect(requests).toBeGreaterThan(0);
  await expect(home.locator('[data-testid^="supplier-card-"]')).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

for (const lang of ["ar", "en"] as const) {
  for (const viewport of [{ width: 390, height: 844 }, { width: 1366, height: 900 }]) {
    test.describe(`Vendor home ${lang} ${viewport.width}`, () => {
      test.use({ viewport });
      test("the overview opens a metric destination and exposes chart data", async ({ page }) => {
        await visit(page, "home", lang);
        const home = page.getByTestId("vendor-home");
        await expect(home.getByRole("heading", { level: 1 })).toHaveCount(1);
        await expect(home.getByTestId("discover-suppliers")).toBeVisible();
        await checkWidth(page);
        const chart = home.getByTestId("series-details");
        await chart.locator("summary").press("Enter");
        await expect(chart.locator("tbody tr").first()).toBeVisible();
        await checkWidth(page);
        await chart.locator("summary").press("Enter");
        const kpi = home.locator('[data-testid^="kpi-"]').first();
        const destination = await kpi.getAttribute("data-tab");
        expect(destination).toBeTruthy();
        await kpi.press("Enter");
        await expect(home).toHaveAttribute("data-tab", destination!);
      });

      for (const tab of ["orders", "products", "notifications"]) {
        test(`${tab} filters, details and focus return`, async ({ page }) => {
          await visit(page, tab, lang);
          const home = page.getByTestId("vendor-home");
          const search = home.getByTestId("record-search");
          const rows = home.locator('[data-testid^="row-"]');
          await expect(rows.first()).toBeVisible();
          const total = await rows.count();
          await search.fill("unmatched".repeat(5));
          await expect(rows).toHaveCount(0);
          await home.getByTestId("clear-filters").click();
          await expect(rows).toHaveCount(total);
          const status = home.locator('[data-testid^="status-"]').first();
          await status.click();
          await expect(status).toHaveAttribute("aria-pressed", "true");
          await expect(rows.first()).toBeVisible();
          await rows.first().press("Enter");
          await expect(page.getByRole("dialog")).toBeVisible();
          await page.keyboard.press("Escape");
          await expect(rows.first()).toBeFocused();
          await expect(status).toHaveAttribute("aria-pressed", "true");
          await checkWidth(page);
        });
      }

      test("supplier discovery supports a direct visit, search, category, profile and return", async ({ page }) => {
        await visit(page, "suppliers", lang);
        const home = page.getByTestId("vendor-home");
        const search = home.getByTestId("supplier-search");
        const cards = home.locator('[data-testid^="supplier-card-"]');
        await expect(cards.first()).toBeVisible();
        await expect(search).toHaveAccessibleName(
          lang === "ar" ? "ابحث باسم المورّد أو المدينة أو المنتج" : "Search by supplier, city or product",
        );
        const toggle = home.getByTestId("supplier-categories");
        const filters = home.getByTestId("supplier-filters");
        if (viewport.width === 390) {
          await expect(cards.first()).toBeInViewport();
          await expect(toggle).toHaveAttribute("aria-expanded", "false");
          await expect(filters).toBeHidden();
          await expect(search).toHaveAttribute("placeholder", lang === "ar" ? "بحث عن مورّد" : "Search suppliers");
        } else {
          await expect(toggle).toBeHidden();
          await expect(filters).toBeVisible();
        }
        const name = await cards.first().getByRole("heading").innerText();
        await search.fill("no-match".repeat(6));
        await expect(cards).toHaveCount(0);
        await home.getByTestId("clear-filters").click();
        await search.fill(name);
        await expect(cards.first().getByRole("heading")).toHaveText(name);
        const category = await cards.first().getAttribute("data-category");
        expect(category).toBeTruthy();
        if (viewport.width === 390) {
          await toggle.press("Enter");
          await expect(filters).toBeVisible();
          await expect(toggle).toHaveAttribute("aria-expanded", "true");
          await checkWidth(page);
        }
        const chip = home.getByTestId("category-" + category);
        const selected = await chip.innerText();
        await chip.press("Enter");
        await expect(chip).toHaveAttribute("aria-pressed", "true");
        if (viewport.width === 390) {
          await expect(toggle).toBeFocused();
          await expect(toggle).toContainText(selected);
          await expect(filters).toBeHidden();
        }
        await expect(cards.first()).toBeVisible();
        const open = cards.first().getByTestId("view-profile");
        await open.press("Enter");
        const dialog = page.getByRole("dialog");
        await expect(dialog.getByRole("heading", { level: 1 })).toHaveText(name);
        await expect(dialog.getByTestId("supplier-minimum")).toBeVisible();
        await expect(dialog.locator("li").first()).toBeVisible();
        await dialog.getByTestId("drawer-close").click();
        await expect(open).toBeFocused();
        await expect(search).toHaveValue(name);
        await checkWidth(page);
        const result = await new AxeBuilder({ page }).include('[data-testid="vendor-home"]').analyze();
        expect(result.violations.map(v => v.id)).toEqual([]);
      });
    });
  }
}
