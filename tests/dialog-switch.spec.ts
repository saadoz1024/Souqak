import { expect, test, type Page, type TestInfo } from "@playwright/test";

test.use({ reducedMotion: "reduce" });

async function openCartAfterSaved(page: Page, info: TestInfo, lang: string) {
  const ar = lang === "ar";
  const cart = page.getByTestId("cart");
  const saved = page.getByTestId("saved");
  const dialog = page.getByRole("dialog");
  await saved.press("Enter");
  await expect(dialog).toHaveAccessibleName(ar ? "المفضلة" : "Saved items");

  // Native close is queued. Hold only its delivery so even a slow test
  // runner exercises Escape → Enter before the first close handler runs.
  await dialog.evaluate((element) => {
    document.addEventListener(
      "close",
      (event) => {
        event.stopImmediatePropagation();
        element.addEventListener(
          "deliver-close",
          () => element.dispatchEvent(event),
          { once: true },
        );
        element.setAttribute("data-close-queued", "");
      },
      { capture: true, once: true },
    );
  });
  await page.keyboard.press("Escape");
  await cart.press("Enter");
  await expect(dialog).toHaveAttribute("data-close-queued", "");
  await dialog.evaluate(async (element) => {
    element.removeAttribute("data-close-queued");
    element.dispatchEvent(new Event("deliver-close"));
    await new Promise<void>((done) =>
      requestAnimationFrame(() => requestAnimationFrame(() => done())),
    );
  });
  await expect(cart).toHaveAttribute("data-count", "1");
  const title = ar ? "سلة التسوق" : "Shopping cart";
  await expect(dialog).toHaveAccessibleName(title, { timeout: 1500 });
  await expect(dialog.getByRole("heading", { name: title })).toBeVisible();
  await expect(
    dialog.getByTestId("cart-item").locator('a[href="?product=iphone"]'),
  ).toBeVisible();
  await expect(dialog.getByTestId("clear-device")).toBeVisible();
  await expect(dialog.locator(":focus")).toHaveCount(1);
  await page.screenshot({
    path: info.outputPath("cart-" + page.viewportSize()!.width + ".png"),
  });
  await page.keyboard.press("Escape");
  await expect(cart).toBeFocused();
  await expect(page.locator("main .feedback button")).toBeVisible();
}

for (const lang of ["ar", "en"]) {
  test(
    "a late Saved close cannot empty the reopened Cart " + lang,
    async ({ page }, info) => {
      await page.goto("/?product=iphone");
      if (lang === "en") await page.getByTestId("language").click();
      await page.getByTestId("add-cart").press("Enter");
      await expect(page.getByTestId("cart")).toHaveAttribute("data-count", "1");
      await openCartAfterSaved(page, info, lang);
      if (info.project.name === "phone") {
        await page.setViewportSize({ width: 683, height: 844 });
        await openCartAfterSaved(page, info, lang);
      }
    },
  );
}
