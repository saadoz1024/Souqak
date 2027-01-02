import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { comparisonReportFilename, comparisonReportRevisionHeader } from "../lib/demo-discovery-contract";
import type { ComparedStore, StoreComparison } from "../lib/demo-discovery-contract";

const demo = process.env.SOUQAK_LOCAL_INVESTOR_DEMO === "1";
const watchlist = process.env.SOUQAK_LOCAL_INVESTOR_WATCHLIST === "1";
const exportEnabled = watchlist && process.env.SOUQAK_LOCAL_INVESTOR_COMPARISON_EXPORT === "1";

for (const lang of ["ar", "en"] as const) {
  test(`protected Comparison table and period (${lang})`, async ({ page, baseURL, request }, info) => {
    const ar = lang === "ar";
    const path = "/investor/demo/comparison?lang=" + lang;
    expect((await request.get(path)).status()).toBe(404);
    test.skip(!demo, "Requires the local Investor demo");
    expect((await page.request.post("/api/dashboard/session", {
      headers: { Origin: new URL(baseURL!).origin },
    })).status()).toBe(204);
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", message => {
      if (message.type() === "error") errors.push(message.text());
    });
    await page.goto(path);
    const table = page.getByRole("table", { name: ar ? "مقارنة" : "Comparison" });
    const headers = table.getByRole("columnheader");
    const labels = ar
      ? ["متوسط قيمة الطلب", "عدد الطلبات", "إجمالي قيمة الطلبات", "الأيام النشطة"]
      : ["Average order value", "Order count", "Total order value", "Active days"];
    await expect(table.getByRole("rowheader")).toHaveText(labels);
    await expect(headers).toHaveText(watchlist
      ? ar ? ["المؤشر", "متجر الورق الملوّن", "متجر أحواض الشرفات"] : ["Metric", "Colour Paper Shop", "Balcony Planters"]
      : ar ? ["المؤشر", "دار السوسن", "ندى كير"] : ["Metric", "Iris House", "Dew Care"]);
    const columnBoxes = await headers.evaluateAll(elements => elements.map(element => {
      const { x, width } = element.getBoundingClientRect();
      return { x, width };
    }));
    const [metric, first, second] = columnBoxes;
    expect(ar ? metric.x > first.x && first.x > second.x : metric.x < first.x && first.x < second.x).toBe(true);
    expect(Math.abs(first.width - second.width)).toBeLessThan(2);
    if (watchlist) {
      const metricShare = page.viewportSize()!.width <= 600 ? 0.32 : 0.25;
      expect(metric.width / (metric.width + first.width + second.width)).toBeCloseTo(metricShare, 2);
    } else {
      expect(Math.abs(metric.width - second.width)).toBeLessThan(2);
    }
    const unavailableDemo = ar ? "غير متاح في العرض التجريبي" : "Unavailable in this demo";
    const report = page.getByRole("button", { name: ar ? "تصدير التقرير" : "Export report" });
    if (exportEnabled) await expect(report).toBeEnabled();
    else {
      await expect(report).toBeDisabled();
      await expect(report).toHaveAccessibleDescription(unavailableDemo);
    }
    const period = page.getByRole("combobox", { name: ar ? "الفترة" : "Period" });
    const chart = page.getByRole("slider", { name: ar ? "اختر تاريخًا في الرسم البياني" : "Choose a date on the chart" });
    if (watchlist) {
      await expect(chart).toHaveCount(0);
      await expect(table).toHaveAccessibleDescription(ar
        ? /– .*اليوم النشط هو يوم سُجّل فيه طلب واحد على الأقل\.$/
        : /– .*An active day has at least one order\.$/);
      await expect(table.getByRole("row", { name: new RegExp(labels[1]) }).getByRole("cell"))
        .toHaveText(ar ? ["٥", "٣"] : ["5", "3"]);
      await table.screenshot({ path: info.outputPath("projected-table.png") });
      await page.route("**/api/local-investor/watchlist?period=7d", async route => {
        const response = await route.fetch();
        expect(response.ok()).toBe(true);
        const projection: StoreComparison = await response.json();
        expect(projection.items.length).toBeGreaterThanOrEqual(2);
        const [covered, missing] = projection.items;
        const items: ComparedStore[] = [
          { ...covered, available: true, orderCount: 0, totalHalalas: 0, averageOrderHalalas: null, activeDays: 0 },
          { ...missing, available: false, orderCount: null, totalHalalas: null, averageOrderHalalas: null, activeDays: null },
        ];
        await route.fulfill({ response, json: { ...projection, items } });
      });
    } else {
      const before = await chart.getAttribute("aria-valuetext") ?? "";
      await chart.focus();
      await chart.press("ArrowLeft");
      await expect(chart).not.toHaveAttribute("aria-valuetext", before);
    }
    await period.click();
    await page.getByRole("option", { name: ar ? "آخر ٧ أيام" : "Last 7 days", exact: true }).click();
    await expect(period).toContainText(ar ? "آخر ٧ أيام" : "Last 7 days");
    if (watchlist) {
      await expect(page.locator('time[datetime="2026-12-07"]')).toBeVisible();
      await expect(page.locator('time[datetime="2026-12-13"]')).toBeVisible();
      const cells = table.getByRole("cell");
      const missing = ar ? "غير متاح" : "Unavailable";
      const zero = ar ? "٠" : "0";
      const money = (0).toLocaleString(ar ? "ar-SA-u-nu-arab" : "en", { style: "currency", currency: "SAR" });
      await expect(cells).toHaveText([ar ? "لا ينطبق" : "Not applicable", missing, zero, missing, money, missing, zero, missing]);
      await expect(table).toHaveAccessibleDescription(ar ? /صفر طلبات.*غير متاح/ : /Zero orders.*Unavailable/);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      await page.evaluate(() => innerWidth),
    );
    expect(await table.evaluate(element => element.scrollWidth)).toBeLessThanOrEqual(
      await table.evaluate(element => element.clientWidth),
    );
    expect(errors).toEqual([]);
    await table.screenshot({ path: info.outputPath("comparison-table.png") });
    await page.screenshot({ path: info.outputPath("comparison.png"), fullPage: true });
  });

  test(`INV-022 downloads selected stores and period (${lang})`, async ({ page, baseURL, request }, info) => {
    test.skip(!demo || !exportEnabled, "Requires the local Investor comparison report");
    const ar = lang === "ar";
    const Origin = new URL(baseURL!).origin;
    const endpoint = "/api/local-investor/comparison-report";
    expect((await page.request.post("/api/dashboard/session", { headers: { Origin } })).status()).toBe(204);
    await page.goto("/investor/demo/comparison?lang=" + lang);
    const first = page.getByRole("combobox", { name: ar ? "المتجر الأول" : "First store" });
    const period = page.getByRole("combobox", { name: ar ? "الفترة" : "Period" });
    const report = page.getByRole("button", { name: ar ? "تصدير التقرير" : "Export report" });
    await expect(report).toBeEnabled();
    const initial = await page.request.get("/api/local-investor/watchlist?period=30d");
    await first.click();
    await page.getByRole("option", { name: ar ? /سفر/ : /Travel/ }).click();
    await period.click();
    await page.getByRole("option", { name: ar ? "آخر ٧ أيام" : "Last 7 days", exact: true }).click();
    const table = page.getByRole("table", { name: ar ? "مقارنة" : "Comparison" });
    await expect(table).toBeVisible();

    const current = await page.request.get("/api/local-investor/watchlist?period=7d");
    const projection: StoreComparison = await current.json();
    const storeIds = ["store-travel", "store-planters"];
    const items = storeIds.map(id => projection.items.find(store => store.id === id)!);
    await expect(table.getByRole("columnheader")).toHaveText([ar ? "المؤشر" : "Metric", ...items.map(item => item.name[lang])]);
    const money = (halalas: number) => (halalas / 100).toLocaleString(ar ? "ar-SA-u-nu-arab" : "en",
      { style: "currency", currency: "SAR" });
    const count = (amount: number) => amount.toLocaleString(ar ? "ar-SA-u-nu-arab" : "en");
    await expect(table.getByRole("cell")).toHaveText([
      ar ? "لا ينطبق" : "Not applicable", money(7700),
      count(0), count(2), money(0), money(15399), count(0), count(2),
    ]);

    const input = { period: "7d", storeIds, revision: current.headers()[comparisonReportRevisionHeader.toLowerCase()] };
    expect((await request.post(endpoint, { headers: { Origin }, data: input })).status()).toBe(404);
    expect((await page.request.post(endpoint, { headers: { Origin },
      data: { ...input, storeIds: ["store-travel", "store-shelving"] } })).status()).toBe(404);
    expect((await page.request.post(endpoint, { headers: { Origin },
      data: { ...input, revision: initial.headers()[comparisonReportRevisionHeader.toLowerCase()] } })).status()).toBe(409);

    await page.route("**" + endpoint, route => route.fulfill({ status: 503 }), { times: 1 });
    await report.click();
    await expect(page.getByRole("status").filter({ hasText: ar ? "تعذّر تصدير التقرير" : "Couldn’t export the report" }))
      .toBeVisible();
    await expect(table.getByRole("columnheader")).toHaveText([ar ? "المؤشر" : "Metric", ...items.map(item => item.name[lang])]);
    const download = page.waitForEvent("download");
    await report.focus();
    await report.press("Enter");
    const file = await download;
    expect(file.suggestedFilename()).toBe(comparisonReportFilename);
    expect(JSON.parse(await readFile((await file.path())!, "utf8"))).toEqual({ ...projection, items });
    expect(await report.evaluate(element => element.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      await page.evaluate(() => innerWidth),
    );
    await page.screenshot({ path: info.outputPath("comparison-export.png"), fullPage: true });
  });
}
