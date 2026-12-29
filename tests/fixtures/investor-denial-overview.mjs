import { expect } from "@playwright/test";

const scenarios = {
  ar: {
    denied: "لا يمكنك الوصول إلى المحادثات في هذه الجلسة.",
    overview: "الرئيسية",
    previousLocale: "en",
    direction: "rtl",
  },
  en: {
    denied: "Conversations are unavailable in this session.",
    overview: /^(Home|Overview)$/,
    previousLocale: "ar",
    direction: "ltr",
  },
};

export async function checkInvestorDenialAndOverview(t, { browser, origin }) {
  for (const [lang, scenario] of Object.entries(scenarios)) {
    async function withDeniedPage(check) {
      const context = await browser.newContext();
      try {
        // A previous locale must not mask a missing language handoff.
        await context.addCookies([
          { name: "souqak-lang", value: scenario.previousLocale, url: origin },
        ]);
        const page = await context.newPage();
        await page.goto(new URL("/investor/conversations?lang=" + lang, origin).href);
        const main = page.getByRole("main");
        await expect(main).toHaveAttribute("lang", lang);
        const denied = main.getByRole("heading", { name: scenario.denied, exact: true });
        await expect(denied).toBeVisible();
        await check(page, main, denied);
      } finally {
        await context.close();
      }
    }

    await t.test(`INV-015 offers a next step in the denied panel (${lang})`, () =>
      withDeniedPage(async (page, main) => {
        const panel = main.locator("section").filter({ has: page.getByRole("heading", { name: scenario.denied, exact: true }) });
        const recovery = panel.getByRole("link", { name: scenario.overview, exact: true });
        await expect(recovery).toBeVisible();
        await recovery.click();
        await expect(page.getByTestId("investor-home")).toBeVisible();
        await expect(page.locator("html")).toHaveAttribute("lang", lang);
      }));

    await t.test(`INV-015 preserves language when opening Overview (${lang})`, () =>
      withDeniedPage(async (page, main) => {
        const overview = main.getByRole("complementary")
          .getByRole("link", { name: scenario.overview, exact: true });
        await overview.click();
        await expect(page.getByTestId("investor-home")).toBeVisible();
        await expect(page.locator("html")).toHaveAttribute("lang", lang);
        await expect(page.locator("html")).toHaveAttribute("dir", scenario.direction);
      }));
  }
}
