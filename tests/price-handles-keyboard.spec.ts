import { expect, test } from "@playwright/test";

for (const lang of ["ar", "en"] as const) {
  test(
    "price handles keep their keyboard order and bounds " + lang,
    async ({ page }) => {
      const ar = lang === "ar";
      await page.goto("/?category=electronics&min=728.50&max=729.25");
      const html = page.locator("html");
      if ((await html.getAttribute("lang")) !== lang)
        await page.getByTestId("language").click();
      await expect(html).toHaveAttribute("lang", lang);

      const toggle = page.getByTestId("filter-switch");
      await expect(toggle).toBeAttached();
      if (
        (await toggle.isVisible()) &&
        (await toggle.getAttribute("aria-expanded")) === "false"
      )
        await toggle.press("Enter");

      const range = page.getByRole("group", {
        name: ar ? "نطاق السعر (ر.س)" : "Price range (SAR)",
        exact: true,
      });
      const minimum = range.getByRole("slider", {
        name: ar ? "الحد الأدنى للسعر" : "Minimum price",
        exact: true,
      });
      const maximum = range.getByRole("slider", {
        name: ar ? "الحد الأعلى للسعر" : "Maximum price",
        exact: true,
      });
      const minField = range.getByRole("textbox", {
        name: ar ? "الحد الأدنى" : "Minimum",
        exact: true,
      });
      const maxField = range.getByRole("textbox", {
        name: ar ? "الحد الأعلى" : "Maximum",
        exact: true,
      });
      await expect(minimum).toHaveAttribute("min", "99");
      await expect(minimum).toHaveAttribute("max", "729.25");
      await expect(maximum).toHaveAttribute("min", "728.5");
      await expect(maximum).toHaveAttribute("max", "3899");
      const currency = ar ? "ر.س" : "SAR";
      await expect(minimum).toHaveAttribute(
        "aria-valuetext",
        `728.50 ${currency}`,
      );
      await expect(maximum).toHaveAttribute(
        "aria-valuetext",
        `729.25 ${currency}`,
      );
      await expect(minimum).toHaveAttribute("aria-controls", "price-min");
      await expect(maximum).toHaveAttribute("aria-controls", "price-max");

      await minField.focus();
      await page.keyboard.press("Shift+Tab");
      await expect(maximum).toBeFocused();
      await page.keyboard.press("Shift+Tab");
      await expect(minimum).toBeFocused();

      // The two bounds are less than one arrow step apart.
      await page.keyboard.press("ArrowRight");
      await expect(minField).toHaveValue("729.25");
      await page.keyboard.press("PageUp");
      await expect(minimum).toBeFocused();
      await expect(minField).toHaveValue("729.25");
      await expect(maxField).toHaveValue("729.25");
      await expect(minimum).toHaveAttribute(
        "aria-valuetext",
        `729.25 ${currency}`,
      );
      await expect(maximum).toHaveAttribute("min", "729.25");

      await page.keyboard.press("Tab");
      await expect(maximum).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(minField).toBeFocused();
      await page.keyboard.press("Shift+Tab");
      await expect(maximum).toBeFocused();
      await page.keyboard.press("Shift+Tab");
      await expect(minimum).toBeFocused();

      // Reopen the range, then clamp the maximum against the new minimum.
      await page.keyboard.press("ArrowLeft");
      await expect(minField).toHaveValue("728.25");
      await page.keyboard.press("Tab");
      await expect(maximum).toBeFocused();
      await page.keyboard.press("PageDown");
      await expect(maxField).toHaveValue("728.25");
      await page.keyboard.press("ArrowLeft");
      await expect(maximum).toBeFocused();
      await expect(minField).toHaveValue("728.25");
      await expect(maxField).toHaveValue("728.25");
      await expect(maximum).toHaveAttribute(
        "aria-valuetext",
        `728.25 ${currency}`,
      );
      await expect(minimum).toHaveAttribute("max", "728.25");
    },
  );

  test("price handles keep their physical order and separate by drag " + lang, async ({
    page,
  }, info) => {
    await page.goto("/?category=electronics&min=900&max=2900");
    const html = page.locator("html");
    if ((await html.getAttribute("lang")) !== lang)
      await page.getByTestId("language").click();
    await expect(html).toHaveAttribute("lang", lang);

    const toggle = page.getByTestId("filter-switch");
    await expect(toggle).toBeAttached();
    if (
      (await toggle.isVisible()) &&
      (await toggle.getAttribute("aria-expanded")) === "false"
    )
      await toggle.press("Enter");

    const line = page.locator(".priceLine");
    const minimum = line.getByRole("slider", {
      name: lang === "ar" ? "الحد الأدنى للسعر" : "Minimum price",
    });
    const maximum = line.getByRole("slider", {
      name: lang === "ar" ? "الحد الأعلى للسعر" : "Maximum price",
    });
    const minField = page.locator("#price-min");
    const maxField = page.locator("#price-max");
    await expect(minimum).toHaveValue("900");
    await expect(maximum).toHaveValue("2900");
    expect((await minimum.boundingBox())!.x).toBeLessThan(
      (await maximum.boundingBox())!.x,
    );

    const touch =
      info.project.name === "phone"
        ? await page.context().newCDPSession(page)
        : undefined;
    try {
      for (const side of ["left", "right"] as const) {
        await minField.fill("1999");
        await maxField.fill("1999");
        await expect(minimum).toHaveValue("1999");
        await expect(maximum).toHaveValue("1999");
        await line.scrollIntoViewIfNeeded();
        const rail = (await line.boundingBox())!;
        const x = Math.round(rail.x + rail.width / 2);
        const y = Math.round(rail.y + rail.height / 2);
        const endX = Math.round(
          rail.x + rail.width * (side === "left" ? 0.2 : 0.8),
        );
        // Move outside the rail vertically while the pointer is still held.
        const endY = y + 30;
        if (touch) {
          await touch.send("Input.dispatchTouchEvent", {
            type: "touchStart",
            touchPoints: [{ x, y }],
          });
          await touch.send("Input.dispatchTouchEvent", {
            type: "touchMove",
            touchPoints: [{ x: endX, y: endY }],
          });
        } else {
          await page.mouse.move(x, y);
          await page.mouse.down();
          await page.mouse.move(endX, endY, { steps: 4 });
        }

        const moved = side === "left" ? minField : maxField;
        const fixed = side === "left" ? maxField : minField;
        const handle = side === "left" ? minimum : maximum;
        const price = (
          (9900 + Math.round(((endX - rail.x) / rail.width) * 380000)) / 100
        ).toFixed(2);
        await expect(moved).toHaveValue(price);
        await expect(fixed).toHaveValue("1999");
        await expect(handle).toBeFocused();

        if (touch) {
          await touch.send("Input.dispatchTouchEvent", {
            type: "touchEnd",
            touchPoints: [],
          });
        } else {
          await page.mouse.up();
        }
        await expect(moved).toHaveValue(price);
        await expect(fixed).toHaveValue("1999");
      }
    } finally {
      await touch?.detach();
    }
  });
}
