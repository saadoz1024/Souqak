import { expect, test } from "@playwright/test";

const locales = {
  ar: {
    direction: "rtl",
    title: "لوحات التحكم",
    chooser: "اختر لوحة التحكم",
    roles: {
      vendor: "التاجر",
      supplier: "المورّد",
      investor: "المستثمر",
      factory: "المصنع",
    },
  },
  en: {
    direction: "ltr",
    title: "Dashboards",
    chooser: "Choose your workspace",
    roles: { vendor: "Vendor", supplier: "Supplier", investor: "Investor", factory: "Factory" },
  },
};

for (const [lang, locale] of Object.entries(locales)) {
  for (const landmark of ["header", "footer"]) {
    test(`WEB-008 opens the hydrated chooser from the ${landmark} in ${lang}`, async ({
      page,
    }, info) => {
      const pageErrors: string[] = [];
      page.on("pageerror", (error) => pageErrors.push(error.message));

      await page.goto(landmark === "header" ? "/" : "/?shop=1");
      if (lang === "en") await page.getByTestId("language").click();

      const link = page.locator(landmark).getByRole("link", {
        name: locale.title,
        exact: true,
      });
      await expect(link).toHaveAttribute("href", "/dashboards");
      await link.click();

      await expect(page).toHaveURL("/dashboards");
      // The chooser enables the language control after its mount effect runs.
      await expect(page.getByTestId("language")).toBeEnabled();
      await expect(page.locator("html")).toHaveAttribute("lang", lang);
      await expect(page.locator("html")).toHaveAttribute("dir", locale.direction);
      const main = page.getByRole("main");
      await expect(
        main.getByRole("heading", { level: 1, name: locale.title }),
      ).toBeVisible();
      await expect(
        main.getByRole("heading", { level: 2, name: locale.chooser }),
      ).toBeVisible();
      for (const [area, title] of Object.entries(locale.roles)) {
        const card = main.locator(`a[href="/${area}/home"]`);
        await expect(
          card.getByRole("heading", { level: 3, name: title }),
        ).toBeVisible();
      }
      expect(pageErrors).toEqual([]);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: info.outputPath("chooser.png"), fullPage: true });
    });
  }
}
