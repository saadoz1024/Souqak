import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

for (const lang of ["ar", "en"]) {
  const ar = lang === "ar";
  test("search page: filters, order, basket and empty page " + lang, async ({ page, context, baseURL }, info) => {
    await context.addCookies([{ name: "souqak-lang", value: lang, url: baseURL! }]);
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto("/search");
    await expect(page.locator("html")).toHaveAttribute("dir", ar ? "rtl" : "ltr");
    const cards = page.getByTestId("product-card");
    const total = Number((await page.getByTestId("result-status").innerText()).match(/\d+/)![0]);
    expect(await cards.count()).toBe(Math.min(18, total));
    const category = page.locator(".category span");
    expect(await category.evaluate(e => e.scrollWidth - e.clientWidth), "the category is not cut").toBeLessThanOrEqual(0);
    // Nothing may stand out of the page sideways.
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    expect((await new AxeBuilder({ page }).analyze()).violations.map(v => v.id)).toEqual([]);

    if (info.project.name === "phone") await page.getByRole("button", { name: ar ? "الفلاتر" : "Filters", exact: true }).click();
    const brand = page.locator('input[name="brand"]').first();
    const number = Number(await page.locator('label:has(input[name="brand"])').first().locator("span").last().innerText());
    const find = page.getByRole("searchbox", { name: ar ? "ابحث عن الفلتر" : "Search for a filter" });
    await find.focus();
    expect(await find.evaluate(e => getComputedStyle(e.parentElement!).outlineStyle), "the keyboard focus shows").toBe("solid");
    await brand.check();
    await expect(page).toHaveURL(/brand=/);
    // Arabic says one and two in words.
    await expect(page.getByTestId("result-status")).toContainText(ar && number < 3 ? ["منتج", "منتج واحد", "منتجان"][number]! : String(number));

    await page.getByTestId("sort").selectOption("price-asc");
    await expect(page).toHaveURL(/brand=.*sort=price-asc/);
    const prices = await cards.locator("strong").allInnerTexts();
    const values = prices.map(text => Number(text.replace(/[^\d.]/g, "")));
    expect(values).toEqual([...values].sort((a, b) => a - b));

    await cards.first().getByRole("button", { name: ar ? "أضف إلى السلة" : "Add to basket" }).click();
    await expect(page.getByRole("link", { name: ar ? "السلة، 1" : "Cart, 1" })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("link", { name: ar ? "السلة، 1" : "Cart, 1" })).toBeVisible();

    // Two quick choices: the second must not lose the first.
    await page.goto("/search");
    if (info.project.name === "phone") await page.getByRole("button", { name: ar ? "الفلاتر" : "Filters", exact: true }).click();
    await page.evaluate(() => { for (const box of [...document.querySelectorAll<HTMLInputElement>('input[name="brand"]')].slice(0, 2)) box.click(); });
    await expect(page).toHaveURL(/brand=.*brand=/);
    await expect(page.locator('input[name="brand"]:checked')).toHaveCount(2);

    await page.goto("/search?sort=price-asc");
    await page.getByTestId("sort").selectOption("price-desc");
    await expect(page).toHaveURL(/price-desc/);
    await page.goBack();
    await expect(page).toHaveURL(/price-asc/);
    await expect(page.getByTestId("sort")).toHaveValue("price-asc");

    await page.goto("/search?q=zzzz");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("zzzz");
    await expect(cards).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}
