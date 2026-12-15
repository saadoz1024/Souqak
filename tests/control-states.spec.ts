import { expect, test, type Locator } from "@playwright/test";

async function checkSize(control: Locator) {
  await expect(control).toBeVisible();
  const size = await control.evaluate((el) => {
    const box = el.getBoundingClientRect();
    return {
      width: box.width,
      height: box.height,
      overflow: el.scrollWidth - el.clientWidth,
    };
  });
  expect(size.width).toBeGreaterThanOrEqual(44);
  expect(size.height).toBeGreaterThanOrEqual(44);
  expect(size.overflow).toBeLessThanOrEqual(1);
}

const background = (control: Locator) =>
  control.evaluate((el) => getComputedStyle(el).backgroundColor);

for (const lang of ["ar", "en"]) {
  test(`storefront control states and long labels in ${lang}`, async ({ page }, info) => {
    const phone = info.project.name === "phone";
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/?product=iphone");
    if (lang === "en") await page.getByTestId("language").click();
    await expect(page.locator("html")).toHaveAttribute("dir", lang === "ar" ? "rtl" : "ltr");
    await page.evaluate(() => document.fonts.ready);

    const add = page.getByTestId("add-cart");
    const save = page.locator(".gallery .save");
    const enlarge = page.getByTestId("enlarge");
    const minus = page.locator(".info .stepper button").first();
    const plus = page.locator(".info .stepper button").last();
    await expect(minus).toHaveJSProperty("disabled", true);
    await expect(minus).toHaveCSS("opacity", "1");
    const disabled = await background(minus);
    expect(disabled).not.toBe(await background(plus));
    await plus.press("Enter");
    await minus.press("Enter");
    await expect(minus).toHaveAttribute("aria-disabled", "true");
    await expect(minus).toBeFocused();
    await expect(minus).toHaveCSS("background-color", disabled);
    await expect(minus).toHaveCSS("opacity", "1");
    await expect(minus).toHaveCSS("outline-style", "solid");
    await minus.press("Enter");
    await expect(page.locator(".info .stepper b")).toHaveText("1");

    await save.press("Tab");
    await expect(enlarge).toBeFocused();
    await expect(enlarge).toHaveCSS("outline-style", "solid");
    const unsaved = await background(save);
    await save.press("Enter");
    await expect(save).toHaveAttribute("aria-pressed", "true");
    expect(await background(save)).not.toBe(unsaved);
    await expect(add).toHaveCSS("transition-duration", "0s");

    if (await page.evaluate(() => matchMedia("(hover: hover) and (pointer: fine)").matches)) {
      await page.mouse.move(0, 0);
      const resting = await background(add);
      await add.hover();
      const hover = await background(add);
      expect(hover).not.toBe(resting);
      await page.mouse.down();
      try {
        expect(await background(add)).not.toBe(hover);
      } finally {
        await page.mouse.move(0, 0);
        await page.mouse.up();
      }
    }

    await add.press("Enter");
    await expect(page.getByTestId("cart")).toHaveAttribute("data-count", "1");
    const longLabel = (lang === "ar" ? "منتج" : "Item").repeat(9);
    await add.evaluate((button, label) => button.append(label), longLabel);
    for (const width of phone ? [320, 390] : [768, 1366]) {
      await page.setViewportSize({ width, height: 900 });
      for (const control of [add, save, enlarge, minus, plus]) await checkSize(control);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth))
        .toBeLessThanOrEqual(1);
    }

    await page.getByTestId("cart").click();
    const dialog = page.getByRole("dialog");
    await checkSize(dialog.getByTestId("clear-device"));
    await expect(dialog.locator(".primary:disabled")).toHaveCSS("opacity", "1");
    await page.keyboard.press("Escape");

    await page.goto("/");
    const outline = page.locator(".sectionHeading .outline").first();
    await outline.evaluate((link, label) => link.append(label), longLabel);
    for (const width of phone ? [320, 390] : [768, 1366]) {
      await page.setViewportSize({ width, height: 900 });
      await checkSize(outline);
      await checkSize(page.locator(".hero .explore"));
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth))
        .toBeLessThanOrEqual(1);
    }
  });
}
