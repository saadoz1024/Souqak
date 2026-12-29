import { expect, test, type Page } from "@playwright/test";
import type { FilterFacts } from "../lib/option-choice.ts";
import { filterBySpecs } from "../lib/spec-filters.ts";
import { choose } from "./choose";

const pair = (slug: string, valueSlug: string, nameAr: string, nameEn: string, valueAr: string, valueEn: string,
  position: number) => ({ slug, valueSlug, nameAr, nameEn, valueAr, valueEn, position, colour: null });
// Airpods: blue only in small. The first other product has the blue large, the second a white large.
const attributes = [
  pair("capacity", "small", "السعة", "Capacity", "صغيرة", "Small", 1),
  pair("capacity", "large", "السعة", "Capacity", "كبيرة", "Large", 2),
  pair("color", "blue", "اللون", "Color", "أزرق", "Blue", 1),
  pair("color", "white", "اللون", "Color", "أبيض", "White", 2),
];

/** The demo has no database, so the browser's reads get synthetic facts through the server's own rule. */
async function withFacts(page: Page) {
  const asked: string[][] = [];
  await page.route(/\/api\/catalog\?/, async (route) => {
    const url = new URL(route.request().url());
    const params = new URLSearchParams(url.search);
    asked.push(params.getAll("spec"));
    url.searchParams.delete("spec");
    const response = await route.fetch({ url: url.href });
    const all = await (await page.request.get("/api/catalog", { headers: { origin: url.origin } })).json();
    const { items } = await response.json();
    const slugs: string[] = all.items.map((item: { slug: string }) => item.slug);
    const [second, third] = slugs.filter((slug) => slug !== "airpods");
    const facts: FilterFacts = { attributes, products: [
      { slug: "airpods", choices: [{ soldOut: false, pairs: ["color:blue", "capacity:small"] },
        { soldOut: false, pairs: ["color:white", "capacity:large"] }] },
      { slug: second, choices: [{ soldOut: false, pairs: ["color:blue", "capacity:large"] }] },
      { slug: third, choices: [{ soldOut: false, pairs: ["color:white", "capacity:large"] }] },
    ] };
    await route.fulfill({ response, json: filterBySpecs(all.items, items, facts, params) });
  });
  return asked;
}

test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: "wait" });
});

for (const lang of ["ar", "en"] as const) {
  test(`specifications filter, count, clear and come back in ${lang}`, async ({ page }, info) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const asked = await withFacts(page);
    await page.goto("/?shop=1");
    if (lang === "en") await page.getByTestId("language").click();
    const cards = page.getByTestId("product-link");
    const chosen = () => new URL(page.url()).searchParams.getAll("spec").sort();
    const box = (value: string) => page.locator(`#filter-fields input[type=checkbox][value="${value}"]`);
    const expand = async () => {
      const toggle = page.getByTestId("filter-switch");
      if ((await toggle.isVisible()) && (await toggle.getAttribute("aria-expanded")) === "false") await toggle.click();
    };
    const apply = () => page.locator("#filter-fields button.primary").click();

    // The first browser read brings the specifications.
    await choose(page, "sort-products", "price-asc");
    await expand();
    await expect(page.locator('[data-spec="color"] legend')).toHaveText(lang === "ar" ? "اللون" : "Color");
    await expect(page.locator('[data-spec="color"] .facetCount')).toHaveText(["2", "2"]);

    // As in W031: the section comes after every other filter, its first group is open and the others are closed.
    const color = page.locator('[data-spec="color"]').getByRole("button");
    const capacity = page.locator('[data-spec="capacity"]').getByRole("button");
    const section = page.getByRole("region", { name: lang === "ar" ? "مواصفات المنتج" : "Product specifications" });
    await expect(section.locator("[data-spec]")).toHaveCount(2);
    expect(await section.evaluate((el) =>
      el.nextElementSibling!.matches("button.primary") && !!el.previousElementSibling!.querySelector("#filter-store"))).toBe(true);
    await expect(capacity).toHaveAttribute("aria-expanded", "true");
    await expect(color).toHaveAttribute("aria-expanded", "false");
    await expect(box("color:white")).toBeHidden();
    // Also as in W031: a solid line under the open first group, dotted when it is closed, and more space on a computer.
    const second = page.locator('[data-spec="color"]');
    await expect(second).toHaveCSS("border-top-style", "solid");
    await capacity.press("Enter");
    await expect(second).toHaveCSS("border-top-style", "dotted");
    expect((await color.boundingBox())!.y - (await capacity.boundingBox())!.y)
      .toBeCloseTo(info.project.name === "phone" ? 61 : 72, 0);
    await capacity.press("Enter");
    await color.press("Enter");

    // The counts stand at the far edge of their rows, also the discount counts.
    for (const row of [box("color:blue"), page.locator('input[name="discount"][value="any"]')])
      expect(await row.evaluate((input) => {
        const label = input.closest("label")!.getBoundingClientRect();
        const count = input.closest("label")!.querySelector(".facetCount")!.getBoundingClientRect();
        return document.documentElement.dir === "rtl" ? count.left - label.left : label.right - count.right;
      })).toBeLessThanOrEqual(10);

    // Two values of one attribute.
    await box("color:blue").check();
    await box("color:white").check();

    // The search finds groups and values, does not send the form and keeps a tick that it hides.
    const find = section.getByRole("searchbox");
    await find.fill(lang === "ar" ? "كبيرة" : "large");
    await expect(color).toBeHidden();
    await expect(box("capacity:large")).toBeVisible();
    await expect(box("capacity:small")).toBeHidden();
    await find.press("Enter");
    expect(chosen()).toEqual([]);
    await find.fill("zzz");
    await expect(section.getByRole("status")).toHaveText(lang === "ar" ? "لا توجد مواصفة مطابقة" : "No matching specification");
    await find.fill("");
    await expect(color).toHaveAttribute("aria-expanded", "false");
    await color.press("Enter");
    await expect(box("color:blue")).toBeChecked();
    await color.press("Space");
    await expect(color).toHaveAttribute("aria-expanded", "false");
    await expect(box("color:white")).toBeHidden();
    await expect(capacity).toHaveAttribute("aria-expanded", "true");
    await capacity.press("Enter");
    await color.press("Enter");
    await expect(color).toHaveAttribute("aria-expanded", "true");
    await expect(capacity).toHaveAttribute("aria-expanded", "false");
    await expect(box("color:white")).toBeVisible();
    await expect(box("color:white")).toBeChecked();
    await color.press("Space");
    await apply();
    await expect(cards).toHaveCount(3);
    expect(chosen()).toEqual(["color:blue", "color:white"]);

    // One choice has to be both blue and large.
    await expand();
    await box("color:white").uncheck();
    await box("capacity:large").check();
    await apply();
    await expect(cards).toHaveCount(1);
    await expect(page.locator("#item-airpods")).toHaveCount(0);
    expect(chosen()).toEqual(["capacity:large", "color:blue"]);
    expect(asked.at(-1)!.toSorted()).toEqual(["capacity:large", "color:blue"]);
    expect(new URL(page.url()).searchParams.has("page")).toBe(false);
    await page.screenshot({ path: info.outputPath(`specifications-${lang}.png`), fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

    // Each chip removes its own value, and Back brings all of them again.
    await page.locator('[id="remove-capacity:large"]').click();
    await expect(cards).toHaveCount(2);
    expect(chosen()).toEqual(["color:blue"]);
    await page.goBack();
    await expect(cards).toHaveCount(1);
    expect(chosen()).toEqual(["capacity:large", "color:blue"]);

    // A search from the header keeps them, and Reset filters clears them.
    await page.getByTestId("search-submit").click();
    await expect.poll(chosen).toEqual(["capacity:large", "color:blue"]);
    await expect(cards).toHaveCount(1);
    await page.getByTestId("reset").click();
    await expect.poll(chosen).toEqual([]);
    await expect(cards.first()).toBeVisible();
    expect(errors).toEqual([]);
  });
}

test("a specification that cannot be checked finds nothing instead of everything", async ({ page }) => {
  await page.goto("/?spec=color:blue");
  await expect(page.getByTestId("empty")).toBeVisible();
  await expect(page.getByTestId("product-link")).toHaveCount(0);
  await page.locator('[id="remove-color:blue"]').click();
  await expect(page.getByTestId("product-link").first()).toBeVisible();
});
