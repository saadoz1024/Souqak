import { expect, test } from "@playwright/test";

for (const lang of ["ar", "en"]) {
  for (const populated of [false, true]) {
    test(`search ${lang} restores focus after ${populated ? "populated" : "empty"} retry`, async ({ page }) => {
      await page.goto("/dashboards");
      if (lang === "en") await page.getByTestId("language").click();
      if (populated) {
        await page.goto("/vendor");
        await page.getByRole("button", { name: /مراجعة النشر|Review publication/ }).click();
        await page.getByRole("button", { name: /تأكيد النشر|Confirm publication/ }).click();
        await expect(page.locator('main a[href="/search?q=cup"]')).toBeVisible();
      }
      await page.route("**/api/catalog?q=cup", route =>
        route.fulfill({ status: 503, json: {} }), { times: 1 });
      await page.goto("/search?shop=1");
      await page.getByTestId("search").fill("cup");
      await page.getByTestId("search").press("Enter");
      await expect(page.locator("html")).toHaveAttribute("lang", lang);
      // Next.js also mounts a route announcer outside main.
      const failure = page.getByRole("main").getByRole("alert");
      const retry = failure.getByRole("button");
      await retry.press("Enter");
      await expect(populated ? page.locator("#item-cup") : page.getByTestId("empty")).toBeVisible();
      await expect(page.getByTestId("search")).toHaveValue("cup");
      await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
      await expect(failure).toHaveCount(0);
    });
  }
}
