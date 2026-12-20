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
  const rangeText = (first: number, last: number) =>
    (ar ? "عرض " : "Showing ") + n.format(first) + "–" + n.format(last) +
    (ar ? " من " : " of ") + n.format(19);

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
}
