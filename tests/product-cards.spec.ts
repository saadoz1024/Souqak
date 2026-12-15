import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

for (const lang of ["ar", "en"] as const) {
  test(`WEB-021 and WEB-022 save and add exactly one result (${lang})`, async ({ page }, info) => {
    const ar = lang === "ar";
    const phone = info.project.name === "phone";
    await page.goto("/?category=electronics");
    if (!ar) await page.getByTestId("language").click();
    await expect(page.locator("html")).toHaveAttribute("lang", lang);

    const product = page.locator("#item-iphone");
    const card = page.locator("article").filter({ has: product });
    const heading = product.getByRole("heading", { level: 2 });
    await expect(heading).toBeVisible();
    const name = await heading.innerText();
    const favoriteLabel = (ar ? "المفضلة " : "Favorite ") + name;
    const save = card.getByRole("button", { name: favoriteLabel, exact: true });
    const addLabel = ar ? "أضف إلى السلة" : "Add to cart";
    const add = card.getByRole("button", { name: `${addLabel} ${name}`, exact: true });
    await expect(add).toHaveText(addLabel);
    const cart = page.getByTestId("cart");
    await expect(cart).toHaveAttribute("data-count", "0");

    const posts: string[] = [];
    await page.route("**/*", async (route) => {
      const request = route.request();
      if (request.method() === "POST") {
        posts.push(new URL(request.url()).pathname);
        await route.abort();
      } else {
        await route.continue();
      }
    });

    if (phone) {
      const compare = card.getByTestId("compare-iphone");
      for (const width of [390, 320]) {
        await page.setViewportSize({ width, height: 844 });
        for (const control of [save, add, compare]) {
          await expect(control).toBeVisible();
          const { width, height } = (await control.boundingBox())!;
          expect(width).toBeGreaterThanOrEqual(44);
          expect(height).toBeGreaterThanOrEqual(44);
        }
        expect(await card.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
      }
      await save.tap();
    } else {
      await save.press("Space");
    }
    await expect(save).toHaveAttribute("aria-pressed", "true");
    const view = page.getByRole("group", { name: ar ? "عرض المنتجات" : "Product view" });
    const gridView = view.getByRole("button", { name: ar ? "عرض شبكي" : "Grid view" });
    const listView = view.getByRole("button", { name: ar ? "عرض قائمة" : "List view" });
    await expect(gridView).toHaveAttribute("aria-pressed", "true");
    const links = page.getByTestId("product-link");
    const cardCount = await links.count();
    if (phone) await listView.tap();
    else await listView.press("Enter");
    await expect(listView).toHaveAttribute("aria-pressed", "true");
    await expect(gridView).toHaveAttribute("aria-pressed", "false");
    await expect(links).toHaveCount(cardCount);
    const firstRow = (await links.nth(0).boundingBox())!;
    const secondRow = (await links.nth(1).boundingBox())!;
    expect(secondRow.y).toBeGreaterThanOrEqual(firstRow.y + firstRow.height);
    expect(new URL(page.url()).searchParams.get("category")).toBe("electronics");
    await expect(save).toHaveAttribute("aria-pressed", "true");
    await page.getByTestId("saved").click();
    const saved = page.getByRole("dialog", { name: ar ? "المفضلة" : "Saved items" });
    const savedLinks = saved.getByTestId("product-link");
    await expect(savedLinks).toHaveCount(1);
    await expect(savedLinks).toHaveAttribute("href", "?product=iphone");
    await saved.getByRole("button", { name: favoriteLabel, exact: true }).press("Enter");
    await expect(savedLinks).toHaveCount(0);
    await expect(saved.getByText(ar ? "لم تحفظ أي منتج بعد." : "You have no saved items yet.")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(save).toHaveAttribute("aria-pressed", "false");

    if (phone) await add.tap();
    else await add.press("Enter");
    await expect(cart).toHaveAttribute("data-count", "1");
    await expect(add).toHaveAccessibleDescription(ar ? "في السلة: 1" : "In cart: 1");
    await gridView.press("Space");
    await expect(gridView).toHaveAttribute("aria-pressed", "true");
    await expect(add).toHaveAccessibleDescription(ar ? "في السلة: 1" : "In cart: 1");
    await cart.click();
    const basket = page.getByRole("dialog", { name: ar ? "سلة التسوق" : "Shopping cart" });
    const line = basket.getByTestId("cart-item");
    await expect(line).toHaveCount(1);
    await expect(line.getByRole("link", { name, exact: true })).toHaveAttribute("href", "?product=iphone");
    await expect(line.locator(".stepper b")).toHaveText("1");
    await expect(basket.getByRole("button", { name: ar ? "إتمام الطلب" : "Checkout" })).toBeDisabled();
    expect(posts).toEqual([]);
  });
}

test("adding twice in list view keeps the visible cart action and accessible name aligned", async ({ page }) => {
  await page.goto("/?category=electronics&sort=price-asc");
  await page.getByTestId("language").click();
  await page.getByRole("button", { name: "List view" }).press("Enter");
  const product = page.locator("#item-cases");
  const title = await product.getByRole("heading").innerText();
  const card = page.locator("article").filter({ has: product });
  const add = card.getByRole("button", { name: "Add to cart " + title, exact: true });
  await add.press("Enter");
  await expect(add).toHaveAccessibleDescription("In cart: 1");
  await add.press("Enter");
  await expect(add).toHaveAccessibleDescription("In cart: 2");
  await expect(add).toHaveText("Add to cart");
  await expect(card.locator("bdi").filter({ hasText: /^2$/ })).toBeVisible();
  const audit = await new AxeBuilder({ page }).include("main")
    .withRules(["label-content-name-mismatch"]).analyze();
  expect(audit.violations).toEqual([]);
});
