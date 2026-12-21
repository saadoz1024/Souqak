import { expect, test } from "@playwright/test";

for (const lang of ["ar", "en"] as const) {
  test(`S011 displays the selected order quantity and value in ${lang}`, async ({ page }, testInfo) => {
    test.skip(process.env.SOUQAK_LOCAL_SUPPLIER_ORDERS_PREVIEW !== "1", "Requires the loopback Supplier UI fixture");
    const ar = lang === "ar";
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto("/supplier/home?tab=orders");
    const home = page.getByTestId("supplier-home");
    await expect(home).toBeVisible();
    if (await home.getAttribute("lang") !== lang) await page.getByTestId("language").click();
    await expect(home).toHaveAttribute("lang", lang);

    const drawer = page.getByRole("dialog");
    const labels = drawer.locator("dt");
    const values = drawer.locator("dd");
    for (const [id, title, quantity, value] of [
      ["o1", ar ? "صناديق شحن صغيرة" : "Small shipping cartons", "48", "216"],
      ["o3", ar ? "لفائف شريط ورقي" : "Paper tape rolls", "16", "128"],
    ]) {
      const row = home.getByTestId("row-" + id);
      await row.press("Enter");
      await expect(drawer).toHaveAccessibleName(title);
      await expect(drawer).toHaveAttribute("dir", ar ? "rtl" : "ltr");
      await expect(drawer.getByRole("heading", { name: ar ? "تفاصيل الطلب" : "Order details" })).toBeVisible();
      await expect(labels).toHaveText(ar
        ? ["الرقم", "تاريخ الطلب", "الكمية المطلوبة", "القيمة"]
        : ["ID", "Order date", "Requested quantity", "Order value"]);
      await expect(values.first()).toHaveText(id);
      await expect(values.nth(2)).toHaveText(quantity);
      await expect(values.nth(3)).toHaveText(value + (ar ? " ر.س" : " SAR"));
      await expect(drawer.locator("form")).toHaveCount(0);
      const region = drawer.getByRole("region");
      expect(await region.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
      if (id === "o1") await page.screenshot({ path: testInfo.outputPath("order-summary.png") });
      await page.keyboard.press("Escape");
      await expect(drawer).toHaveCount(0);
      await expect(row).toBeFocused();
    }
    expect(errors).toEqual([]);
  });
}
