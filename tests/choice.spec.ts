import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test.use({ reducedMotion: "reduce", hasTouch: true });
for (const lang of ["ar", "en"]) {
  const ar = lang === "ar";
  test(
    "sort preview, cancel, typeahead and history " + lang,
    async ({ page }) => {
      await page.goto("/?category=electronics&min=99.00");
      if (!ar) await page.getByTestId("language").click();
      const native = page.getByTestId("sort");
      const sort = page.getByRole("combobox", {
        name: ar ? "ترتيب حسب" : "Sort by",
      });
      await expect(native).toBeHidden();
      await expect(sort).toHaveId("sort-products");
      const menu = page.getByRole("listbox").filter({
        has: page.getByRole("option", { name: ar ? "الأهمية" : "Relevance" }),
      });
      await sort.press("Enter");
      await expect(menu.getByRole("option", { selected: true })).toHaveText(
        ar ? "الأهمية" : "Relevance",
      );
      await sort.press("End");
      await expect(native).toHaveValue("");
      await sort.press("Escape");
      await expect(menu).toHaveCount(0);
      await expect(sort).toBeFocused();
      await sort.press("ArrowDown");
      await expect(native).toHaveValue("price-asc");
      await expect(sort).toBeFocused();
      await sort.press("Space");
      await sort.press("Home");
      await sort.press("Enter");
      await expect(native).toHaveValue("");
      await sort.press("Enter");
      if (ar) {
        for (const key of "أعلى") await sort.dispatchEvent("keydown", { key });
      } else await page.keyboard.press("L");
      await sort.press("Enter");
      await expect(native).toHaveValue(ar ? "rating" : "price-asc");
      await expect(page).toHaveURL(/category=electronics&min=99.00/);
      await sort.press("Enter");
      await sort.press("Home");
      await sort.press("Tab");
      await expect(menu).toHaveCount(0);
      await expect(sort).not.toBeFocused();
      await expect(native).toHaveValue(ar ? "rating" : "price-asc");
      await page.goBack();
      await expect(native).toHaveValue("");
    },
  );
  test(
    "search category touch, list scrolling, dismissal and submit " + lang,
    async ({ page }) => {
      await page.goto("/");
      if (!ar) await page.getByTestId("language").click();
      const form = page.getByRole("search");
      const trigger = form.getByRole("combobox", {
        name: ar ? "فئة البحث" : "Search category",
      });
      for (const width of [320, 390, 768, 1366]) {
        await page.setViewportSize({ width, height: 560 });
        await trigger.tap();
        const menu = page.getByRole("listbox");
        await expect(menu).toBeVisible();
        await expect(menu).toHaveCSS("direction", ar ? "rtl" : "ltr");
        const box = (await menu.boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(width);
        expect(box.y + box.height).toBeLessThanOrEqual(560);
        expect((await trigger.boundingBox())!.height).toBeGreaterThanOrEqual(
          44,
        );
        const last = menu.getByRole("option").last();
        await trigger.press("End");
        await expect(last).toBeInViewport({ ratio: 0.95 });
        expect((await last.boundingBox())!.height).toBeGreaterThanOrEqual(44);
        // Use the viewport gutter. On phones the list may cover the query.
        await page.touchscreen.tap(2, 2);
        await expect(menu).toHaveCount(0);
      }
      await trigger.tap();
      const menu = page.getByRole("listbox");
      expect(
        (await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id),
      ).toEqual([]);
      const target = form.locator('option[value="electronics"]');
      await menu
        .getByRole("option", {
          name: (await target.textContent()) || "",
          exact: true,
        })
        .tap();
      await expect(trigger).toBeFocused();
      await expect(form.locator("select")).toHaveValue("electronics");
      await page.getByTestId("search").press("Enter");
      await expect(page).toHaveURL(/category=electronics/);
    },
  );
  test(
    "unavailable store retains its label and skips disabled values " + lang,
    async ({ page }) => {
      await page.goto("/?store=missing-demo-store");
      if (!ar) await page.getByTestId("language").click();
      const trigger = page
        .locator("aside")
        .getByRole("combobox", { name: ar ? "المتجر" : "Store", exact: true });
      await expect(trigger).toHaveAttribute("aria-invalid", "true");
      await trigger.click();
      const menu = page
        .locator("[role=listbox]")
        .filter({ has: page.locator("[role=option][aria-disabled=true]") });
      await expect(menu.getByRole("option").first()).toHaveAttribute(
        "aria-disabled",
        "true",
      );
      await trigger.press("Home");
      await trigger.press("Enter");
      await expect(page.locator("aside select[name=store]")).toHaveValue("");
      await page.locator("aside form button.primary").click();
      await expect(page).not.toHaveURL(/store=/);
    },
  );
}
