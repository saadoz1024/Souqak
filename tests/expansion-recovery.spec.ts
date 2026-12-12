import { test, expect } from "@playwright/test";

test("a scrolled-off trigger closes its category menu", async ({ page }) => {
  await page.goto("/");
  await page.locator("button#catalog-category").press("Enter");
  await expect(page.getByRole("listbox")).toBeVisible();
  await page.evaluate(() => window.scrollBy(0, window.innerHeight));
  await expect(page.locator("button#catalog-category")).not.toBeInViewport();
  await expect(page.getByRole("listbox")).toHaveCount(0);
});

test("invalid period falls back consistently and malformed daily points leave only retry", async ({
  page,
}) => {
  await page.route(
    "**/api/dashboard",
    async (route) => {
      const response = await route.fetch();
      const data = await response.json();
      delete data.series[0].date;
      await route.fulfill({ response, json: data });
    },
    { times: 1 },
  );
  await page.goto("/factory/home?period=14d");
  await expect(page.locator("main [role=alert]")).toBeVisible();
  await expect(page.getByTestId("home-view")).toHaveCount(0);
  await expect(page).not.toHaveURL(/14d/);
  await page.locator("main [role=alert] + button").press("Enter");
  await expect(page.getByTestId("home-view")).toHaveAttribute(
    "data-period",
    "30d",
  );
});

test("comparison discloses a replaced selection and rejects a shifted date range", async ({
  page,
}) => {
  await page.goto("/investor/home?tab=compare");
  await page.getByTestId("change-store-0").click();
  const option = page.getByTestId("store-options").locator("button").first();
  const chosen = await option.innerText();
  await option.click();
  let replies = 0;
  await page.route("**/api/dashboard", async (route) => {
    if (route.request().postDataJSON().action !== "investor.compare.read")
      return route.continue();
    const response = await route.fetch();
    const data = await response.json();
    data.items = data.items.filter(
      (item: { name: { ar: string } }) => item.name.ar !== chosen,
    );
    if (!replies++) {
      data.from = "2026-12-06";
      data.asOf = "2026-12-12";
    }
    await route.fulfill({ response, json: data });
  });
  await page.getByTestId("period-7d").click();
  const root = page.getByTestId("investor-comparison");
  await root.getByRole("status").getByRole("button").press("Enter");
  await expect(root.getByTestId("replacement-notice")).toBeVisible();
  await expect(root.locator("thead")).not.toContainText(chosen);
});
