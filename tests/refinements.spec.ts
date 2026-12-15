import { choose } from "./choose";
import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
test.use({ reducedMotion: "reduce" });

async function expand(page: Page) {
  const toggle = page.getByTestId("filter-switch");
  if (
    (await toggle.isVisible()) &&
    (await toggle.getAttribute("aria-expanded")) === "false"
  )
    await toggle.press("Enter");
}

for (const lang of ["ar", "en"]) {
  const ar = lang === "ar";
  test(
    "visible price, brand and rating refinements " + lang,
    async ({ page }, info) => {
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("console", (m) => {
        if (m.type() === "error") errors.push(m.text());
      });
      await page.goto("/?category=electronics&sort=price-asc");
      if (!ar) await page.getByTestId("language").click();
      await expand(page);
      const filters = page.locator("aside");
      const sliders = filters.getByRole("slider");
      const search = filters.getByRole("searchbox");
      const brands = filters.getByRole("listbox");
      const rows = filters.locator('input[name=rating][value]:not([value=""])');
      expect.soft(await sliders.count()).toBe(2);
      expect.soft(await search.count()).toBe(1);
      expect.soft(await rows.count()).toBe(5);
      await expect(brands).toBeVisible();
      await expect(brands.getByRole("option")).toHaveText([
        ar ? "كل العلامات" : "All brands",
        "Apple (5)",
        "Studio (1)",
      ]);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({
        path: info.outputPath("filters.png"),
        fullPage: true,
      });
      expect(
        (await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id),
      ).toEqual([]);
      await search.fill("sTu");
      await expect(brands.getByRole("option")).toHaveText([
        ar ? "كل العلامات" : "All brands",
        "Studio (1)",
      ]);
      await search.fill("");
      await page.locator('#brand-options [data-brand="Apple"]').click();
      const min = filters.locator("[name=min]"),
        max = filters.locator("[name=max]");
      await max.fill(ar ? "٧٢٩٫٠٠" : "729.00");
      await expect(sliders.last()).toHaveValue("729");
      await sliders.last().press("ArrowUp");
      await expect(max).toHaveValue("730.00");
      await sliders.last().press("ArrowDown");
      await expect(max).toHaveValue("729.00");
      await sliders.first().press("ArrowUp");
      await expect(min).toHaveValue("100.00");
      await min.fill(ar ? "٩٩٫٠٠" : "99.00");
      await expect(sliders.first()).toHaveValue("99");
      await filters.locator("form button.primary").press("Enter");
      await expect(page.getByTestId("product-link")).toHaveCount(2);
      await expand(page);
      await expect(brands.getByRole("option")).toHaveText([
        ar ? "كل العلامات" : "All brands",
        "Apple (2)",
        "Studio (1)",
      ]);
      await expect(sliders.last()).toHaveAttribute("max", "3899");
      await page.locator('#brand-options [data-brand=""]').click();
      const rating = filters.locator('input[name=rating][value="4.5"]');
      await rating.press("Space");
      await expect(rating).toBeChecked();
      await expect(rating).toBeFocused();
      await filters.locator("form button.primary").press("Enter");
      await expect(page).toHaveURL(/rating=4.5/);
      await expect(page.locator("article h2")).toHaveCount(2);
      await expect(page.locator("#item-cases")).toHaveCount(0);
      await expand(page);
      await expect(brands.getByRole("option")).toHaveText([
        ar ? "كل العلامات" : "All brands",
        "Apple (2)",
      ]);
      await expect(rating).toHaveAccessibleName(/4\.5.*2/);
      await page.locator("button#sort-products").focus();
      await page.locator("button#sort-products").press("End");
      await expect(page.getByTestId("sort")).toHaveValue("rating");
      await expect(page.locator("button#sort-products")).toBeFocused();
      await expect(page.getByTestId("product-link").first()).toHaveAttribute(
        "id",
        "item-airpods",
      );
      await page.getByTestId("search").fill("Apple");
      await page.getByTestId("search").press("Enter");
      await expect(page).toHaveURL(/q=Apple/);
      await expect(page).toHaveURL(/rating=4\.5/);
      await expect(page.locator("#main")).toBeFocused();
      const chip = page.locator("#remove-rating");
      await expect(chip).toHaveAttribute("href", /q=Apple/);
      await chip.press("Enter");
      await expect(page).not.toHaveURL(/rating=4\.5/);
      await expect(page).toHaveURL(/q=Apple/);
      await page.goBack();
      await expect(chip).toBeFocused();
      await expect(page.getByTestId("product-link")).toHaveCount(2);
      expect(errors).toEqual([]);
    },
  );
}
test("immediate sort uses the just-applied filters through detail and Back", async ({
  page,
}) => {
  await page.goto("/?shop=1");
  await page.getByTestId("language").click();
  await expand(page);
  await choose(page,"filter-category","electronics");
  await page.locator("aside input[name=min]").fill("99.00");
  // Force both events into the same task, before the router publishes new search params.
  await page.evaluate(() => {
    const sort = document.querySelector<HTMLSelectElement>('select[data-testid="sort"]')!;
    document.querySelector<HTMLFormElement>("#filter-fields")!.requestSubmit();
    sort.value = "price-asc";
    sort.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await expect(page).toHaveURL(/category=electronics/);
  await expect(page.getByTestId("product-link")).toHaveCount(6);
  await page.locator("#item-iphone").press("Enter");
  await expect(page.getByTestId("product-title")).toBeVisible();
  await page.goBack();
  await expect(page.locator("#item-iphone")).toBeFocused();
  await expect(page.locator("aside input[name=min]")).toHaveValue("99.00");
  await expect(page.locator("aside select[name=category]")).toHaveValue(
    "electronics",
  );
  await expect(page.getByTestId("sort")).toHaveValue("price-asc");
  await expect(page.getByTestId("product-link")).toHaveCount(6);
});

test("catalog endpoint filters ratings inclusively and unsupported values stay closed", async ({
  request,
  page,
}) => {
  const response = await request.get(
    "/api/catalog?category=electronics&rating=4.5&max=729&sort=price-asc",
  );
  expect(
    (await response.json()).items.map((p: { slug: string }) => p.slug),
  ).toEqual(["charger", "airpods"]);
  const bad = await request.get("/api/catalog?rating=bogus");
  expect(await bad.json()).toEqual({ items: [], count: 0 });
  await page.goto("/?rating=bogus");
  await expect(page.locator("aside [role=alert]")).toBeVisible();
  await expect(
    page.locator("input[type=radio][aria-invalid=true]"),
  ).toBeFocused();
  await expect(page.getByTestId("product-link")).toHaveCount(0);
});

test("rating counts ignore their own threshold while sort keeps unsubmitted drafts", async ({
  page,
}, info) => {
  await page.goto("/?category=electronics&max=729&rating=4.8");
  await expand(page);
  const list = page.locator("aside select[name=brand]");
  await expect(list.locator("option:has-text('Apple')")).toHaveText(
    "Apple (1)",
  );
  await expect(page.locator("aside input[value='4.5']")).toHaveAccessibleName(
    /4\.5.*2/,
  );
  await expect(page.locator("aside input[value='4.9']")).toHaveAccessibleName(
    /4\.9.*0/,
  );
  await page.screenshot({
    path: info.outputPath("rating.png"),
    fullPage: true,
  });
  await page.locator('#brand-options [data-brand="Apple"]').click();
  await page.locator("aside input[name=max]").fill("٧٣٠٫٢٥");
  await page.locator("aside input[value='4.7']").press("Space");
  await choose(page,"sort-products","price-desc");
  await expect(page).toHaveURL(/sort=price-desc/);
  await expect(page.getByTestId("product-link")).toHaveCount(1);
  await expect(list).toHaveValue("Apple");
  await expect(page.locator("aside input[name=max]")).toHaveValue("٧٣٠٫٢٥");
  await expect(page.locator("aside input[value='4.7']")).toBeChecked();
});
