import { expect, test } from "@playwright/test";

for (const lang of ["ar", "en"]) {
  test("home collections and featured phone " + lang, async ({ page }, info) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    if (lang === "en") await page.getByTestId("language").click();
    const rtl = lang === "ar";
    await expect(page.locator("html")).toHaveAttribute("dir", rtl ? "rtl" : "ltr");
    await page.evaluate(() => document.fonts.ready);

    const rail = page.locator("#categories .categories");
    const tiles = rail.locator("a");
    const electronics = page.getByTestId("category-electronics");
    const next = page.getByTestId("categories-next");
    const previous = page.getByTestId("categories-previous");
    await expect(electronics.locator("img")).toHaveAttribute("src", "/design/watch.webp");
    await expect(electronics).toContainText("6");
    await expect(page.getByTestId("category-furniture")).toHaveAttribute("href", "?category=furniture");
    await expect(page.locator(".hero a")).toHaveAttribute("href", "?product=iphone");
    await expect(page.locator(".hero .explore")).toHaveCSS("transition-duration", "0s");

    for (const width of info.project.name === "phone" ? [320, 390] : [768, 1366, 1800]) {
      await page.setViewportSize({ width, height: width < 768 ? 844 : 900 });
      const measurements = await page.evaluate((rtl) => {
        const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
        const phone = box(".heroPhone");
        const frame = box(".hero");
        const copy = [".heroCopy p", ".heroCopy h1", ".hero a"].map(box);
        return {
          overflow: document.documentElement.scrollWidth - innerWidth,
          inside: copy.every((r) => r.top >= frame.top && r.bottom <= frame.bottom),
          gap: Math.min(...copy.map((r) => rtl
            ? r.left - (phone.right - phone.width * 0.11)
            : phone.left + phone.width * 0.11 - r.right)),
          undersized: [...document.querySelectorAll("#categories a, #categories button, .hero a")]
            .filter((el) => el.getBoundingClientRect().width < 44 || el.getBoundingClientRect().height < 44).length,
        };
      }, rtl);
      expect(measurements.overflow).toBeLessThanOrEqual(0);
      expect(measurements.inside).toBe(true);
      expect(measurements.gap).toBeGreaterThan(0);
      expect(measurements.undersized).toBe(0);
    }

    await rail.scrollIntoViewIfNeeded();
    await expect(previous).toBeDisabled();
    await next.press("Enter");
    await expect(previous).toBeEnabled();
    await previous.press("Enter");
    await expect(previous).toBeDisabled();
    await tiles.first().focus();
    await page.keyboard.press(rtl ? "ArrowLeft" : "ArrowRight");
    await expect(tiles.nth(1)).toBeFocused();
    await page.keyboard.press("End");
    await expect(tiles.last()).toBeFocused();
    await expect(tiles.last()).toBeInViewport({ ratio: 0.95 });
    await page.keyboard.press("Home");
    await expect(tiles.first()).toBeFocused();
    await electronics.press("Enter");
    await expect(page).toHaveURL(/category=electronics/);
    await expect(page.getByTestId("product-link")).toHaveCount(6);
    await page.goBack();
    await expect(electronics).toBeFocused();
    await expect(electronics).toBeInViewport({ ratio: 0.95 });
  });
}
