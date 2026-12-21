import { chromium, expect, test } from "@playwright/test";

const route = "/demo/help-center";

test.skip(
  process.env.SOUQAK_LOCAL_HELP_CENTER_DEMO !== "1",
  "Requires the local Help Center opt-in.",
);

for (const locale of ["ar", "en"] as const) {
  const dir = locale === "ar" ? "rtl" : "ltr";
  const nextLocale = locale === "ar" ? "en" : "ar";
  const nextDir = locale === "ar" ? "ltr" : "rtl";
  const switchLabel = locale === "ar" ? "English" : "العربية";

  test(`serves a ${locale} document and switches its root language and direction`, async ({
    page,
  }) => {
    const response = await page.goto(`${route}?lang=${locale}`);
    expect(response?.status()).toBe(200);
    expect(await response?.text()).toContain(
      `<html lang="${locale}" dir="${dir}">`,
    );
    await expect(page.locator("html")).toHaveAttribute("lang", locale);
    await expect(page.locator("html")).toHaveAttribute("dir", dir);

    await page.getByRole("link", { name: switchLabel }).click();
    await expect(page.locator("html")).toHaveAttribute("lang", nextLocale);
    await expect(page.locator("html")).toHaveAttribute("dir", nextDir);
    await expect(page.getByRole("main")).toHaveAttribute("lang", nextLocale);
    expect(await page.context().cookies()).toEqual([]);
  });
}

for (const cacheEnabled of [false, true]) {
  for (const locale of ["ar", "en"] as const) {
    test(`restores the ${locale} search on Back with cache ${cacheEnabled ? "enabled" : "disabled"}`, async ({
      baseURL,
      viewport,
      isMobile,
      hasTouch,
    }) => {
      const browser = await chromium.launch({
        channel: "chrome",
        ignoreDefaultArgs: cacheEnabled ? ["--disable-back-forward-cache"] : [],
      });
      try {
        const page = await browser.newPage({
          baseURL,
          viewport,
          isMobile,
          hasTouch,
        });
        await page.addInitScript(() => {
          window.addEventListener("pageshow", (event) => {
            document.documentElement.dataset.historyRestored = String(
              event.persisted,
            );
          });
        });

        const query = locale === "ar" ? "المرتجعات" : "returns";
        await page.goto(`${route}?lang=${locale}`);
        const search = page.getByRole("searchbox");
        await search.fill(query);
        await expect(page.getByRole("article")).toHaveCount(3);

        await page
          .getByRole("link", { name: locale === "ar" ? "English" : "العربية" })
          .click();
        await expect(search).toHaveValue("");
        await page.goBack({ waitUntil: "commit" });
        await expect(page).toHaveURL(new RegExp(`\\?lang=${locale}$`));
        await expect(page.locator("html")).toHaveAttribute(
          "data-history-restored",
          String(cacheEnabled),
        );
        await expect(search).toHaveValue(query);
        await expect(page.getByRole("article")).toHaveCount(3);
        await expect(page.locator("html")).toHaveAttribute("lang", locale);
        await expect(page.locator("html")).toHaveAttribute(
          "dir",
          locale === "ar" ? "rtl" : "ltr",
        );
      } finally {
        await browser.close();
      }
    });
  }
}

test("uses the shopper preference by default and scopes overrides to Help Center", async ({
  page,
  baseURL,
}) => {
  await page
    .context()
    .addCookies([{ name: "souqak-lang", value: "en", url: baseURL! }]);

  await page.goto(route);
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.getByRole("main")).toHaveAttribute("dir", "ltr");

  await page.goto(`${route}?lang=ar`);
  await expect(page.locator("html")).toHaveAttribute("lang", "ar");
  await expect(page.getByRole("main")).toHaveAttribute("dir", "rtl");

  await page.goto("/?lang=ar");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
  expect(
    (await page.context().cookies()).map(({ name, value }) => [name, value]),
  ).toEqual([["souqak-lang", "en"]]);
});
