import { expect, test, type Page } from "@playwright/test";

const firstPage = [
  "snacks", "produce", "goodlands", "dove", "dairy", "frozen",
  "home", "baby", "cases", "hoodie", "charger", "sweater",
];
const lastPage = ["perfume", "chair", "airpods", "vacuum", "watch", "ipad", "iphone"];
const reversedFirst = [
  "iphone", "ipad", "watch", "vacuum", "airpods", "chair",
  "perfume", "sweater", "charger", "hoodie", "cases", "baby",
];

function slugs(page: Page) {
  const cards = page.getByRole("main").getByTestId("product-link");
  return cards.evaluateAll((links) =>
    links.map((link) => new URL((link as HTMLAnchorElement).href).searchParams.get("product")),
  );
}

for (const lang of ["ar", "en"] as const) {
  const ar = lang === "ar";
  const n = new Intl.NumberFormat(ar ? "ar-SA" : "en");
  const rangeText = (first: number, last: number, total = 19) =>
    (ar ? "عرض " : "Showing ") + n.format(first) + "–" + n.format(last) +
    (ar ? " من " : " of ") + n.format(total);

  test(`WEB-019 pages the sorted fixture and restores history focus in ${lang}`, async ({ page, context, baseURL }, info) => {
    await context.addCookies([{ name: "souqak-lang", value: lang, url: baseURL! }]);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });

    const response = await page.goto("/?sort=price-asc", {
      waitUntil: "domcontentloaded",
      timeout: 15000,
    });
    expect(response?.status(), "storefront startup response").toBe(200);
    const html = page.locator("html");
    await expect(html).toHaveAttribute("lang", lang);
    await expect(html).toHaveAttribute("dir", ar ? "rtl" : "ltr");
    const main = page.getByRole("main");
    const title = main.getByRole("heading", { level: 1 });
    await expect(title, "storefront startup: authorized Results surface").toContainText("(19)", {
      timeout: 12000,
    });

    const nav = main.getByRole("navigation", { name: ar ? "صفحات النتائج" : "Result pages" });
    const previous = ar ? "السابق" : "Previous";
    const next = ar ? "التالي" : "Next";
    const nextLink = nav.getByRole("link", { name: next });
    const range = main.getByRole("status").filter({ hasText: ar ? "عرض" : "Showing" });
    await expect(range).toHaveText(rangeText(1, 12));
    await expect(nav.getByRole("button", { name: previous })).toBeDisabled();
    await expect(nav.locator('[aria-current="page"]')).toHaveText(ar ? "صفحة ١ من ٢" : "Page 1 of 2");
    expect(await slugs(page)).toEqual(firstPage);
    if (info.project.name === "phone") {
      expect((await nextLink.boundingBox())?.height).toBeGreaterThanOrEqual(44);
      await nextLink.tap();
    } else {
      await nextLink.press("Enter");
    }

    await expect(page).toHaveURL(/sort=price-asc&page=2$/);
    await expect(range).toHaveText(rangeText(13, 19));
    await expect(title).toBeFocused();
    await expect(nav.getByRole("button", { name: next })).toBeDisabled();
    expect(await slugs(page)).toEqual(lastPage);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

    await page.goBack();
    await expect(range).toHaveText(rangeText(1, 12));
    await expect(nextLink).toBeFocused();
    expect(await slugs(page)).toEqual(firstPage);
    await page.goForward();
    await expect(range).toHaveText(rangeText(13, 19));
    await expect(title).toBeFocused();

    const sort = main.getByRole("combobox", { name: ar ? "ترتيب حسب" : "Sort by" });
    await sort.press("Enter");
    await page.getByRole("listbox").getByRole("option", {
      name: ar ? "الأعلى سعراً" : "Highest price",
    }).click();
    await expect(page).toHaveURL(/sort=price-desc$/);
    await expect(range).toHaveText(rangeText(1, 12));
    expect(await slugs(page)).toEqual(reversedFirst);
    expect(errors).toEqual([]);
  });

  test(`WEB-019 deep links bound pages and reset after an applied filter in ${lang}`, async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: "souqak-lang", value: lang, url: baseURL! }]);
    const response = await page.goto("/?sort=price-asc&page=900", {
      waitUntil: "domcontentloaded",
      timeout: 15000,
    });
    expect(response?.status(), "storefront startup response").toBe(200);
    const html = page.locator("html");
    await expect(html).toHaveAttribute("lang", lang);
    await expect(html).toHaveAttribute("dir", ar ? "rtl" : "ltr");
    const main = page.getByRole("main");
    const range = main.getByRole("status").filter({ hasText: ar ? "عرض" : "Showing" });
    await expect(range, "storefront startup: last bounded result page").toHaveText(rangeText(13, 19), {
      timeout: 12000,
    });
    expect(await slugs(page)).toEqual(lastPage);
    await expect(main.locator('a[href*="draft-demo"], a[href*="inactive-demo"]')).toHaveCount(0);

    await main.getByRole("button", { name: ar ? "العروض فقط" : "Offers only" }).click();
    await expect(page).toHaveURL(/sort=price-asc&discount=any$/);
    await expect(range).toHaveText(rangeText(1, 12));
    expect(await slugs(page)).toEqual(firstPage);

    await page.goto("/?sort=price-asc&page=-1", { waitUntil: "domcontentloaded", timeout: 15000 });
    await expect(range).toHaveText(rangeText(1, 12));
    expect(await slugs(page)).toEqual(firstPage);

    await page.goto("/?q=zzzz-no-pagination-fixture&page=2", { waitUntil: "domcontentloaded", timeout: 15000 });
    await expect(main.getByRole("heading", { level: 1 })).toContainText(ar ? "لم نجد نتائج" : "No results");
    await expect(range).toHaveCount(0);
    await expect(main.getByRole("navigation", { name: ar ? "صفحات النتائج" : "Result pages" })).toHaveCount(0);
  });

  test(`WEB-019 clearing price on page two resets to the first page in ${lang}`, async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: "souqak-lang", value: lang, url: baseURL! }]);
    await page.goto("/?sort=price-asc&min=6&max=2500&page=2");

    const range = page.locator("#result-page-range");
    await expect(range).toHaveText(rangeText(13, 17, 17));
    expect(await slugs(page)).toEqual(["chair", "airpods", "vacuum", "watch", "ipad"]);
    const filters = page.getByTestId("filter-switch");
    if (await filters.isVisible()) await filters.click();
    const clear = page.getByRole("link", { name: ar ? "مسح السعر" : "Clear price" });
    await clear.click();

    await expect(page).toHaveURL(/\?sort=price-asc$/);
    await expect(range).toHaveText(rangeText(1, 12));
    expect(await slugs(page)).toEqual(firstPage);
  });

  const backScenarios = [
    ["delayed", "waits for the destination cards"],
    ["retry", "restores after a failed destination read and Retry"],
    ["revision", "restores after a same-navigation revision refresh"],
  ] as const;
  for (const [scenario, description] of backScenarios) {
    test(`WEB-019 local Back ${description} in ${lang}`, async ({ page, context, baseURL }) => {
      test.skip(process.env.SOUQAK_LOCAL_CATALOG !== "local", "Requires the local catalog fixture server");
      await context.addCookies([{ name: "souqak-lang", value: lang, url: baseURL! }]);
      const search = "?sort=price-asc";
      await page.goto("/" + search);
      const main = page.getByRole("main");
      const range = main.locator("#result-page-range");
      const next = main.getByRole("link", { name: ar ? "التالي" : "Next" });
      await expect(range).toHaveText(rangeText(1, 12));
      expect(await slugs(page)).toEqual(firstPage);
      await next.scrollIntoViewIfNeeded();
      await next.focus();
      const from = await page.evaluate(() => ({ top: scrollY, document: performance.timeOrigin }));
      expect(from.top).toBeGreaterThan(0);
      await next.press("Enter");
      await expect(range).toHaveText(rangeText(13, 19));
      await expect(main.getByRole("heading", { level: 1 })).toBeFocused();
      expect(await slugs(page)).toEqual(lastPage);
      expect(await page.evaluate(() => performance.timeOrigin)).toBe(from.document);

      const projection = (url: URL) => url.pathname === "/api/catalog" && !url.search;
      const destination = (url: URL) => url.pathname === "/api/catalog" && url.search === search;
      const releaseProjection = Promise.withResolvers<void>();
      const releaseResults = Promise.withResolvers<void>();
      const releaseRecovery = Promise.withResolvers<void>();
      let resultsHeld = false;
      let recoveryHeld = false;
      let revisedRevision: string | null = null;
      // Keep interception enabled while the destination's one-shot route is paused.
      await page.route(projection, async (route) => {
        await releaseProjection.promise;
        await route.continue();
      });
      if (scenario !== "delayed") {
        await page.route(destination, async (route) => {
          recoveryHeld = true;
          await releaseRecovery.promise;
          await route.continue();
        }, { times: 1 });
      }
      // Playwright runs the last matching route first, so this gate handles Back.
      await page.route(destination, async (route) => {
        resultsHeld = true;
        await releaseResults.promise;
        if (scenario === "retry") {
          await route.fulfill({ status: 503, json: { error: "unavailable" } });
        } else if (scenario === "revision") {
          const response = await page.request.get("/api/catalog" + search);
          revisedRevision = response.headers()["x-catalog-revision"] ?? null;
          await route.fulfill({ response });
        } else {
          await route.continue();
        }
      }, { times: 1 });

      try {
        const projectionRead = page.waitForResponse((response) => projection(new URL(response.url())));
        const back = page.goBack();
        await expect(page).toHaveURL(/\?sort=price-asc$/);
        await expect(page.locator("#main")).toBeHidden();
        await expect.poll(() => resultsHeld).toBe(true);
        releaseProjection.resolve();
        const validated = await projectionRead;
        expect(validated.ok()).toBe(true);
        await back;
        await expect(main.getByTestId("loading")).toBeVisible();
        await expect(main.getByTestId("product-link")).toHaveCount(0);

        if (scenario === "revision") {
          await context.addCookies([
            { name: "souqak-test-catalog", value: "revised", url: baseURL! },
          ]);
        }
        releaseResults.resolve();

        if (scenario === "retry") {
          const retry = main.getByRole("button", { name: ar ? "إعادة المحاولة" : "Retry" });
          await expect(retry).toBeVisible();
          await expect(main.getByTestId("product-link")).toHaveCount(0);
          await retry.press("Enter");
          await expect(main.getByRole("heading", { level: 1 })).toBeFocused();
        }
        if (scenario !== "delayed") {
          await expect.poll(() => recoveryHeld).toBe(true);
          await expect(main.getByTestId("loading")).toBeVisible();
          await expect(main.getByTestId("product-link")).toHaveCount(0);
          const recovery = page.waitForResponse((response) => destination(new URL(response.url())));
          releaseRecovery.resolve();
          const response = await recovery;
          expect(response.ok()).toBe(true);
          if (scenario === "revision") {
            expect(revisedRevision).toBeTruthy();
            expect(revisedRevision).not.toBe(validated.headers()["x-catalog-revision"]);
            expect(response.headers()["x-catalog-revision"]).toBe(revisedRevision);
          }
        }

        await expect(range).toHaveText(rangeText(1, 12));
        expect(await slugs(page)).toEqual(firstPage);
        if (scenario === "revision") {
          const snacks = main.getByRole("article").filter({
            has: page.locator("#item-snacks"),
          });
          await expect(snacks.getByTestId("product-price")).toHaveAttribute("data-halalas", "650");
        }
        await expect(next).toBeFocused();
        await expect(page).toHaveURL(/\?sort=price-asc$/);
        expect(await page.evaluate(() => performance.timeOrigin)).toBe(from.document);
        expect(Math.abs(await page.evaluate(() => scrollY) - from.top)).toBeLessThan(3);
      } finally {
        releaseProjection.resolve();
        releaseResults.resolve();
        releaseRecovery.resolve();
      }
    });
  }
}
