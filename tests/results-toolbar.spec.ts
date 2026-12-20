import { expect, test } from "@playwright/test";

for (const width of [680, 681]) {
  for (const locale of ["ar", "en"]) {
    test(`Results view targets stay in place at ${width}px in ${locale}`, async ({
      page,
    }, testInfo) => {
      test.skip(testInfo.project.name !== "desktop", "Uses a fixed desktop viewport.");
      await page.setViewportSize({ width, height: 900 });
      const origin = testInfo.project.use.baseURL!;
      await page.context().addCookies([{ name: "souqak-lang", value: locale, url: origin }]);

      const toolbar = page.locator(".results .sort");
      const switchButtons = toolbar.getByRole("group").getByRole("button");
      const geometry = async () => ({
        toolbar: await toolbar.boundingBox(),
        targets: await switchButtons.evaluateAll((buttons) =>
          buttons.map((button) => {
            const { x, y, width, height } = button.getBoundingClientRect();
            return { x, y, width, height };
          }),
        ),
      });

      // Pause enhancement until the server-rendered controls have been measured.
      let resumeScripts!: () => void;
      const scriptsReady = new Promise<void>((resolve) => { resumeScripts = resolve; });
      await page.route("**/*.js", async (route) => {
        await scriptsReady;
        await route.continue();
      });

      await page.goto("/?min=99.00&category=electronics&sort=price-asc", { waitUntil: "commit" });
      let native;
      try {
        await expect(toolbar.locator("select#sort-products")).toBeVisible();
        await expect(toolbar).toHaveCSS("display", "flex");
        await page.evaluate(() => document.fonts.ready.then(() => true));
        await expect(switchButtons).toHaveCount(2);
        native = await geometry();
      } finally {
        resumeScripts();
      }

      await expect(toolbar.locator('button#sort-products[role="combobox"]')).toBeVisible();
      const enhanced = await geometry();
      expect(native.toolbar?.height).toBe(width === 680 ? 106 : 52);
      expect(enhanced.toolbar?.height).toBe(native.toolbar?.height);
      for (const target of enhanced.targets) {
        expect(target.width).toBeGreaterThanOrEqual(44);
        expect(target.height).toBeGreaterThanOrEqual(44);
      }

      const product = page.locator("#item-iphone");
      await product.focus();
      await product.evaluate((element) => element.scrollIntoView({ block: "center" }));
      const scrollBefore = await page.evaluate(() => scrollY);
      const beforeBack = await geometry();
      await page.keyboard.press("Enter");
      await expect(page.getByTestId("product-title")).toBeVisible();
      await page.goBack();
      await expect(product).toBeFocused();
      await expect(toolbar.locator('button#sort-products[role="combobox"]')).toBeVisible();
      const back = await geometry();

      await testInfo.attach("view-target-rectangles", {
        body: JSON.stringify({ native, enhanced, beforeBack, back }, null, 2),
        contentType: "application/json",
      });
      expect(back.targets).toEqual(beforeBack.targets);
      expect(Math.abs(await page.evaluate(() => scrollY) - scrollBefore)).toBeLessThan(3);
      expect(enhanced.targets).toEqual(native.targets);
    });
  }
}