import { expect, test } from "@playwright/test";

const opportunities = [
  {
    status: "new", id: "compare-paper",
    detail: {
      ar: "قارن تكرار شراء دفاتر الرسم بمتوسط فئة القرطاسية.",
      en: "Compare repeat orders for sketchbooks with the stationery category average.",
    },
  },
  {
    status: "reviewed", id: "compare-planters",
    detail: {
      ar: "تركّز نمو الطلب على أحواض الشرفات المعلّقة.",
      en: "Hanging balcony planters accounted for most of the growth in orders.",
    },
  },
] as const;

for (const lang of ["ar", "en"] as const) {
  test(`INV-007 filters and inspects each opportunity status without writes in ${lang}`, async ({ page }) => {
    await page.goto(`/investor/home?tab=opportunities&period=7d&lang=${lang}`);
    const home = page.getByTestId("investor-home");
    await expect(home).toBeVisible();
    if (await page.locator("html").getAttribute("lang") !== lang) {
      await page.getByTestId("language").click();
    }
    await expect(page.locator("html")).toHaveAttribute("dir", lang === "ar" ? "rtl" : "ltr");

    const apiWrites: string[] = [];
    page.on("request", request => {
      const path = new URL(request.url()).pathname;
      if (!path.startsWith("/api/") || request.method() === "GET") return;
      if (path === "/api/dashboard" && request.postDataJSON()?.action === "investor.home.read") return;
      apiWrites.push(`${request.method()} ${path}`);
    });

    const rows = home.locator('[data-testid^="row-"]');
    const dialog = page.getByRole("dialog");
    await expect(rows).toHaveCount(2);
    for (const { status, id, detail } of opportunities) {
      const filter = home.getByTestId(`status-${status}`);
      await filter.click();
      await expect(filter).toHaveAttribute("aria-pressed", "true");
      await expect(rows).toHaveCount(1);
      const row = home.getByTestId(`row-${id}`);
      await row.press("Enter");
      await expect(dialog.getByText(detail[lang], { exact: true })).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
      await expect(row).toBeFocused();
    }
    await home.getByTestId("reset-filters").click();
    await expect(rows).toHaveCount(2);
    await home.getByTestId("status-new").click();
    await expect(home.getByTestId("row-compare-paper")).toBeVisible();
    expect(apiWrites).toEqual([]);
  });
}
