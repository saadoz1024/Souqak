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
}
