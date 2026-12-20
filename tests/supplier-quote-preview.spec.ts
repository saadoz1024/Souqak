import { expect, test } from "@playwright/test";

const enabled = process.env.SOUQAK_LOCAL_SUPPLIER_QUOTE_PREVIEW === "1";
const previewPath = "/api/supplier/quote-preview";

for (const lang of ["ar", "en"] as const) {
  test(`supplier quote preview in ${lang}`, async ({ page, context }) => {
    const ar = lang === "ar";
    const bodies: unknown[] = [];
    page.on("request", request => {
      if (new URL(request.url()).pathname === previewPath) bodies.push(request.postDataJSON());
    });
    await page.goto("/supplier/home?tab=quotes");
    const home = page.getByTestId("supplier-home");
    await expect(home).toBeVisible();
    if (await home.getAttribute("lang") !== lang) await page.getByTestId("language").click();
    const search = home.getByRole("searchbox");
    const query = ar ? "علب تغليف مسطحة" : "Flat packing boxes";
    await search.fill(query);
    const row = home.getByTestId("row-quote-boxes");
    const decision = page.waitForResponse(response => new URL(response.url()).pathname === previewPath);
    await row.press("Enter");
    const dialog = page.getByRole("dialog");
    const open = dialog.getByRole("button", { name: ar ? "فتح معاينة عرض السعر" : "Open quote preview" });
    expect((await decision).status()).toBe(enabled ? 200 : 403);
    if (!enabled) {
      await expect(open).toHaveCount(0);
      return;
    }

    await open.press("Enter");
    await expect(dialog).toHaveAttribute("dir", ar ? "rtl" : "ltr");
    await expect(dialog.getByRole("status")).toContainText(ar ? "السعر غير متوفر" : "Missing unit price");
    const price = dialog.getByLabel(ar ? "سعر الوحدة (ر.س)" : "Unit price (SAR)", { exact: true });
    const editor = dialog.getByRole("region", { name: ar ? "معاينة عرض السعر" : "Quote preview", exact: true });
    const delivery = editor.getByRole("textbox", { name: ar ? "شروط التسليم" : "Delivery terms", exact: true });
    const localizedNotes = ar ? "ملاحظات" : "Notes";
    const notes = editor.getByRole("textbox", { name: localizedNotes, exact: true });
    const calculate = dialog.getByRole("button", { name: ar ? "حساب الإجمالي" : "Calculate total" });
    await price.fill(ar ? "٠٫٠٠" : "0.00");
    await delivery.fill("Illustrative delivery");
    await notes.fill("Local sample note");
    await dialog.getByRole("button", { name: ar ? "مراجعة الشروط" : "Review terms" }).press("Enter");
    await expect(dialog.getByRole("definition").and(dialog.getByText("Local sample note", { exact: true }))).toBeVisible();
    await dialog.getByRole("button", { name: ar ? "تعديل الشروط" : "Edit terms" }).press("Enter");
    await expect(notes).toHaveCount(1);
    await expect(notes).toBeVisible();
    await expect(notes).toHaveValue("Local sample note");
    await calculate.press("Enter");
    await expect(dialog.getByRole("status")).toContainText("240.00");
    expect(bodies).toContainEqual(expect.objectContaining({
      edits: [{ lineId: "wide-box", unitPriceHalalas: 0 }],
    }));
    for (const body of bodies) {
      expect(JSON.stringify(body)).not.toContain("Illustrative delivery");
      expect(JSON.stringify(body)).not.toContain("Local sample note");
    }
    expect(await dialog.getByRole("region", { name: query, exact: true }).evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
    for (const control of [price, delivery, notes, calculate]) {
      const rectangle = await control.boundingBox();
      expect(rectangle!.height).toBeGreaterThanOrEqual(44);
      expect(rectangle!.width).toBeGreaterThanOrEqual(44);
    }

    await context.clearCookies();
    await calculate.press("Enter");
    await expect(dialog.getByRole("status")).toContainText(ar ? "لم تعد المعاينة متاحة" : "no longer available");
    await expect(notes).toHaveCount(0);
    await expect(price).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(row).toBeFocused();
    await expect(search).toHaveValue(query);
  });
}
