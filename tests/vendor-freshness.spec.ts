import { expect, test } from "@playwright/test";

for (const passive of [false, true]) {
  test(
    "a confirmed publication refreshes a pre-opened Vendor list and KPI " +
      (passive ? "on return" : "by broadcast"),
    async ({ page, context }) => {
      if (passive)
        await context.addInitScript(() => {
          Object.defineProperty(window, "BroadcastChannel", {
            value: undefined,
          });
        });
      await page.goto("/vendor/home?period=7d");
      const kpi = page.getByTestId("kpi-products-published");
      await expect(kpi).toBeVisible();
      const previous = await kpi.innerText();
      await kpi.press("Enter");
      const selected = page.url();
      const product = page.getByTestId("row-p1");
      await expect(page.getByTestId("nav-products")).toHaveAttribute(
        "aria-current",
        "page",
      );
      await expect(product).toHaveCount(0);
      const other = await context.newPage();
      await other.goto("/vendor");
      const dialog = other.getByRole("dialog");
      await dialog.getByRole("button", { name: "مراجعة النشر" }).click();
      await dialog.getByRole("button", { name: "تأكيد النشر" }).click();
      await expect(dialog.locator('a[href="/search?q=cup"]')).toBeVisible();
      if (passive)
        await page.evaluate(() =>
          window.dispatchEvent(
            new PageTransitionEvent("pageshow", { persisted: true }),
          ),
        );
      await expect(product).toBeVisible();
      await expect(page).toHaveURL(selected);
      await expect(page.getByTestId("period-7d")).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      await expect(page.getByTestId("status-published")).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      await page.goBack();
      await expect(kpi).toBeVisible();
      await expect(kpi).not.toHaveText(previous);
    },
  );
}
