import { choose } from "./choose";
import { test, expect, type Page, type TestInfo } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
async function openFilters(page: Page) {
  const toggle = page.getByTestId("filter-switch");
  await expect(toggle).toBeAttached();
  if (
    (await toggle.isVisible()) &&
    (await toggle.getAttribute("aria-expanded")) === "false"
  ) {
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
  }
}
async function inspect(page: Page, info: TestInfo, name: string) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(
      Array.from(document.images, async (img) => {
        img.loading = "eager";
        await img.decode();
      }),
    );
  });
  await page.screenshot({
    path: info.outputPath(name + ".png"),
    fullPage: true,
  });
  const findings = await new AxeBuilder({ page }).analyze();
  expect
    .soft(
      findings.violations.map((v) => [
        v.id,
        v.nodes.slice(0, 3).map((n) => n.target),
      ]),
    )
    .toEqual([]);
  expect
    .soft(
      await page.evaluate(
        () => document.documentElement.scrollWidth - innerWidth,
      ),
    )
    .toBeLessThanOrEqual(0);
  if (info.project.name === "phone") {
    const small = await page
      .locator(
        "button:visible,select:visible,input:visible,a:visible:not(.skip)",
      )
      .evaluateAll((items) =>
        items
          .filter((e) => {
            const r = e.getBoundingClientRect();
            return r.width < 44 || r.height < 44;
          })
          .map((e) => e.outerHTML.slice(0, 78)),
      );
    expect.soft(small).toEqual([]);
  }
}
for (const lang of ["ar", "en"]) {
  test("screens and keyboard navigation in " + lang, async ({ page }, info) => {
    test.setTimeout(70000);
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text());
    });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    if (lang === "en") await page.getByTestId("language").click();
    await inspect(page, info, "home");
    const search = page.getByTestId("search");
    await search.focus();
    await page.keyboard.insertText("آيفون");
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("product-link").first()).toContainText(
      lang === "ar" ? "آيفون" : "iPhone",
    );
    await page.getByTestId("reset").click();
    await openFilters(page);
    await choose(page,"filter-category","electronics");
    await page.locator("aside input[name=min]").fill("99.00");
    await page.locator("aside form button.primary").click();
    await choose(page,"sort-products","price-asc");
    await expect(page.getByTestId("sort")).toHaveValue("price-asc");
    await inspect(page, info, "results");
    const product = page.locator("#item-iphone");
    await product.focus();
    await product.evaluate((e) => e.scrollIntoView({ block: "center" }));
    const y = await page.evaluate(() => scrollY);
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("product-title")).toBeVisible();
    await inspect(page, info, "detail");
    await page.locator(".gallery .save").click();
    await page.getByTestId("add-cart").click();
    await page.goBack();
    await expect(product).toBeFocused();
    await expect(page.getByTestId("sort")).toHaveValue("price-asc");
    await expect(page.locator("aside input[name=min]")).toHaveValue("99.00");
    await expect(page.locator("aside select[name=category]")).toHaveValue(
      "electronics",
    );
    expect(Math.abs((await page.evaluate(() => scrollY)) - y)).toBeLessThan(3);
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("lang", lang);
    await expect(page.locator("html")).toHaveAttribute(
      "dir",
      lang === "ar" ? "rtl" : "ltr",
    );
    await expect(page.getByTestId("cart")).toHaveAttribute("data-count", "1");
    await page.getByTestId("saved").click();
    await expect(page.locator("dialog")).toContainText(
      lang === "ar" ? "آيفون" : "iPhone",
    );
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("saved")).toBeFocused();
    await page.locator("article").first().locator(".purchase button").click();
    const cart = page.getByTestId("cart");
    await cart.focus();
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog");
    await expect(dialog).toHaveAccessibleName(
      lang === "ar" ? "سلة التسوق" : "Shopping cart",
    );
    await expect(dialog.getByTestId("cart-item")).toHaveCount(2);
    await inspect(page, info, "cart");
    for (let i = 0; i < 3; i++) {
      await page.keyboard.press("Tab");
      await expect(dialog.locator(":focus")).toHaveCount(1);
    }
    const line = dialog.getByRole("group", { name: /iPhone 17|آيفون 17/ });
    await line.locator(".stepper button").last().click();
    await expect(cart).toHaveAttribute("data-count", "3");
    await line.locator("button.icon").click();
    await expect(cart).toHaveAttribute("data-count", "1");
    await dialog.locator(".feedback button").click();
    await expect(cart).toHaveAttribute("data-count", "3");
    await page.keyboard.press("Escape");
    await expect(cart).toBeFocused();
    expect(errors).toEqual([]);
  });
}
test("unavailable storage keeps changes in memory", async ({ page }) => {
  await page.addInitScript(() =>
    Object.defineProperty(window, "localStorage", {
      get: () => {
        throw Error("blocked");
      },
    }),
  );
  await page.goto("/?product=iphone");
  await expect(page.locator("main").getByRole("alert")).toBeVisible();
  await page.getByTestId("add-cart").click();
  await expect(page.getByTestId("cart")).toHaveAttribute("data-count", "1");
  await page.locator(".gallery .save").click();
  await page.locator('nav a[href="?shop=1"]').click();
  await openFilters(page);
  await page.locator("aside input[name=min]").fill("99");
  await page.locator("aside form button.primary").click();
  await expect(page).toHaveURL(/min=99/);
  await expect(page.getByTestId("cart")).toHaveAttribute("data-count", "1");
  await page.getByTestId("cart").click();
  await expect(page.getByTestId("cart-item")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.goBack();
  await expect(page).toHaveURL(/shop=1/);
  await page.getByTestId("saved").click();
  await expect(page.locator("dialog article")).toHaveCount(1);
});
test("invalid filters and product ids recover and halala boundaries stay inclusive", async ({
  page,
}) => {
  await page.goto("/?min=100&max=2");
  await expect(page.locator("main").getByRole("alert")).toBeVisible();
  await expect(page.locator("aside input[name=min]")).toHaveValue("100");
  await page.goto("/?min=abc");
  await expect(page.locator("aside input[name=min]")).toHaveValue("abc");
  await expect(page.locator("aside input[name=min]")).toBeFocused();
  await page.goto("/?min=14.95&max=14.95");
  await expect(page.getByTestId("product-price")).toHaveAttribute(
    "data-halalas",
    "1495",
  );
  await page.goto("/?product=unknown");
  await expect(page.getByTestId("add-cart")).toHaveCount(0);
  await page.locator("main a").click();
  const main = page.getByRole("main");
  const heading = main.getByRole("heading", { level: 1 });
  const cards = main.getByTestId("product-link");
  const nav = main.getByRole("navigation", { name: /^(صفحات النتائج|Result pages)$/ });
  const nextPage = nav.getByRole("link", { name: /^(التالي|Next)$/ });
  const previousPage = nav.getByRole("link", { name: /^(السابق|Previous)$/ });
  const first = [
    "airpods", "perfume", "chair", "sweater", "goodlands", "hoodie",
    "vacuum", "dove", "iphone", "watch", "cases", "charger",
  ];
  const last = ["ipad", "baby", "dairy", "produce", "frozen", "snacks", "home"];
  const identities = () => cards.evaluateAll((links) =>
    links.map((link) => new URL((link as HTMLAnchorElement).href).searchParams.get("product")),
  );

  await expect(heading).toContainText("(19)");
  await expect(cards).toHaveCount(12);
  await expect.poll(identities).toEqual(first);
  await expect(nav.getByRole("button", { name: /^(السابق|Previous)$/ })).toBeDisabled();
  await expect(nextPage).toHaveAttribute("href", "?shop=1&page=2");
  const seenFirst = await identities();

  await nextPage.press("Enter");
  await expect(page).toHaveURL(/\?shop=1&page=2$/);
  await expect(heading).toBeFocused();
  await expect(heading).toContainText("(19)");
  await expect(cards).toHaveCount(7);
  await expect.poll(identities).toEqual(last);
  await expect(previousPage).toHaveAttribute("href", "?shop=1");
  await expect(nav.getByRole("button", { name: /^(التالي|Next)$/ })).toBeDisabled();
  const seen = [...seenFirst, ...(await identities())];
  expect(seen).toEqual([...first, ...last]);
  expect(new Set(seen).size).toBe(19);

  await page.goBack();
  await expect(page).toHaveURL(/\?shop=1$/);
  await expect.poll(identities).toEqual(first);
  await expect(nextPage).toBeFocused();
  await page.goForward();
  await expect(page).toHaveURL(/\?shop=1&page=2$/);
  await expect.poll(identities).toEqual(last);
  await expect(heading).toBeFocused();

  await openFilters(page);
  await main.locator('aside input[name="min"]').fill("99");
  await main.locator("aside form button.primary").click();
  await expect(page).toHaveURL(/\?min=99$/);
  await expect(heading).toContainText("(11)");
  await expect.poll(identities).toEqual([
    "airpods", "perfume", "chair", "sweater", "hoodie", "vacuum",
    "iphone", "watch", "cases", "charger", "ipad",
  ]);
  await expect(nav).toHaveCount(0);
});

test("Arabic decimal prices", async ({ page }) => {
  const value = "\u0661\u0664\u066b\u0669\u0665";
  await page.goto("/?" + new URLSearchParams({ min: value, max: value }));
  await expect(page.getByTestId("product-price")).toHaveAttribute(
    "data-halalas",
    "1495",
  );
});
test("saved dialog and listing have unique anchors", async ({ page }) => {
  await page.goto("/?q=iPhone");
  await page.locator(".save").first().click();
  await page.getByTestId("saved").click();
  await expect(page.locator("dialog article")).toHaveCount(1);
  const ids = await page
    .locator("[id]")
    .evaluateAll((items) => items.map((e) => e.id));
  expect(new Set(ids).size).toBe(ids.length);
});
test("hero leaves text clear of the visible phone artwork", async ({
  page,
}) => {
  await page.goto("/");
  for (const rtl of [true, false]) {
    const gap = await page.evaluate((rtl) => {
      const photo = document
        .querySelector(".heroPhone")!
        .getBoundingClientRect();
      const text = document
        .querySelector(".heroCopy p")!
        .getBoundingClientRect();
      return rtl
        ? text.left - (photo.right - photo.width * 0.11)
        : photo.left + photo.width * 0.11 - text.right;
    }, rtl);
    expect.soft(gap).toBeGreaterThan(0);
    await page.getByTestId("language").click();
  }
});
test("Arabic input survives sort and search refinement", async ({ page }) => {
  await page.goto("/?shop=1");
  await openFilters(page);
  const min = page.locator("aside input[name=min]");
  await min.fill("١٤٫٩٥");
  await choose(page,"sort-products","price-asc");
  await expect(min).toHaveValue("١٤٫٩٥");
  await page.locator("aside input[name=max]").fill("١٤٫٩٥");
  await page.locator('#brand-options [data-brand="Goodlands"]').click();
  await page.locator("aside form button.primary").click();
  // The previous list can still be mounted while the route changes. Assert
  // the full result set before using a strict single-price locator.
  await expect(page.getByTestId("product-price")).toHaveCount(1);
  await expect(page.locator("#item-goodlands")).toBeVisible();
  await expect(page.getByTestId("product-price")).toHaveAttribute(
    "data-halalas",
    "1495",
  );
  await page.getByTestId("search").fill("Goodlands");
  await page.getByTestId("search").press("Enter");
  await expect(page).toHaveURL(url => url.searchParams.get("q") === "Goodlands");
  await expect(page.locator("#item-goodlands")).toBeVisible();
  await expect(page.getByTestId("product-price")).toHaveCount(1);
  await expect(page.getByTestId("product-price")).toHaveAttribute("data-halalas", "1495");
  await expect(min).toHaveValue("١٤٫٩٥");
  await expect(page.locator("aside input[name=max]")).toHaveValue("١٤٫٩٥");
  await expect(page.getByTestId("sort")).toHaveValue("price-asc");
  await expect(page.locator("aside select[name=brand]")).toHaveValue(
    "Goodlands",
  );
});
test("updates in another tab preserve cart and invalidate stale undo", async ({
  page,
  context,
}) => {
  const other = await context.newPage();
  await page.goto("/?product=iphone");
  await other.goto("/?product=watch");
  await page.getByTestId("add-cart").click();
  await other.locator(".gallery .save").click();
  await page.reload();
  await expect(page.getByTestId("cart")).toHaveAttribute("data-count", "1");
  await page.getByTestId("add-cart").click();
  await expect(other.getByTestId("cart")).toHaveAttribute("data-count", "2");
  await expect(other.locator(".feedback")).toHaveCount(0);
  await page.getByTestId("saved").click();
  await expect(page.locator("dialog article")).toHaveCount(1);
});
test("handset, amount and subtotal persist after reload", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("language").click();
  await page.getByTestId("search").fill("iPhone");
  await page.getByTestId("search").press("Enter");
  await page.locator("#item-iphone").click();
  await page.locator(".stepper button").last().click();
  await page.getByTestId("add-cart").click();
  await page.reload();
  await expect(page.getByTestId("cart")).toHaveAttribute("data-count", "2");
  await page.getByTestId("cart").click();
  await expect(page.getByTestId("cart-item")).toContainText("Apple iPhone 17");
  await expect(page.getByRole("dialog")).toContainText("Subtotal 7,798.00 SAR");
});
test("Undo ignores key order across cart and favorites", async ({ page }) => {
  await page.goto("/?category=electronics");
  const watch = page.locator("article:has(#item-watch)");
  const phone = page.locator("article:has(#item-iphone)");
  const undo = page.locator("main .feedback button");
  await watch.locator(".purchase button").click();
  await phone.locator(".purchase button").click();
  await expect(page.getByTestId("cart")).toHaveAttribute("data-count", "2");
  await undo.click();
  await expect
    .soft(page.getByTestId("cart"))
    .toHaveAttribute("data-count", "1");
  await watch.locator(".save").click();
  await phone.locator(".save").click();
  await undo.click();
  await expect(phone.locator(".save")).toHaveAttribute("aria-pressed", "false");
  await expect(watch.locator(".save")).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  await expect(page.getByTestId("cart")).toHaveAttribute("data-count", "1");
  await expect(watch.locator(".save")).toHaveAttribute("aria-pressed", "true");
});
