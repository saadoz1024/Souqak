import { expect, test, type Locator } from "@playwright/test";

for (const lang of ["ar", "en"] as const) {
  test(`INV-009 scoped store selection survives a real period refresh (${lang})`, async ({ page, baseURL }, info) => {
    test.skip(process.env.SOUQAK_LOCAL_INVESTOR_DEMO !== "1" || process.env.SOUQAK_LOCAL_INVESTOR_WATCHLIST !== "1",
      "Requires the opted-in local investor watchlist");
    const ar = lang === "ar";
    const names = ar
      ? ["متجر الورق الملوّن", "متجر أحواض الشرفات", "متجر مفارش الكتان", "متجر مصابيح القراءة",
        "متجر أختام الحرف", "متجر منظمات السفر"]
      : ["Colour Paper Shop", "Balcony Planters", "Linen Table Shop", "Reading Lamps",
        "Craft Stamps", "Travel Organisers"];
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
    expect((await page.request.post("/api/dashboard/session", {
      headers: { Origin: new URL(baseURL!).origin },
    })).status()).toBe(204);
    await page.goto("/investor/demo/comparison?lang=" + lang);
    const skip = page.getByRole("link", { name: ar ? "انتقل إلى المحتوى" : "Skip to content" });
    const navigation = page.getByRole("navigation", { name: ar ? "أقسام لوحة التحكم" : "Dashboard sections" });
    expect((await skip.boundingBox())?.height).toBe(1);
    await page.keyboard.press("Tab");
    await expect(skip).toBeFocused();
    const skipBox = (await skip.boundingBox())!;
    const navigationBox = (await navigation.boundingBox())!;
    expect(skipBox.height).toBeGreaterThanOrEqual(44);
    expect(skipBox.y + skipBox.height).toBeLessThanOrEqual(navigationBox.y);
    await page.keyboard.press("Enter");
    await expect(page.getByRole("main")).toBeFocused();
    await page.evaluate(() => window.scrollTo(0, 0));
    const table = page.getByRole("table", { name: ar ? "مقارنة" : "Comparison", exact: true });
    await expect(table).toHaveAccessibleDescription(ar ? /اليوم النشط/ : /An active day/);
    const first = page.getByRole("combobox", { name: ar ? "المتجر الأول" : "First store" });
    const second = page.getByRole("combobox", { name: ar ? "المتجر الثاني" : "Second store" });
    const period = page.getByRole("combobox", { name: ar ? "الفترة" : "Period" });
    const addStore = page.getByRole("button", { name: ar ? "إضافة متجر" : "Add store", exact: true });
    const exportReport = page.getByRole("button", { name: ar ? "تصدير التقرير" : "Export report" });
    const showAll = page.getByRole("button", { name: ar ? "عرض الكل" : "Show all" });
    const currentLink = page.getByRole("navigation", { name: ar ? "أقسام لوحة التحكم" : "Dashboard sections" })
      .getByRole("link", { name: ar ? "مقارنة المتاجر" : "Compare stores" });
    await expect(currentLink).toHaveAttribute("aria-current", "page");
    await expect(exportReport).toBeDisabled();
    await expect(showAll).toBeDisabled();
    await expect(addStore).toHaveCount(2);
    for (const button of await addStore.all()) {
      await expect(button).toBeDisabled();
      await expect(button).toHaveAccessibleDescription(ar ? "يمكن مقارنة متجرين كحد أقصى في العرض التجريبي"
        : "The demo supports up to two stores");
    }
    const chart = page.getByRole("region", { name: ar ? "إجمالي قيمة الطلبات حسب المتجر" : "Total order value by store" });
    const chartRows = chart.getByRole("listitem");
    const formatSAR = (halalas: number) => (halalas / 100).toLocaleString(
      ar ? "ar-SA-u-nu-arab" : "en", { style: "currency", currency: "SAR" },
    );
    await expect(chartRows).toHaveText([names[0] + formatSAR(10490), names[1] + formatSAR(20599)]);
    await expect(chart.getByRole("slider")).toHaveCount(0);
    const expectPhoneMenuBelow = async (trigger: Locator) => {
      if ((page.viewportSize()?.width ?? Infinity) > 600) return;
      const menu = page.getByRole("listbox");
      await expect(menu).toBeVisible();
      const heading = page.getByRole("heading", { level: 1 }).locator("xpath=ancestor::header");
      const [menuBox, triggerBox, headingBox] = await Promise.all(
        [menu, trigger, heading].map(locator => locator.boundingBox()),
      );
      expect(menuBox!.y).toBeGreaterThanOrEqual(triggerBox!.y + triggerBox!.height);
      expect(menuBox!.y).toBeGreaterThanOrEqual(headingBox!.y + headingBox!.height);
    };
    await expect(first).toHaveAttribute("aria-expanded", "false");
    await first.press("Enter");
    await expect(page.getByRole("option")).toHaveText(names);
    await expect(page.getByRole("option", { name: names[1], exact: true })).toBeDisabled();
    await expectPhoneMenuBelow(first);
    await first.press("Escape");
    await expect(first).toHaveAttribute("aria-expanded", "false");
    await expect(first).toBeFocused();
    await first.press("Enter");
    await page.screenshot({ path: info.outputPath("comparison-picker.png") });
    await page.getByRole("option", { name: names[4], exact: true }).click();
    await second.click();
    await expectPhoneMenuBelow(second);
    await expect(page.getByRole("option", { name: names[4], exact: true })).toBeDisabled();
    await page.getByRole("option", { name: names[5], exact: true }).click();
    await expect(table.getByRole("columnheader")).toHaveText([ar ? "المؤشر" : "Metric", ...names.slice(4)]);

    const rows = table.getByRole("row");
    const unavailable = ar ? "غير متاح" : "Unavailable";
    const zero = ar ? "٠" : "0";
    const zeroSAR = formatSAR(0);
    await expect(chartRows).toHaveText([names[4] + unavailable, names[5] + zeroSAR]);
    await expect(rows.nth(1).getByRole("cell")).toHaveText([unavailable, ar ? "لا ينطبق" : "Not applicable"]);
    await expect(rows.nth(2).getByRole("cell")).toHaveText([unavailable, zero]);
    await expect(rows.nth(3).getByRole("cell")).toHaveText([unavailable, zeroSAR]);
    await expect(rows.nth(4).getByRole("cell")).toHaveText([unavailable, zero]);
    const coverage = page.getByRole("region", { name: ar ? "تغطية البيانات" : "Data coverage" });
    await expect(coverage.locator("dt")).toHaveText(names.slice(4));
    await expect(coverage.locator("dd")).toHaveText(ar ? ["تغطية غير مكتملة", "الفترة مغطاة"] :
      ["Incomplete coverage", "Period covered"]);

    await expect(period).toHaveAttribute("aria-expanded", "false");
    await period.press("Enter");
    await period.press("ArrowDown");
    await period.press("Enter");
    await expect(page.locator('time[datetime="2026-09-15"]')).toBeVisible();
    await expect(period).toBeFocused();
    await expect(first).toHaveText(names[4]);
    await expect(second).toHaveText(names[5]);
    await expect(table.getByRole("columnheader")).toHaveText([ar ? "المؤشر" : "Metric", ...names.slice(4)]);
    await expect(coverage.locator("dt")).toHaveText(names.slice(4));
    await expect(rows.nth(2).getByRole("cell")).toHaveText([unavailable, ar ? "١" : "1"]);
    await expect(chartRows).toHaveText([names[4] + unavailable, names[5] + formatSAR(7800)]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      await page.evaluate(() => innerWidth),
    );
    expect(errors).toEqual([]);
    await page.screenshot({ path: info.outputPath("comparison-pair.png"), fullPage: true });
  });
}
