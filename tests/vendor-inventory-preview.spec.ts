import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

for (const lang of ["ar", "en"] as const) {
  test(
    "stock editor loads, checks saves and hides denied data " + lang,
    async ({ page }, info) => {
      const url = "/vendor/inventory?lang=" + lang;
      if (process.env.SOUQAK_LOCAL_INVENTORY !== "1") {
        expect((await page.goto(url))?.status()).toBe(404);
        return;
      }

      const ar = lang === "ar";
      const productName = { ar: "كوب تجريبي", en: "Sample mug" };
      let stock: {
        productName: typeof productName;
        onHand: number | null;
        revision: string;
      } = {
        productName,
        onHand: 12,
        revision: "1",
      };
      let readStatus = 200;
      let reply = 409;
      let writes = 0;
      let releaseRead!: () => void;
      const firstRead = new Promise<void>((resolve) => {
        releaseRead = resolve;
      });
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.route("**/api/vendor/inventory", async (route) => {
        if (route.request().method() === "GET") {
          await firstRead;
          await route.fulfill({
            status: readStatus,
            json: readStatus === 200 ? stock : {},
          });
          return;
        }
        writes++;
        expect(route.request().headers()["x-session-instance"]).toBeTruthy();
        const { expectedRevision, onHand } = route.request().postDataJSON();
        expect(expectedRevision).toBe(stock.revision);
        expect(onHand).toBe(0);
        if (reply === 409) stock = { ...stock, onHand: 7, revision: "2" };
        if (reply === 201) stock = { ...stock, onHand, revision: "3" };
        // The initial 200 deliberately repeats the old revision and quantity.
        await route.fulfill({ status: reply, json: stock });
      });

      await page.goto(url);
      await expect(page.getByRole("status")).toHaveText(
        ar ? "جارٍ تحميل المخزون…" : "Loading inventory…",
      );
      await expect(page.locator("html")).toHaveAttribute(
        "dir",
        ar ? "rtl" : "ltr",
      );
      releaseRead();
      await expect(
        page.getByRole("heading", { name: productName[lang] }),
      ).toBeVisible();
      const edit = page.getByRole("button", {
        name: ar ? "تعديل الكمية" : "Edit quantity",
      });
      await edit.focus();
      await page.keyboard.press("Enter");
      const quantity = page.getByLabel(ar ? "الكمية الجديدة" : "New quantity");
      await expect(quantity).toBeFocused();
      await quantity.fill("-1");
      await page.keyboard.press("Enter");
      await expect(quantity).toHaveAttribute("aria-invalid", "true");
      expect(writes).toBe(0);

      const zero = ar ? "٠" : "0";
      await quantity.fill(zero);
      await page.keyboard.press("Enter");
      const refresh = page.getByRole("button", {
        name: ar ? "تحديث الكمية الحالية" : "Refresh current quantity",
      });
      await expect(refresh).toBeFocused();
      await expect(quantity).toHaveValue(zero);
      await page.keyboard.press("Enter");
      await expect(quantity).toBeFocused();

      reply = 200;
      await page.keyboard.press("Enter");
      await expect(refresh).toBeFocused();
      await expect(quantity).toHaveValue(zero);
      await page.keyboard.press("Enter");
      await expect(quantity).toBeFocused();

      await page.evaluate(() => document.fonts.ready);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(info.project.use.viewport!.width);
      const controls = await page.getByRole("button").all();
      for (const control of controls) {
        const box = await control.boundingBox();
        expect(box?.height).toBeGreaterThanOrEqual(44);
        expect(box?.width).toBeGreaterThanOrEqual(44);
      }
      expect(
        (await new AxeBuilder({ page }).analyze()).violations.map(
          (item) => item.id,
        ),
      ).toEqual([]);
      await page.screenshot({
        path: info.outputPath("quantity-editor.png"),
        fullPage: true,
      });

      reply = 201;
      await page.keyboard.press("Enter");
      await expect(page.getByRole("status")).toHaveText(
        ar ? "حُفظت الكمية." : "Quantity saved.",
      );
      await expect(edit).toBeFocused();
      await page.reload();
      await expect(page.locator("dd")).toHaveText(zero);
      await edit.click();
      reply = 403;
      await page.keyboard.press("Enter");
      await expect(
        page.getByRole("heading", { name: productName[lang] }),
      ).toHaveCount(0);
      await expect(quantity).toHaveCount(0);
      const reopen = page.getByRole("button", {
        name: ar ? "فتح المخزون مجددًا" : "Reopen inventory",
      });
      await expect(reopen).toBeFocused();
      readStatus = 503;
      await page.keyboard.press("Enter");
      await expect(page.getByRole("status")).toHaveText(
        ar ? "المخزون غير متاح الآن." : "Inventory is unavailable right now.",
      );
      readStatus = 200;
      stock = { ...stock, onHand: null, revision: "0" };
      await reopen.click();
      await expect(page.locator("dd")).toHaveText(
        ar ? "الكمية غير محددة" : "Quantity unknown",
      );
      await expect(edit).toBeFocused();
      expect(writes).toBe(4);
      expect(errors).toEqual([]);
    },
  );
}
