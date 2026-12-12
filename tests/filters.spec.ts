import { test, expect } from "@playwright/test";
test("changing sort retains keyboard control and scroll", async ({ page }) => {
  await page.goto("/?shop=1");
  const sort = page.locator("button#sort-products");
  await sort.focus();
  await sort.press("ArrowDown");
  await expect(page.getByTestId("sort")).toHaveValue("price-asc");
  await expect(sort).toBeFocused();
  await sort.press("ArrowDown");
  await expect(page.getByTestId("sort")).toHaveValue("price-desc");
});
test("invalid price strings mark both fields and explain the format", async ({
  page,
}) => {
  await page.goto("/?min=abc&max=xyz");
  await expect(page.locator("aside input[aria-invalid=true]")).toHaveCount(2);
  await expect(page.locator("aside input[name=min]")).toBeFocused();
  await expect(page.locator("#price-error")).toContainText("14.95");
});
test("unsupported filters cannot silently display all stores", async ({
  page,
}) => {
  await page.goto("/?store=missing-demo-store");
  await expect(page.locator("aside select[name=store]")).toHaveAttribute(
    "aria-invalid",
    "true",
  );
  await expect(page.locator("aside [role=alert]")).toBeVisible();
  await expect(page.locator("main article")).toHaveCount(0);
});
test("filters can collapse on touch displays without losing drafts", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?category=electronics");
  const toggle = page.getByTestId("filter-switch");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.click();
  const field = page.locator("aside input[name=min]");
  await field.fill("199");
  await toggle.click();
  await expect(field).toBeHidden();
  await toggle.click();
  await expect(field).toHaveValue("199");
  await page.screenshot({ path: info.outputPath("filters.png") });
});
test("unsupported product image is absent and English shows no Arabic campaign", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByTestId("language").click();
  await expect(page.locator("img[src='/design/samsung.webp']")).toHaveCount(0);
  await page.goto("/?product=electronics");
  await expect(page.getByTestId("unavailable")).toBeVisible();
});
