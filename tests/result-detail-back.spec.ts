import { expect, test } from "@playwright/test";

test.use({ launchOptions: { ignoreDefaultArgs: ["--disable-back-forward-cache"] } });

const lastPage = ["perfume", "chair", "airpods", "vacuum", "watch", "ipad", "iphone"];

for (const lang of ["ar", "en"] as const) {
  const ar = lang === "ar";
  const n = new Intl.NumberFormat(ar ? "ar-SA" : "en");
  const rangeText = (ar ? "عرض " : "Showing ") + n.format(13) + "–" + n.format(19) +
    (ar ? " من " : " of ") + n.format(19);
  test(`WEB-019 restores the Watch card after native Back in ${lang}`, async ({ page, context, baseURL }, info) => {
    test.skip(process.env.SOUQAK_LOCAL_CATALOG !== "local", "Requires the local catalog fixture server");
    await context.addCookies([{ name: "souqak-lang", value: lang, url: baseURL! }]);
    await page.addInitScript(() => {
      window.addEventListener("pageshow", (event) => {
        document.documentElement.dataset.restoredFromCache = String(event.persisted);
      });
    });
    const landing = new URL("/?sort=price-asc&page=2", baseURL).href;
    const catalog = new URL("/api/catalog", baseURL).href;
    const initialCatalog = await page.request.get(catalog);
    expect(initialCatalog.ok()).toBe(true);
    const revision = initialCatalog.headers()["x-catalog-revision"];
    expect(revision).toBeTruthy();
    await page.goto(landing);
    await expect(page.locator("html")).toHaveAttribute("lang", lang);
    await expect(page.locator("html")).toHaveAttribute("dir", ar ? "rtl" : "ltr");
    const main = page.getByRole("main");
    const range = main.locator("#result-page-range");
    const cards = main.getByTestId("product-link");
    const watch = main.locator("#item-watch");
    await expect(range).toHaveText(rangeText);
    await expect(cards).toHaveCount(lastPage.length);
    expect(await cards.evaluateAll((links) => links.map((link) => link.id))).toEqual(
      lastPage.map((slug) => "item-" + slug),
    );
    await watch.scrollIntoViewIfNeeded();
    await watch.focus();
    const originalDocument = await page.evaluate(() => performance.timeOrigin);
    const originalTop = await page.evaluate(() => scrollY);
    const originalHistory = await page.evaluate(() => history.state);
    const originalCookies = await context.cookies();
    expect(originalTop).toBeGreaterThan(0);

    if (info.project.name === "phone") await watch.tap();
    else await watch.press("Enter");
    await expect(page).toHaveURL(/\?product=watch$/);
    await expect(main.locator(".information")).toBeVisible();
    const validation = page.waitForResponse(catalog);
    await page.evaluate(() => history.back());

    await expect(page).toHaveURL(landing);
    await expect(page.locator("html")).toHaveAttribute("data-restored-from-cache", "true");
    expect(await page.evaluate(() => performance.timeOrigin)).toBe(originalDocument);
    const response = await validation;
    expect(response.status()).toBe(200);
    expect(response.headers()["cache-control"]).toBe("no-store");
    expect(response.headers()["x-catalog-revision"]).toBe(revision);
    expect(await page.evaluate(() => history.state)).toEqual(originalHistory);
    expect(await context.cookies()).toEqual(originalCookies);
    await expect(range).toHaveText(rangeText);
    await expect(cards).toHaveCount(lastPage.length);
    expect(await cards.evaluateAll((links) => links.map((link) => link.id))).toEqual(
      lastPage.map((slug) => "item-" + slug),
    );
    await expect.soft(watch).toBeFocused();
    await expect.poll(async () => Math.abs(await page.evaluate(() => scrollY) - originalTop)).toBeLessThan(3);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      await page.evaluate(() => innerWidth),
    );
  });
}
