import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
test("guest endpoint, direct links, and HTML never serialize restricted fixtures", async ({
  request,
  page,
}) => {
  const endpoint = "/api/catalog";
  const all = await request.get(endpoint);
  expect(all.status()).toBe(200);
  const body = await all.json();
  expect(body.count).toBe(19);
  expect(body.items).toHaveLength(19);
  const forbidden =
    /restricted-fixture-marker|internalCost|activeStore|published|draft-demo|inactive-demo/i;
  expect(JSON.stringify(body)).not.toMatch(forbidden);
  for (const q of [
    "?q=restricted-fixture-marker",
    "?brand=restricted-fixture-marker",
  ]) {
    const result = await request.get(endpoint + q);
    expect(await result.json()).toEqual({ count: 0, items: [] });
  }
  for (const slug of ["draft-demo", "inactive-demo", "absent-demo"]) {
    const link = "?product=" + slug;
    const detail = await request.get(endpoint + link);
    expect(detail.status()).toBe(404);
    expect(await detail.json()).toEqual({ count: 0, items: [] });
    await page.goto("/" + link);
    await expect(page.getByTestId("unavailable")).toBeVisible();
    await expect(page.getByTestId("add-cart")).toHaveCount(0);
    expect(await page.content()).not.toContain("restricted-fixture-marker");
  }
  expect(await (await request.get("/")).text()).not.toMatch(forbidden);
  expect((await request.get(endpoint + "?min=no")).status()).toBe(400);
  for (const method of ["POST", "PUT", "PATCH", "DELETE"])
    expect((await request.fetch(endpoint, { method })).status()).toBe(405);
});
async function enter(page: Page, lang: string) {
  await page.goto("/");
  if (lang === "en") await page.getByTestId("language").click();
}
for (const lang of ["ar", "en"]) {
  test(
    "removal retains focus and restores trigger " + lang,
    async ({ page }) => {
      await enter(page, lang);
      await page.locator(".hero a").press("Enter");
      await page.getByTestId("add-cart").press("Enter");
      await page.locator(".gallery .save").press("Enter");
      for (const key of ["cart", "saved"]) {
        const trigger = page.getByTestId(key);
        await trigger.press("Enter");
        const dialog = page.getByRole("dialog");
        await dialog
          .locator(key === "cart" ? ".line .icon" : ".save")
          .press("Enter");
        await expect.soft(dialog.locator(":focus")).toHaveCount(1);
        await page.keyboard.press("Escape");
        await expect(trigger).toBeFocused();
      }
    },
  );
  test(
    "promotional artwork clears heading and footer provides store links " +
      lang,
    async ({ page }) => {
      await enter(page, lang);
      await page.evaluate(() => document.fonts.ready);
      const edge = await page
        .locator(".features a:nth-child(4)")
        .evaluate(
          (el) =>
            el.querySelector("img")!.getBoundingClientRect().top -
            el.querySelector("h2")!.getBoundingClientRect().bottom,
        );
      expect.soft(edge).toBeGreaterThanOrEqual(0);
      await expect(page.locator("footer a[href*='store=']")).toHaveCount(4);
      await page.locator("footer a[href*='store=apple']").click();
      await expect(page.locator("aside select[name=store]")).toHaveValue(
        "apple",
      );
    },
  );
  test(
    "catalog loading, retry, empty and saved " + lang,
    async ({ page }, info) => {
      await enter(page, lang);
      let release!: () => void;
      const pending = new Promise<void>((resolve) => (release = resolve));
      await page.route(
        "**/api/catalog?*",
        async (route) => {
          await pending;
          await route.fulfill({ status: 503, json: {} });
        },
        { times: 1 },
      );
      await page.getByTestId("category-electronics").click();
      await expect(page.getByTestId("loading")).toBeVisible();
      await page.screenshot({ path: info.outputPath("loading.png") });
      release();
      await expect(page.getByTestId("retry")).toBeVisible();
      await page.screenshot({ path: info.outputPath("retry.png") });
      await page.getByTestId("retry").press("Enter");
      await expect(page.locator("main h1")).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(page.locator("button#offers-only")).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(page.locator("button#sort-products")).toBeFocused();
      await expect(page.getByTestId("product-link")).toHaveCount(6);
      await expect(page.locator("button#sort-products")).toBeFocused();
      await page.locator(".save").first().click();
      await page.getByTestId("saved").click();
      await expect(page.locator("dialog article")).toHaveCount(1);
      await page.screenshot({ path: info.outputPath("saved.png") });
      await page.keyboard.press("Escape");
      await page.getByTestId("search").fill("restricted-fixture-marker");
      await page.getByTestId("search").press("Enter");
      await expect(page.getByTestId("empty")).toBeVisible();
      await page.screenshot({ path: info.outputPath("empty.png") });
      await page.goto("/?product=inactive-demo");
      await expect(page.getByTestId("unavailable")).toBeVisible();
      await page.screenshot({ path: info.outputPath("unavailable.png") });
    },
  );
  test(
    "gallery and specifications use existing listing data " + lang,
    async ({ page }, info) => {
      await enter(page, lang);
      await page.locator(".hero a").click();
      await page.getByTestId("enlarge").click();
      await expect(page.getByRole("dialog").locator("img")).toHaveAttribute(
        "src",
        "/design/iphone.webp",
      );
      await page.screenshot({ path: info.outputPath("gallery.png") });
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("enlarge")).toBeFocused();
      await page.getByTestId("specs").click();
      await expect(page.locator("main dl")).toContainText("Apple");
      await expect(page.locator("main dl")).toContainText(
        lang === "ar" ? "إلكترونيات" : "Electronics",
      );
      await page.screenshot({
        path: info.outputPath("specs.png"),
        fullPage: true,
      });
      expect(
        (await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id),
      ).toEqual([]);
    },
  );
}
