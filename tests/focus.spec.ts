import { test, expect, type Locator, type Page } from "@playwright/test";
async function stableFocus(button: Locator) {
  // Chrome can blur a newly disabled control after the render that changed its value.
  await button.evaluate(
    () =>
      new Promise<void>((done) =>
        requestAnimationFrame(() => requestAnimationFrame(() => done())),
      ),
  );
  await expect.soft(button).toBeFocused({ timeout: 700 });
}
async function open(page: Page, lang: string, count = 0) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  if (count)
    await page.addInitScript(
      (n) =>
        localStorage.setItem(
          "souqak.demo.v1",
          JSON.stringify({ items: { iphone: n }, saved: [] }),
        ),
      count,
    );
  await page.goto("/?product=iphone");
  if (lang === "en") await page.getByTestId("language").click();
  await expect(page.getByTestId("cart")).toHaveAttribute(
    "data-count",
    String(count),
  );
}
async function limit(stepper: Locator, upper: boolean, value: number) {
  const button = stepper.locator(
    upper ? "button:last-child" : "button:first-child",
  );
  await button.press("Enter");
  await expect(stepper.locator("b")).toHaveText(String(value));
  await expect(button).toBeDisabled();
  await stableFocus(button);
  await button.press("Space");
  await expect(stepper.locator("b")).toHaveText(String(value));
}
for (const lang of ["ar", "en"]) {
  test(
    "Undo returns focus to the invoking control " + lang,
    async ({ page }) => {
      await open(page, lang);
      const undo = page.locator("main .feedback button");
      for (const button of [
        page.getByTestId("add-cart"),
        page.locator(".gallery .save"),
      ]) {
        await button.press("Enter");
        await undo.press("Enter");
        await expect(undo).toHaveCount(0);
        await stableFocus(button);
      }
    },
  );
  test(
    "both quantity limits retain keyboard focus and block extra changes " +
      lang,
    async ({ page }) => {
      await open(page, lang, 97);
      const detail = page.locator("main .stepper");
      await limit(detail, true, 2);
      await limit(detail, false, 1);
      await page.getByTestId("add-cart").press("Enter");
      const cart = page.getByTestId("cart");
      await expect(cart).toHaveAttribute("data-count", "98");
      await cart.press("Enter");
      await limit(page.locator("dialog .stepper"), true, 99);
      await page.keyboard.press("Escape");
      await expect(cart).toBeFocused();
      await expect(page.getByTestId("add-cart")).toBeDisabled();
    },
  );
  test("minimum inside cart keeps focus " + lang, async ({ page }) => {
    await open(page, lang, 2);
    const cart = page.getByTestId("cart");
    await cart.press("Enter");
    await limit(page.locator("dialog .stepper"), false, 1);
    await expect(cart).toHaveAttribute("data-count", "1");
    await page.keyboard.press("Escape");
    await expect(cart).toBeFocused();
  });
  test(
    "adding the last available item keeps focus without a duplicate write " +
      lang,
    async ({ page }) => {
      await open(page, lang, 98);
      const add = page.getByTestId("add-cart");
      await add.press("Enter");
      await expect(add).toBeDisabled();
      await stableFocus(add);
      await expect(
        page.locator(
          "main .stepper button:disabled,main .stepper button[aria-disabled=true]",
        ),
      ).toHaveCount(2);
      await add.press("Space");
      await expect(page.getByTestId("cart")).toHaveAttribute(
        "data-count",
        "99",
      );
      await page.locator("main .feedback button").press("Enter");
      await expect(page.getByTestId("cart")).toHaveAttribute(
        "data-count",
        "98",
      );
      await stableFocus(add);
    },
  );
}
