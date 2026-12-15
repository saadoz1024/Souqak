import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

for (const lang of ["ar", "en"] as const) {
  const ar = lang === "ar";
  const labels = {
    dialog: ar ? "صورة المنتج" : "Product image",
    close: ar ? "إغلاق" : "Close",
    zoom: ar ? "تكبير" : "Zoom in",
    reset: ar ? "إعادة ضبط التكبير" : "Reset zoom",
    preview: ar ? "معاينة صورة المنتج" : "Product image preview",
    missing: ar ? "صورة المنتج غير متاحة" : "Product image unavailable",
  };

  test.describe(lang, () => {
    test.use({
      storageState: async ({ baseURL }, use) => {
        await use({
          origins: [],
          cookies: [
            {
              name: "souqak-lang",
              value: lang,
              domain: new URL(baseURL!).hostname,
              path: "/",
              expires: -1,
              httpOnly: false,
              secure: false,
              sameSite: "Lax",
            },
          ],
        });
      },
    });

    test("keyboard zoom, pan, reset and focus return preserve the listing", async ({
      page,
      isMobile,
    }, info) => {
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      page.on("console", (message) => {
        if (message.type() === "error") errors.push(message.text());
      });
      await page.goto("/?category=electronics");
      const link = page
        .locator('[data-testid="product-link"][href*="product=iphone"]')
        .first();
      await link.click();
      const url = page.url();
      const historyLength = await page.evaluate(() => history.length);
      const trigger = page.getByTestId("enlarge");
      const basket = page.getByTestId("cart");
      const price = page.locator(".detail").getByTestId("product-price");
      const originalPrice = await price.getAttribute("data-halalas");
      await page.getByTestId("add-cart").click();
      await expect(basket).toHaveAttribute("data-count", "1");

      await trigger.focus();
      await page.keyboard.press("Enter");
      const dialog = page.getByRole("dialog", { name: labels.dialog });
      const close = dialog.getByRole("button", { name: labels.close });
      const zoom = dialog.getByRole("button", {
        name: labels.zoom,
        exact: true,
      });
      const reset = dialog.getByRole("button", { name: labels.reset });
      const preview = dialog.getByRole("region", { name: labels.preview });
      await expect(close).toBeFocused();
      await expect(dialog).toHaveCSS("direction", ar ? "rtl" : "ltr");
      await expect(dialog.getByRole("img")).toHaveAttribute(
        "src",
        "/design/iphone.webp",
      );
      await page.keyboard.press("Tab");
      await expect(zoom).toBeFocused({ timeout: 2500 });
      await page.screenshot({ path: info.outputPath("image-fit.png") });
      await page.keyboard.press("Space");
      await expect(reset).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(preview).toBeFocused();
      const top = () => preview.evaluate((element) => element.scrollTop);
      const left = () =>
        preview.evaluate((element) => Math.abs(element.scrollLeft));
      const initialTop = await top();
      const initialLeft = await left();
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press(ar ? "ArrowLeft" : "ArrowRight");
      await expect.poll(top).toBeGreaterThan(initialTop);
      await expect.poll(left).toBeGreaterThan(initialLeft);
      await expect(preview).toHaveCSS("touch-action", "auto");
      await page.screenshot({ path: info.outputPath("image-zoom.png") });
      expect(
        (await new AxeBuilder({ page }).analyze()).violations.map(
          (item) => item.id,
        ),
      ).toEqual([]);

      await page.keyboard.press("Shift+Tab");
      await page.keyboard.press("Enter");
      await expect(zoom).toBeFocused();
      await expect.poll(top).toBe(0);
      await expect.poll(left).toBe(0);
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
      await expect(trigger).toBeFocused();
      await expect(price).toHaveAttribute("data-halalas", originalPrice!);
      await expect(basket).toHaveAttribute("data-count", "1");
      expect(page.url()).toBe(url);
      expect(await page.evaluate(() => history.length)).toBe(historyLength);

      if (isMobile) {
        await trigger.tap();
        await zoom.tap();
        const touchStart = await top();
        const box = (await preview.boundingBox())!;
        const client = await page.context().newCDPSession(page);
        const x = Math.round(box.x + box.width / 2);
        const y = Math.round(box.y + box.height * 0.75);
        await client.send("Input.dispatchTouchEvent", {
          type: "touchStart",
          touchPoints: [{ x, y }],
        });
        for (const distance of [25, 60, 110]) {
          await client.send("Input.dispatchTouchEvent", {
            type: "touchMove",
            touchPoints: [{ x, y: y - distance }],
          });
        }
        await client.send("Input.dispatchTouchEvent", {
          type: "touchEnd",
          touchPoints: [],
        });
        await expect.poll(top).toBeGreaterThan(touchStart);
        await close.tap();
        await expect(dialog).toBeHidden();
        await expect(trigger).toBeFocused();

        await page.setViewportSize({ width: 320, height: 640 });
        await trigger.tap();
        await expect(zoom).toBeVisible();
        await zoom.tap();
        const viewport = page.viewportSize()!;
        for (const control of [close, reset]) {
          const button = (await control.boundingBox())!;
          expect(button.width).toBeGreaterThanOrEqual(44);
          expect(button.height).toBeGreaterThanOrEqual(44);
          expect(button.x).toBeGreaterThanOrEqual(0);
          expect(button.x + button.width).toBeLessThanOrEqual(viewport.width);
          expect(button.y + button.height).toBeLessThanOrEqual(viewport.height);
        }
        await expect
          .poll(() =>
            dialog.evaluate(
              (element) => element.scrollWidth - element.clientWidth,
            ),
          )
          .toBe(0);
        await page.screenshot({ path: info.outputPath("image-320.png") });
        await close.tap();
        await expect(trigger).toBeFocused();
      }

      await page.goBack();
      await expect(page).toHaveURL(/\?category=electronics$/);
      expect(errors).toEqual([]);
    });

    test("Close handles a valid touch without a compatibility click", async ({
      page,
      isMobile,
    }) => {
      test.skip(!isMobile);
      await page.goto("/?product=iphone");
      const trigger = page.getByTestId("enlarge");
      const dialog = page.getByRole("dialog", { name: labels.dialog });
      const close = dialog.getByRole("button", { name: labels.close });
      await trigger.tap();
      await expect(close).toBeFocused();

      const client = await page.context().newCDPSession(page);
      const rect = (await close.boundingBox())!;
      const center = {
        x: rect.x + rect.width / 2,
        y: rect.y + rect.height / 2,
        id: 0,
      };
      const edge = { ...center, x: rect.x + 2 };
      await client.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [edge],
      });
      await client.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ ...edge, x: edge.x - 4 }],
      });
      await client.send("Input.dispatchTouchEvent", {
        type: "touchEnd",
        touchPoints: [],
      });
      await expect(dialog).toBeVisible();

      await client.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [center],
      });
      await client.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ ...center, x: center.x + 15 }],
      });
      await client.send("Input.dispatchTouchEvent", {
        type: "touchEnd",
        touchPoints: [],
      });
      await expect(dialog).toBeVisible();

      await client.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [center],
      });
      await client.send("Input.dispatchTouchEvent", {
        type: "touchCancel",
        touchPoints: [],
      });
      await expect(dialog).toBeVisible();

      await client.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [center],
      });
      await client.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [center, { ...center, y: center.y + 100, id: 1 }],
      });
      await client.send("Input.dispatchTouchEvent", {
        type: "touchEnd",
        touchPoints: [],
      });
      await expect(dialog).toBeVisible();

      const clickListeners = await close.evaluateHandle((button) => {
        const controller = new AbortController();
        const { signal } = controller;
        button.addEventListener(
          "click",
          (event) => event.stopImmediatePropagation(),
          { capture: true, signal },
        );
        document.addEventListener(
          "click",
          () => {
            document.documentElement.dataset.touchClick = "true";
          },
          { capture: true, once: true, signal },
        );
        return controller;
      });
      await close.tap();
      await expect(dialog).toBeHidden({ timeout: 1500 });
      await expect(trigger).toBeFocused();
      expect(
        await page.locator("html").getAttribute("data-touch-click"),
      ).toBeNull();
      await clickListeners.evaluate((controller) => controller.abort());
      await clickListeners.dispose();

      await trigger.press("Enter");
      await expect(close).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(dialog).toBeHidden();
      await expect(trigger).toBeFocused();

      await trigger.click();
      await close.click();
      await expect(dialog).toBeHidden();
      await expect(trigger).toBeFocused();
    });

    test("unavailable images and products have no enlarge action", async ({
      page,
    }) => {
      await page.route("**/design/iphone.webp", (route) => route.abort());
      await page.goto("/?product=iphone");
      await expect(page.getByTestId("product-title")).toBeVisible();
      await expect(page.getByText(labels.missing, { exact: true })).toBeVisible(
        { timeout: 2500 },
      );
      await expect(page.getByTestId("enlarge")).toHaveCount(0);
      await expect(page.getByTestId("add-cart")).toBeEnabled();

      for (const slug of ["draft-demo", "inactive-demo", "absent-demo"]) {
        await page.goto(`/?product=${slug}`);
        await expect(page.getByTestId("unavailable")).toBeVisible();
        await expect(page.getByTestId("enlarge")).toHaveCount(0);
        await expect(page.getByRole("dialog")).toHaveCount(0);
      }
    });
  });
}
