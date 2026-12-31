import { expect, test } from "@playwright/test";

for (const lang of ["ar", "en"] as const) {
  test(`Investor Home ${lang} filters notifications by period and opens read-only details`, async ({ page }) => {
    await page.goto(`/investor/home?tab=notifications&lang=${lang}`);
    const list = page.getByTestId("investor-home");
    const unread = list.getByTestId("row-notice-paper");
    const read = list.getByTestId("row-notice-lamps");
    const rows = list.getByTestId(/^row-notice-/);
    const dialog = page.getByRole("dialog");

    await expect(rows).toHaveCount(4);
    await list.getByTestId("status-read").click();
    await expect(rows).toHaveCount(2);
    await expect(read).toBeVisible();
    await expect(unread).toHaveCount(0);

    await list.getByTestId("status-unread").click();
    await expect(rows).toHaveCount(2);
    await expect(read).toHaveCount(0);
    await expect(unread).toBeVisible();

    const requests: string[] = [];
    page.on("request", request => {
      const path = new URL(request.url()).pathname;
      if (path.startsWith("/api/")) requests.push(`${request.method()} ${path}`);
    });
    await unread.click();
    await expect(dialog).toBeVisible();
    await expect(dialog.locator("dd").first()).toHaveText(lang === "ar" ? "غير مقروء" : "Unread");
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(unread).toBeFocused();
    await expect(rows).toHaveCount(2);
    expect(requests).toEqual([]);

    await list.getByTestId("reset-filters").click();
    await expect(rows).toHaveCount(4);
    await page.getByTestId("period-7d").click();
    await expect(page.getByTestId("home-view")).toHaveAttribute("data-period", "7d");
    await expect(rows).toHaveCount(2);
    await expect(read).toHaveCount(0);
    await expect(unread).toBeVisible();
  });
}
