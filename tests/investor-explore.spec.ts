import { expect, test, type Page } from "@playwright/test";
import type { StoreComparison } from "../lib/demo-discovery-contract";

const comparison = (page: Page) => page.getByTestId("investor-comparison");

async function openComparison(page: Page) {
  const read = page.waitForResponse(response => {
    const request = response.request();
    return request.method() === "POST" && request.postData()?.includes("investor.compare.read") === true;
  });
  await page.goto("/investor/home?tab=compare");
  const response = await read;
  expect(response.ok()).toBe(true);
  const data: StoreComparison = await response.json();
  expect(data.source).toBe("synthetic-order-samples");
  expect(response.request().postDataJSON()).toEqual({ action: "investor.compare.read", period: data.period });
  await expect(comparison(page).getByRole("table")).toBeVisible();
  return data;
}

test("comparison retains chosen IDs through a period change and clears invalid metrics until retry", async ({page}) => {
  await openComparison(page);
  const root = comparison(page);
  const selected: string[] = [];
  for (const i of [0,1]) {
    await root.getByTestId("change-store-" + i).press("Enter");
    const option = root.getByTestId("store-options").locator("button").nth(2);
    selected.push(await option.innerText());
    await option.press("Enter");
  }
  let invalidPeriod = true;
  await page.route("**/api/dashboard", async route => {
    const command = route.request().postDataJSON();
    if (command.action !== "investor.compare.read") return route.continue();
    const corrupt = invalidPeriod && command.period === "7d";
    const response = await route.fetch();
    const data = await response.json();
    data.items.reverse();
    if (corrupt) delete data.from;
    await route.fulfill({response,json:data});
  });
  await page.getByTestId("period-7d").click();
  const retry=root.getByRole("status").getByRole("button");
  await expect(retry).toBeVisible();
  await expect(root.getByRole("table")).toHaveCount(0);
  invalidPeriod = false;
  await retry.press("Enter");
  await expect(root.locator("thead button")).toHaveText(selected);
  await page.getByTestId("period-90d").click();
  await expect(page.getByTestId("home-view")).toHaveAttribute("data-period","90d");
  await expect(root.locator("thead button")).toHaveText(selected);
});

for (const lang of ["ar", "en"] as const) {
  test(`investor compares two returned stores in ${lang} without inferring missing values`, async ({ page }) => {
    const data = await openComparison(page);
    if (await page.locator("html").getAttribute("lang") !== lang) {
      await page.getByTestId("language").click();
    }
    const root = comparison(page);
    await expect(root.getByRole("heading", { level: 1 })).toHaveText(lang === "ar" ? "مقارنة المتاجر" : "Compare stores");
    const table = root.getByRole("table");
    await expect(table.locator("thead th")).toHaveCount(3);
    await expect(table.locator("tbody tr")).toHaveCount(4);
    const names = await table.locator("thead th").allTextContents();
    expect(names[1]).not.toBe(names[2]);
    for (const column of [1, 2]) {
      const store = data.items.find(item => item.name[lang] === names[column]);
      expect(store).toBeDefined();
      if (!store) throw new Error("Unexpected store");
      const cells = table.locator(`tbody td:nth-child(${column + 1})`);
      const values = [store.orderCount, store.totalHalalas, store.averageOrderHalalas, store.activeDays];
      for (const [index, value] of values.entries()) {
        const cell = cells.nth(index);
        if (!store.available || value === null) {
          await expect(cell).not.toHaveText(/[0-9٠-٩]/);
        } else {
          const locale = lang === "ar" ? "ar-SA-u-nu-arab" : "en";
          const expected = index === 1 || index === 2
            ? (value / 100).toLocaleString(locale, { style: "currency", currency: "SAR" })
            : value.toLocaleString(locale);
          await expect(cell).toHaveText(expected);
        }
      }
    }
    await expect(root.locator("form, input[type=file], a[download], select")).toHaveCount(0);
    for (const width of [320, 390, 768, 1024, 1366]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await table.evaluate(node => node.scrollWidth <= node.clientWidth + 1 &&
        document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    }
  });
}

test("investor changes comparison locally with the keyboard when more stores exist", async ({ page }) => {
  const data = await openComparison(page);
  const root = comparison(page);
  const edit = root.getByTestId("change-store-0");
  if (data.items.length === 2) {
    await expect(edit).toHaveCount(0);
    return;
  }
  await edit.press("Enter");
  const options = root.getByTestId("store-options");
  const choice = options.locator("button:enabled").first();
  const name = await choice.innerText();
  await choice.press("Enter");
  await expect(root.locator("thead th").nth(1)).toHaveText(name);
  await expect(edit).toBeFocused();
  await edit.press("Enter");
  await page.keyboard.press("Escape");
  await expect(options).toHaveCount(0);
  await expect(edit).toBeFocused();
});

test("investor distinguishes a covered zero from unavailable data in the same comparison", async ({ page }) => {
  const data = await openComparison(page);
  const root = comparison(page);
  const ar = await page.locator("html").getAttribute("lang") === "ar";
  const zero = data.items.find(store => store.available && store.orderCount === 0);
  const missing = data.items.find(store => !store.available);
  if (!zero || !missing) throw new Error("Expected both zero and uncovered stores in the default period");
  for (const store of [zero, missing]) {
    const name = store.name[ar ? "ar" : "en"];
    const headers = (await root.locator("thead th").allTextContents()).slice(1);
    if (headers.includes(name)) continue;
    const slot = headers[0] === zero.name[ar ? "ar" : "en"] ? 1 : 0;
    await root.getByTestId("change-store-" + slot).click();
    await root.getByTestId("store-options").getByRole("button", { name, exact: true }).click();
  }
  const orders = root.getByTestId("comparison-orderCount");
  await expect(orders.getByText(ar ? "٠" : "0", { exact: true })).toBeVisible();
  await expect(orders.getByText(ar ? "غير متاح" : "Unavailable", { exact: true })).toBeVisible();
  await expect(root.getByTestId("comparison-averageOrderHalalas"))
    .toContainText(ar ? "لا ينطبق" : "Not applicable");
});
