import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import type { DemoHome } from "../lib/demo-contract";

const roles = ["vendor", "supplier", "investor", "factory"] as const;
for (const lang of ["ar", "en"] as const) {
  test(
    "directory routes to role homes and distinguishes discovery " + lang,
    async ({ page }, info) => {
      await page.goto("/dashboards");
      if (lang === "en") await page.getByTestId("language").click();
      await page.evaluate(() => document.fonts.ready);
      await expect(page.locator("html")).toHaveAttribute(
        "dir",
        lang === "ar" ? "rtl" : "ltr",
      );
      await expect(page.locator("main h1")).toBeVisible();
      for (const area of roles)
        await expect(
          page.locator('main a[href="/' + area + '/home"]'),
        ).toHaveCount(1);
      await page.screenshot({
        path: info.outputPath("directory.png"),
        fullPage: true,
      });
      expect(
        (await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id),
      ).toEqual([]);
      const link = page.locator('main a[href="/vendor/home?tab=suppliers"]');
      await link.press("Enter");
      await expect(page).toHaveURL("/vendor/home?tab=suppliers");
      await expect(page.getByTestId("nav-suppliers")).toHaveAttribute(
        "aria-current",
        "page",
      );
      await expect(
        page.locator('main [data-testid="home-view"]'),
      ).toBeVisible();
      await page.screenshot({
        path: info.outputPath("discovery.png"),
        fullPage: true,
      });
    },
  );
  for (const area of roles) {
    test(
      area + " overview, period, activity, Back and blocked re-entry " + lang,
      async ({ page, context, baseURL }, info) => {
        await context.addCookies([
          { url: baseURL!, name: "souqak-lang", value: lang },
        ]);
        const response = page.waitForResponse(
          (r) =>
            r.url().endsWith("/api/dashboard") &&
            r.request().postDataJSON().action === area + ".home.read",
        );
        await page.goto("/" + area + "/home");
        const data: DemoHome = await (await response).json();
        expect(data).toMatchObject({ area, illustrative: true, period: "30d" });
        const content = page.getByTestId("home-view");
        await expect(content).toBeVisible();
        await expect(page.getByTestId("nav-home")).toHaveAttribute(
          "aria-current",
          "page",
        );
        await expect(content.locator("h1")).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        await page.screenshot({
          path: info.outputPath("overview.png"),
          fullPage: true,
        });
        expect(
          (await new AxeBuilder({ page }).analyze()).violations.map(
            (v) => v.id,
          ),
        ).toEqual([]);
        const kpi = data.kpis[0];
        await content.getByTestId("kpi-" + kpi.id).press("Enter");
        await expect(page.getByTestId("nav-" + kpi.tab)).toHaveAttribute(
          "aria-current",
          "page",
        );
        await page.goBack();
        await expect(page.getByTestId("nav-home")).toHaveAttribute(
          "aria-current",
          "page",
        );
        const period = page.getByTestId("period-7d");
        await period.press("Enter");
        await expect(period).toHaveAttribute("aria-pressed", "true");
        await expect(content).toHaveAttribute("data-period", "7d");
        for (const tab of data.tabs) {
          await page.getByTestId("nav-" + tab.id).press("Enter");
          await expect(content).toHaveAttribute("data-tab", tab.id);
          expect(
            await page.evaluate(() => document.documentElement.scrollWidth),
          ).toBeLessThanOrEqual(page.viewportSize()!.width);
        }
        await context.clearCookies({ name: /^souqak-dashboard-preview-/ });
        await page.getByTestId("period-30d").press("Enter");
        await expect(page.getByTestId("restart-session")).toBeFocused();
        await expect(content).toHaveCount(0);
        await page.keyboard.press("Enter");
        await expect(content).toBeVisible();
      },
    );
  }
}
