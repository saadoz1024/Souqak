import { expect, test } from "@playwright/test";

const enabled = process.env.SOUQAK_LOCAL_SUPPLIER_QUOTE_PREVIEW === "1";
const journeyEnabled = enabled && process.env.SOUQAK_LOCAL_SUPPLIER_UI === "1";
const previewPath = "/api/supplier/quote-preview";

for (const lang of ["ar", "en"] as const) {
  test(`supplier quote preview in ${lang}`, async ({ page, context }) => {
    test.skip(journeyEnabled, "Run the ordinary drawer with the journey disabled.");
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
    const quantityName = ar ? "الكمية" : "Quantity";
    const quantity = dialog.getByLabel(quantityName, { exact: true });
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
    await expect(delivery).toHaveValue("Illustrative delivery");
    const invalidQuantity = ar ? "٢٫٥" : "2.5";
    const zeroPrice = ar ? "٠٫٠٠" : "0.00";
    await quantity.fill(invalidQuantity);
    const requestsBeforeValidation = bodies.length;
    await calculate.press("Enter");
    await expect(quantity).toBeFocused();
    await expect(quantity).toHaveAttribute("aria-invalid", "true");
    const quantityError = ar ? "أدخل عددًا صحيحًا موجبًا." : "Enter a positive whole number.";
    await expect(dialog.locator("label").and(dialog.getByText(quantityName, { exact: true }))).toBeVisible();
    await expect(quantity).toHaveAccessibleName(quantityName);
    await expect(quantity).toHaveAccessibleDescription(quantityError);
    await expect(dialog.getByText(quantityError, { exact: true })).toBeVisible();
    await expect(quantity).toHaveValue(invalidQuantity);
    await expect(price).toHaveValue(zeroPrice);
    await expect(notes).toHaveValue("Local sample note");
    expect(bodies).toHaveLength(requestsBeforeValidation);
    await quantity.fill(ar ? "٨١" : "81");
    await calculate.press("Enter");
    const currency = ar ? "ر.س" : "SAR";
    await expect(dialog.getByRole("status").locator("bdi")).toHaveText(`243.00 ${currency}`);
    const standard = editor.getByRole("group", { name: ar ? "علبة تغليف قياسية" : "Standard packing box", exact: true });
    const wide = editor.getByRole("group", { name: ar ? "علبة تغليف عريضة" : "Wide packing box", exact: true });
    await expect(standard.getByText(`243.00 ${currency}`, { exact: true })).toBeVisible();
    await expect(wide.getByText(`0.00 ${currency}`, { exact: true })).toBeVisible();
    await expect(notes).toHaveValue("Local sample note");
    expect(bodies).toContainEqual(expect.objectContaining({
      edits: [{ lineId: "standard-box", quantity: 81 }, { lineId: "wide-box", unitPriceHalalas: 0 }],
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

for (const lang of ["ar", "en"] as const) {
  test(`connected Supplier quote demo in ${lang}`, async ({ page, context }, testInfo) => {
    test.skip(!journeyEnabled, "Requires the protected local Supplier journey.");
    const ar = lang === "ar";
    const errors: Error[] = [];
    page.on("pageerror", error => errors.push(error));
    await page.goto("/supplier/home?tab=home");
    const home = page.getByTestId("supplier-home");
    await expect(home).toBeVisible();
    if (await home.getAttribute("lang") !== lang) await page.getByTestId("language").click();
    await expect(home).toHaveAttribute("dir", ar ? "rtl" : "ltr");
    await page.screenshot({ path: testInfo.outputPath("supplier-home.png") });
    await home.getByTestId("quick-orders").click();
    await expect(page).toHaveURL(/tab=orders/);
    const orderRow = home.getByTestId("row-o1");
    await expect(orderRow).toBeVisible();
    await orderRow.press("Enter");
    const order = page.getByRole("dialog");
    await expect(order).toBeVisible();
    await order.getByTestId("drawer-close").press("Enter");
    await expect(orderRow).toBeFocused();
    await home.getByTestId("supplier-overview").click();
    const quoteTab = home.getByTestId("quick-quotes");
    await quoteTab.click();
    await expect(page).toHaveURL(/tab=quotes/);
    const search = home.getByRole("searchbox");
    const query = ar ? "علب تغليف مسطحة" : "Flat packing boxes";
    await search.fill(query);
    const row = home.getByTestId("row-quote-boxes");
    await expect(row).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath("supplier-quote-list.png") });
    await row.press("Enter");

    const lines = home.locator('[data-frame="S004"]');
    await expect(lines).toBeVisible();
    await expect(home.locator('[data-frame="S003"]')).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath("quote-lines.png") });
    const picker = lines.getByRole("button", { name: ar ? "إضافة منتج جديد" : "Add a product" });
    const pickerRequests: string[] = [];
    const recordRequest = (request: { method(): string; url(): string }) => {
      if (request.method() !== "GET" || new URL(request.url()).pathname.startsWith("/api/")) {
        pickerRequests.push(new URL(request.url()).pathname);
      }
    };
    page.on("request", recordRequest);
    await picker.press("Enter");
    const overlay = page.getByRole("dialog", { name: ar ? "إضافة منتج جديد" : "Add a product" });
    await expect(overlay).toHaveAttribute("dir", ar ? "rtl" : "ltr");
    const closePicker = overlay.getByTestId("drawer-close");
    await expect(closePicker).toBeFocused();
    const apply = overlay.getByRole("button", { name: ar ? "إضافة المنتجات المحددة" : "Add selected products" });
    const firstProduct = overlay.getByRole("button", { name: ar ? "علبة تغليف قياسية" : "Standard packing box" });
    const filter = overlay.getByRole("searchbox");
    const options = overlay.locator("button[aria-pressed]");
    await expect(options).toHaveCount(2);
    await expect(overlay.getByRole("button", { name: ar ? /التصنيفات/ : /Categories/ })).toBeDisabled();
    await expect(overlay.getByRole("button", { name: ar ? "إلغاء" : "Cancel", exact: true })).toBeDisabled();
    await expect(apply).toBeDisabled();
    for (const control of [closePicker, filter, firstProduct, apply]) {
      const box = await control.boundingBox();
      expect(box?.width).toBeGreaterThanOrEqual(44);
      expect(box?.height).toBeGreaterThanOrEqual(44);
    }
    const region = overlay.getByRole("region");
    expect(await region.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath("picker-open.png") });
    await filter.fill("No matching fictional item");
    await expect(options).toHaveCount(0);
    await expect(overlay.getByText(ar ? "لا توجد منتجات مطابقة." : "No matching products.")).toBeVisible();
    await expect(apply).toBeDisabled();
    await filter.fill(ar ? "قياسية" : "Standard");
    await expect(options).toHaveCount(1);
    await filter.press("Tab");
    await expect(firstProduct).toBeFocused();
    await firstProduct.press("Space");
    await expect(firstProduct).toHaveAttribute("aria-pressed", "true");
    expect(await firstProduct.evaluate(element => getComputedStyle(element).position)).toBe("absolute");
    expect(await firstProduct.evaluate(element => getComputedStyle(element.querySelector("svg")!).color)).toBe("rgb(255, 255, 255)");
    await filter.fill("No matching fictional item");
    await expect(apply).toBeEnabled();
    await filter.clear();
    await page.screenshot({ path: testInfo.outputPath("assigned-products.png") });
    await page.keyboard.press("Escape");
    await expect(picker).toBeFocused();
    await picker.press("Enter");
    await expect(apply).toBeDisabled();
    await firstProduct.click();
    await apply.click();
    await expect(picker).toBeFocused();
    await picker.press("Enter");
    await expect(overlay.locator('button[aria-pressed="true"]')).toHaveCount(1);
    await closePicker.click();
    await expect(picker).toBeFocused();
    expect(pickerRequests).toEqual([]);
    page.off("request", recordRequest);

    const next = lines.getByRole("button", { name: ar ? "التالي" : "Next", exact: true });
    await next.press("Enter");
    const terms = home.locator('[data-frame="S005"]');
    const delivery = terms.getByRole("textbox", { name: ar ? "شروط التسليم" : "Delivery terms" });
    const notes = terms.getByRole("textbox", { name: ar ? "ملاحظات" : "Notes" });
    await delivery.fill("Sample delivery");
    await notes.fill("Sample note");
    expect((await delivery.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    expect((await notes.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    await expect(terms.getByRole("button", { name: ar ? "إرسال العرض للتاجر" : "Send quote to merchant" })).toBeDisabled();
    await expect(terms.getByRole("button", { name: ar ? "حفظ كمسودة" : "Save as draft" })).toBeDisabled();
    await page.screenshot({ path: testInfo.outputPath("quote-terms.png") });
    const review = terms.getByRole("button", { name: ar ? "مراجعة عرض السعر" : "Review quote", exact: true });
    await review.press("Enter");
    await expect(page.getByRole("dialog")).toContainText(ar ? "لم يُحفظ العرض" : "hasn’t been saved or sent");
    await page.screenshot({ path: testInfo.outputPath("unsent-review.png") });
    await page.keyboard.press("Escape");
    await expect(review).toBeFocused();
    await terms.getByRole("button", { name: ar ? "العودة" : "Back", exact: true }).click();
    await expect(lines).toBeVisible();
    await next.click();
    await expect(delivery).toHaveValue("Sample delivery");
    await expect(notes).toHaveValue("Sample note");

    const close = home.getByRole("button", { name: ar ? "إغلاق المعاينة التجريبية" : "Close demo preview" });
    await close.click();
    await expect(row).toBeFocused();
    await expect(search).toHaveValue(query);
    await expect(page).toHaveURL(/tab=quotes/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(errors).toEqual([]);

    await context.clearCookies();
    const denied = page.waitForResponse(response => new URL(response.url()).pathname === previewPath);
    await row.press("Enter");
    expect((await denied).status()).toBe(403);
    await expect(lines).toHaveCount(0);
    await expect(close).toBeVisible();
  });
}
