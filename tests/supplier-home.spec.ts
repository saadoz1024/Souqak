import { expect, test, type Locator, type Page } from "@playwright/test";

import type { DemoHome } from "../lib/demo-contract";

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

type Lang = "ar" | "en";

const orderAmounts = [
  { id: "o1", halalas: 9_007_199_254_740_991, sar: "90,071,992,547,409.91" },
  { id: "o3", halalas: 21_600, sar: "216" },
  { id: "order-padding", halalas: 0, sar: "0" },
  { id: "order-envelopes", halalas: undefined, sar: undefined },
] as const;

function currency(lang: Lang) {
  return lang === "ar" ? "ر.س" : "SAR";
}

async function expectAmountFits(amount: Locator, lang: Lang, sar: string) {
  await amount.scrollIntoViewIfNeeded();
  await expect(amount).toBeInViewport();
  const { contained, readingOrder } = await amount.evaluate((element, { digits, rtl }) => {
    const range = document.createRange();
    const text = element.firstChild!;
    const bounds = element.getBoundingClientRect();
    const rects = (start: number, end: number) => {
      range.setStart(text, start);
      range.setEnd(text, end);
      return [...range.getClientRects()];
    };
    const lastDigit = rects(digits - 1, digits)[0];
    const suffix = rects(digits + 1, text.textContent!.length)[0];
    return {
      contained: rects(0, text.textContent!.length).every(rect =>
        rect.left >= Math.max(0, bounds.left) - 1 &&
        rect.right <= Math.min(innerWidth, bounds.right) + 1 &&
        rect.top >= bounds.top - 1 && rect.bottom <= bounds.bottom + 1),
      readingOrder: suffix.top > lastDigit.top + 1 || (rtl ? suffix.right <= lastDigit.left : lastDigit.right <= suffix.left),
    };
  }, { digits: sar.length, rtl: lang === "ar" });
  expect(contained).toBe(true);
  expect(readingOrder).toBe(true);
}

async function expectDetailAmount(dialog: Locator, lang: Lang, sar: string | undefined) {
  await expect(dialog).toHaveAttribute("dir", lang === "ar" ? "rtl" : "ltr");
  const label = dialog.locator("dt").and(dialog.getByText(lang === "ar" ? "القيمة" : "Amount", { exact: true }));
  if (sar === undefined) {
    await expect(label).toHaveCount(0);
    await expect(dialog.locator("dd").filter({ hasText: /^1,234$/ })).toBeVisible();
    return;
  }
  const amount = label.locator("..").locator("dd");
  await expect(label).toBeVisible();
  await expect(amount).toHaveText(sar + " " + currency(lang));
  if (sar === orderAmounts[0].sar) await expectAmountFits(amount, lang, sar);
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

      test("order amounts are exact in Orders and Overview, including zero and omission", async ({ page }, info) => {
        const errors: string[] = [];
        page.on("pageerror", error => errors.push(error.message));
        let promoteOmitted = false;
        await page.route("**/api/dashboard", async route => {
          const request = route.request();
          if (request.method() !== "POST" || request.postDataJSON().action !== "supplier.home.read") {
            await route.continue();
            return;
          }
          const response = await route.fetch();
          if (!response.ok()) {
            await route.fulfill({ response });
            return;
          }
          const data: DemoHome = await response.json();
          const orders = data.tabs.find(tab => tab.id === "orders")!;
          const dates = orders.items.map(item => item.date);
          orders.items = orderAmounts.map(({ id, halalas }, index) => ({
            ...orders.items.find(item => item.id === id)!,
            date: promoteOmitted ? dates[(index + 1) % dates.length] : dates[index],
            amountHalalas: halalas,
            ...(halalas === undefined && { quantity: 1234 }),
          }));
          await route.fulfill({ response, json: data });
        });

        const content = page.getByTestId("supplier-home");
        const other = lang === "ar" ? "en" : "ar";
        const checkOrder = async ({ id, sar }: typeof orderAmounts[number], surface: string) => {
          const row = content.getByTestId("row-" + id);
          if (sar === undefined) {
            const quantity = row.getByText((lang === "ar" ? "الكمية" : "Quantity") + " · 1,234", { exact: true });
            await expect(quantity).toBeVisible();
            await expect(row.locator("bdi")).toHaveCount(1);
          } else {
            const amount = row.locator("bdi").last();
            await expect(amount).toHaveText(sar + " " + currency(lang));
            if (sar === orderAmounts[0].sar) {
              await expectAmountFits(amount, lang, sar);
              await row.screenshot({ path: info.outputPath(surface + "-maximum-row.png") });
            }
          }
          await row.press("Enter");
          const dialog = page.getByRole("dialog");
          await expect(dialog.locator("dd").filter({ hasText: new RegExp("^" + id + "$") })).toBeVisible();
          await expectDetailAmount(dialog, lang, sar);
          if (sar === orderAmounts[0].sar) await dialog.screenshot({ path: info.outputPath(surface + "-maximum-detail.png") });
          await expect(dialog.locator("form, input, a[download]")).toHaveCount(0);
          if (id === "o1") await expect(dialog.locator("a")).toHaveAttribute("href", "/supplier");
          await dialog.getByTestId("drawer-language").click();
          await expectDetailAmount(dialog, other, sar);
          await dialog.getByTestId("drawer-language").click();
          await page.keyboard.press("Escape");
          await expect(dialog).toHaveCount(0);
          await expect(row).toBeFocused();
        };

        await visit(page, lang);
        await expect(content.getByTestId("row-stock-carton").locator("bdi").last())
          .toHaveText("4.5 " + currency(lang));
        for (const order of orderAmounts.slice(0, 3)) await checkOrder(order, "overview");
        await expect(content.getByTestId("row-order-envelopes")).toHaveCount(0);
        await layout(page);

        await content.getByTestId("quick-orders").click();
        await expect.poll(() => new URL(page.url()).searchParams.get("tab")).toBe("orders");
        for (const order of orderAmounts) await checkOrder(order, "orders");
        await layout(page);

        promoteOmitted = true;
        await page.goto(home);
        await expect(content).toHaveAttribute("lang", lang);
        await checkOrder(orderAmounts[3], "overview");
        await content.getByTestId("quick-orders").click();
        await content.getByTestId("row-o1").press("Enter");
        await page.getByRole("dialog").locator("a").click();
        await expect(page).toHaveURL(/\/supplier$/);
        await expect(page.getByRole("dialog").locator("h1"))
          .toHaveText(lang === "ar" ? "حالة الطلب" : "Order status");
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
