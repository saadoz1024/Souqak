import { expect, test } from "@playwright/test";

const demo = process.env.SOUQAK_LOCAL_INVESTOR_DEMO === "1";
const watchlist = process.env.SOUQAK_LOCAL_INVESTOR_WATCHLIST === "1";

test.beforeEach(async ({ page, baseURL }) => {
  test.skip(!demo, "Requires the local Investor demo");
  const session = await page.request.post("/api/dashboard/session", {
    headers: { Origin: new URL(baseURL!).origin },
  });
  expect(session.status()).toBe(204);
});

for (const lang of ["en", "ar"] as const) {
  test(`Portfolio presents the sample performance chart in ${lang}`, async ({ page }, info) => {
    test.skip(watchlist, "Requires the sample Portfolio projection");
    const ar = lang === "ar";
    const heading = ar ? "أداء المتاجر في آخر 30 يوم" : "Store performance over the last 30 days";
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", message => {
      if (message.type() === "error") errors.push(message.text());
    });
    const response = await page.goto("/investor/demo/portfolio?lang=" + lang);
    expect(response?.status()).toBe(200);
    await expect(page.locator("html")).toHaveAttribute("dir", ar ? "rtl" : "ltr");
    const panel = page.getByRole("region", { name: heading });
    const legend = panel.getByRole("list", { name: ar ? "سلاسل الرسم البياني" : "Chart series" });
    await expect(legend.getByRole("listitem")).toHaveText(ar
      ? ["الإيرادات (ر.س)", "الطلبات", "النمو (%)"]
      : ["Revenue (SAR)", "Orders", "Growth (%)"]);
    await expect(panel.getByRole("img", { name: heading })).toHaveAccessibleDescription(
      ar ? /بيانات تجريبية على مدى 30 يوماً/ : /sample data for 30 days/,
    );
    await expect(panel.getByRole("button", { name: ar ? "آخر 30 يوم" : "Last 30 days" })).toBeDisabled();
    const ticks = panel.getByText(/^(2|4|6|8|10|12|14|16|18|20|22|24|26|28|30)$/);
    const visibleTicks = await ticks.filter({ visible: true }).allTextContents();
    expect(visibleTicks).toEqual(info.project.name === "phone"
      ? ["2", "6", "10", "14", "18", "22", "26", "30"]
      : Array.from({ length: 15 }, (_, index) => String((index + 1) * 2)));
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      await page.evaluate(() => innerWidth),
    );
    await panel.screenshot({ path: info.outputPath("portfolio-chart.png") });
    await page.screenshot({ path: info.outputPath("portfolio.png"), fullPage: true });
    expect(errors).toEqual([]);
  });
}

for (const lang of ["en", "ar"] as const) {
  test(`Portfolio explains unavailable watchlist performance in ${lang}`, async ({ page }, info) => {
    test.skip(!watchlist, "Requires the local watchlist projection");
    const ar = lang === "ar";
    await page.goto("/investor/demo/portfolio?lang=" + lang);
    const performanceHeading = page.getByRole("heading", { name: ar ? "أداء المتاجر" : "Store performance", exact: true });
    const performance = page.getByRole("main").locator("section").filter({ has: performanceHeading });
    await expect(performance.getByText(ar ? "غير متاح في العرض التجريبي" : "Unavailable in the demo")).toBeVisible();
    await expect(performance.getByRole("img")).toHaveCount(0);
    await performance.screenshot({ path: info.outputPath("portfolio-watchlist-performance.png") });
  });
}
