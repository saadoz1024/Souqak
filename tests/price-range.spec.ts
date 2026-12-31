import { test, expect, type Page } from "@playwright/test";

async function openRange(page: Page) {
  const toggle = page.getByTestId("filter-switch");
  await expect(toggle).toBeAttached();
  if (
    (await toggle.isVisible()) &&
    (await toggle.getAttribute("aria-expanded")) === "false"
  )
    await toggle.press("Enter");
  await expect(page.locator("#price-min")).toBeVisible();
}

for (const lang of ["ar", "en"]) {
  test(
    "price rail, bounds, draft and keyboard " + lang,
    async ({ page }, info) => {
      const ar = lang === "ar";
      const min = page.locator("#price-min"),
        max = page.locator("#price-max");
      const slider = page.locator(".priceTrack").getByRole("slider");
      const chart = page.locator(".priceChart");
      const initial = "/?category=electronics";
      for (const width of info.project.name === "phone"
        ? [320, 390, 768, 1366]
        : [1366]) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto(initial);
        if ((await page.locator("html").getAttribute("lang")) !== lang)
          await page.getByTestId("language").click();
        await openRange(page);
        await expect(slider).toHaveCount(2);
        expect((await min.boundingBox())!.x).toBeLessThan(
          (await max.boundingBox())!.x,
        );
        const rail = page.locator(".priceLine");
        const tap = async (fraction: number) => {
          await rail.scrollIntoViewIfNeeded();
          const rect = (await rail.boundingBox())!;
          // Send the same whole CSS pixel to touch and mouse. At narrow
          // widths the requested fraction can fall between two pixels.
          const x = Math.round(rect.x + rect.width * fraction),
            y = Math.round(rect.y + rect.height / 2);
          const halalas =
            9900 + Math.round(((x - rect.x) / rect.width) * 380000);
          if (info.project.name === "phone") await page.touchscreen.tap(x, y);
          else await page.mouse.click(x, y);
          return (halalas / 100).toFixed(2);
        };
        await tap(0.5);
        await expect(min).not.toHaveValue("");
        expect(Math.abs(Number(await min.inputValue()) - 1999)).toBeLessThan(
          20,
        );
        await min.fill("");
        await max.fill(ar ? "٧٢٩" : "729");
        await expect(chart).toHaveAccessibleName(/99\.00.*729\.00/);
        await expect(chart).not.toHaveAccessibleName(/3,899\.00/);
        await expect(page.locator(".priceFacet [role=status]")).toContainText(
          "3",
        );
        await expect(page.getByTestId("product-link")).toHaveCount(6);
        await expect(slider.first()).toHaveAttribute("max", "729");
        const line = (await rail.boundingBox())!;
        for (const el of await slider.all()) {
          const thumb = (await el.boundingBox())!;
          expect(thumb.height).toBeGreaterThanOrEqual(44);
          expect(thumb.width).toBeGreaterThanOrEqual(44);
          expect(
            Math.abs(thumb.y + thumb.height / 2 - line.y - line.height / 2),
          ).toBeLessThan(1);
        }
        for (const amount of [ar ? "٣٬٨٩٩٫٠٠" : "3,899.00", "۳٬۸۹۹٫۰۰"]) {
          await max.fill(amount);
          await expect(max).toHaveValue(amount);
          await expect(slider.last()).toHaveValue("3899");
        }
        await slider.first().press("ArrowUp");
        await expect(min).toHaveValue("100.00");
        await slider.first().press("Shift+ArrowRight");
        await expect(min).toHaveValue("110.00");
        await slider.first().press("PageDown");
        await expect(min).toHaveValue("100.00");
        await slider.first().press("End");
        await expect(min).toHaveValue("3899.00");
        await slider.first().press("Home");
        await expect(min).toHaveValue("99.00");
        await min.fill("729");
        await max.fill("729");
        await expect(slider.last()).toHaveAttribute("min", "729");
        await expect(slider.first()).toHaveAttribute("max", "729");
        await expect(page.locator(".priceFacet [role=status]")).toContainText(
          "1",
        );
        const right = await tap(0.8);
        await expect(min).toHaveValue("729");
        await expect(max).toHaveValue(right);
        expect(Number(await max.inputValue())).toBeGreaterThan(729);
        await max.fill("729");
        const left = await tap(0.05);
        await expect(max).toHaveValue("729");
        await expect(min).toHaveValue(left);
        expect(Number(await min.inputValue())).toBeLessThan(729);
        await min.fill("730");
        await expect(page.locator("#price-error")).toHaveAttribute(
          "role",
          "alert",
        );
        await expect(min).toHaveAttribute("aria-describedby", "price-error");
        await expect(max).toHaveAttribute("aria-invalid", "true");
        await min.fill("500");
        await expect(page.locator("#price-error")).toHaveCount(0);
        await expect(slider).toHaveCount(2);
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth - innerWidth,
          ),
        ).toBeLessThanOrEqual(0);
      }
    },
  );

  test(
    "applied price recovery, empty and inclusive values " + lang,
    async ({ page }) => {
      await page.goto("/?category=electronics&min=730&max=729");
      if (lang === "en") await page.getByTestId("language").click();
      await openRange(page);
      const min = page.locator("#price-min"),
        max = page.locator("#price-max");
      const sliders = page.locator(".priceTrack").getByRole("slider");
      const submit = page.locator("aside form button.primary");
      const alert = page.locator("#price-error");
      await expect(alert).toBeVisible();
      await expect(alert).toHaveAttribute("role", "alert");
      await expect(alert).toContainText(
        lang === "ar" ? "يجب ألا يتجاوز" : "must not exceed",
      );
      for (const field of [min, max]) {
        await expect(field).toHaveAttribute("aria-describedby", "price-error");
        await expect(field).toHaveAttribute("aria-invalid", "true");
      }
      await min.fill("500");
      await expect(page.locator("#price-error")).toHaveCount(0);
      await expect(min).toHaveAttribute("aria-invalid", "false");
      await expect(sliders).toHaveCount(2);
      await expect(max).toHaveAttribute("aria-invalid", "false");
      await expect(min).not.toHaveAttribute("aria-describedby", "price-error");
      await expect(page.locator(".priceFacet [role=status]")).toContainText(
        lang === "ar" ? "طبّق الفلاتر" : "Apply filters",
      );
      await expect(page).toHaveURL(/min=730/);
      await expect(page.getByTestId("product-link")).toHaveCount(0);
      await min.fill("");
      await submit.press("Enter");
      await expect(page.getByTestId("product-link")).toHaveCount(3);
      await openRange(page);
      await min.fill("729");
      await submit.press("Enter");
      await expect(page.getByTestId("product-link")).toHaveCount(1);
      await openRange(page);
      await min.fill("");
      await max.fill("0");
      await submit.press("Enter");
      await expect(page.getByTestId("empty")).toBeVisible();
      await openRange(page);
      await expect(sliders.last()).toHaveValue("0");
      await expect(min).toHaveAttribute("placeholder", "0.00");
      await expect(sliders.first()).toHaveValue("0");
      await expect(page.locator(".priceChart")).toHaveCount(0);
      await page.locator("#clear-price").press("Enter");
      await expect(page.getByTestId("product-link")).toHaveCount(6);
      await expect(page).toHaveURL(/category=electronics/);
      await expect(page).not.toHaveURL(/max=/);
    },
  );
}

for (const lang of ["ar", "en"]) {
  const ar = lang === "ar";
  const invalidMinimums = [
    {
      kind: "below zero",
      value: ar ? "-١" : "-1",
      message: ar ? "بمنزلتين عشريتين كحد أقصى" : "at most two decimal places",
      maxInvalid: "false",
    },
    {
      kind: "with extra decimal places",
      value: ar ? "٧٢٩٫٠٠١" : "729.001",
      message: ar ? "بمنزلتين عشريتين كحد أقصى" : "at most two decimal places",
      maxInvalid: "false",
    },
    {
      kind: "above the maximum",
      value: ar ? "٧٣٠" : "730",
      message: ar ? "يجب ألا يتجاوز" : "must not exceed",
      maxInvalid: "true",
    },
  ];

  for (const invalid of invalidMinimums) {
    test(`typed minimum ${invalid.kind} can be corrected after Apply (${lang})`, async ({
      page,
    }) => {
      await page.goto("/?category=electronics&max=729&sort=price-asc");
      if ((await page.locator("html").getAttribute("lang")) !== lang)
        await page.getByTestId("language").click();
      await openRange(page);

      const min = page.locator("#price-min");
      const max = page.locator("#price-max");
      const alert = page.locator("#price-error");
      const products = page.getByTestId("product-link");
      const apply = page.locator("#filter-fields button.primary");
      const initialUrl = page.url();
      const priceUrl = (value: string) => {
        const params = new URL(initialUrl).searchParams;
        params.set("min", value);
        params.sort();
        return params.toString();
      };
      const hasPrices = (expected: string) => (url: URL) => {
        const params = new URLSearchParams(url.search);
        params.sort();
        return url.pathname === "/" && params.toString() === expected;
      };

      await expect(products).toHaveCount(3);
      await min.fill(invalid.value);
      await expect(alert).toContainText(invalid.message);
      await expect(page).toHaveURL(initialUrl);
      await expect(products).toHaveCount(3);

      await apply.press("Enter");
      const rejectedQuery = priceUrl(invalid.value);
      await expect(page).toHaveURL(hasPrices(rejectedQuery));
      await expect(alert).toBeVisible();
      await expect(alert).toHaveAttribute("role", "alert");
      await expect(alert).toContainText(invalid.message);
      await expect(min).toBeFocused();
      await expect(min).toHaveValue(invalid.value);
      await expect(min).toHaveAttribute("aria-invalid", "true");
      await expect(min).toHaveAttribute("aria-describedby", "price-error");
      await expect(max).toHaveValue("729");
      await expect(max).toHaveAttribute("aria-invalid", invalid.maxInvalid);
      await expect(products).toHaveCount(0);

      const corrected = ar ? "٧٢٩" : "729";
      await min.fill(corrected);
      await expect(alert).toHaveCount(0);
      for (const field of [min, max]) {
        await expect(field).toHaveAttribute("aria-invalid", "false");
        await expect(field).not.toHaveAttribute("aria-describedby", "price-error");
      }
      await expect(page).toHaveURL(hasPrices(rejectedQuery));
      await expect(products).toHaveCount(0);

      await apply.press("Enter");
      await expect(page).toHaveURL(hasPrices(priceUrl(corrected)));
      await expect(products).toHaveCount(1);
      await expect(products).toHaveAttribute("href", /[?&]product=airpods(?:&|$)/);
      await expect(alert).toHaveCount(0);
    });
  }
}
