import { expect, test } from "@playwright/test";
import { storefrontPages } from "../lib/storefront-pages";

const policyPaths = Object.keys(storefrontPages).map((key) => "/" + key);

for (const lang of ["ar", "en"] as const) {
  test(`guest policy navigation in ${lang}`, async ({
    page,
    context,
    baseURL,
  }, testInfo) => {
    if (lang === "en") {
      await context.addCookies([
        { name: "souqak-lang", value: "en", url: baseURL! },
      ]);
    }

    await page.goto("/");
    const footer = page.locator("footer");
    for (const path of policyPaths) {
      await expect(footer.locator(`a[href="${path}"]`)).toBeVisible();
    }

    await footer
      .getByRole("link", { name: storefrontPages.about[lang] })
      .click();
    await expect(page).toHaveURL(/\/about$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      storefrontPages.about[lang],
    );
    await page
      .locator("article")
      .getByRole("link", { name: storefrontPages.returns[lang] })
      .click();
    await expect(page).toHaveURL(/\/returns$/);
    await page.goBack();
    await expect(page).toHaveURL(/\/about$/);

    for (const [key, titles] of Object.entries(storefrontPages)) {
      const response = await page.goto("/" + key);
      expect(response?.status()).toBe(200);
      await expect(page.locator("html")).toHaveAttribute("lang", lang);
      await expect(page.locator("html")).toHaveAttribute(
        "dir",
        lang === "ar" ? "rtl" : "ltr",
      );
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        titles[lang],
      );
      await expect(
        page.locator("footer").getByRole("link", { name: titles[lang] }),
      ).toHaveAttribute("aria-current", "page");
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(await page.evaluate(() => window.innerWidth));
      await page.screenshot({
        path: testInfo.outputPath(key + ".png"),
        fullPage: true,
      });
    }

    const next = lang === "ar" ? "en" : "ar";
    const switcher = page.getByRole("button", {
      name: next === "en" ? "English" : "العربية",
    });
    await page.keyboard.press("Tab");
    await expect(page.getByRole("banner").getByRole("link")).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(switcher).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/about$/);
    await expect(page.locator("html")).toHaveAttribute("lang", next);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      storefrontPages.about[next],
    );

    await page.goto("/?product=iphone");
    await expect(page.getByTestId("product-title")).toBeVisible();
    await expect(
      page.locator("section.detail").getByTestId("product-price"),
    ).toBeVisible();
    await expect(footer.locator('a[href="/privacy"]')).toBeVisible();
    await page.getByTestId("add-cart").click();
    await page.getByTestId("cart").click();
    const cart = page.getByRole("dialog");
    await expect(cart.getByTestId("cart-item")).toHaveCount(1);
    await expect(
      cart.getByText(
        next === "ar"
          ? "الطلب والدفع غير متاحين"
          : "Ordering and payment are unavailable.",
        { exact: false },
      ),
    ).toBeVisible();
  });
}
