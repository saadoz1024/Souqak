import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const path = "/supplier/home?tab=factories";
const localSupplier = process.env.SOUQAK_LOCAL_SUPPLIER_UI === "1";
const product = "Synthetic cartons";
const description = "Synthetic corrugated specifications";
const delivery = "2028-02-29";
const packaging = "Synthetic recycled packaging";
const notes = "Synthetic handling instructions";
const additionalNotes = "Synthetic project notes\nملاحظات تجريبية عن المشروع";

function fields(page: Page) {
  return {
    product: page.getByTestId("sup-017-product-type"),
    description: page.getByTestId("sup-017-description"),
    quantity: page.getByTestId("sup-017-quantity"),
    additionalNotes: page.getByTestId("s017-additional-notes"),
    delivery: page.getByTestId("sup-019-delivery"),
    packaging: page.getByTestId("sup-019-packaging"),
    notes: page.getByTestId("sup-019-notes"),
  };
}

async function openDraft(page: Page, index = 0) {
  await page.getByTestId("factory-open").nth(index).press("Enter");
  await page.getByTestId("sup-016-start").press("Enter");
}

async function next(page: Page) {
  await page.locator('form button[type="submit"]').press("Enter");
}

async function expectBlankDraft(page: Page) {
  const input = fields(page);
  await expect(input.product).toHaveValue("");
  await expect(input.description).toHaveValue("");
  await expect(input.quantity).toHaveValue("");
  await next(page);
  await expect(input.product).toBeFocused();
  await input.product.fill(product);
  await input.description.fill(description);
  await input.quantity.fill("25");
  await next(page);
  await expect(input.additionalNotes).toHaveValue("");
  await next(page);
  await expect(input.delivery).toHaveValue("");
  await expect(input.packaging).toHaveValue("");
  await expect(input.notes).toHaveValue("");
  await expect(page.getByTestId("sup-020-review")).toHaveCount(0);
}

test.skip(!localSupplier, "Requires the loopback Supplier UI fixture");

for (const lang of ["ar", "en"] as const) {
  test(`SUP-017/019 keeps a local draft through validation and Review/Edit in ${lang}`, async ({ page }, info) => {
    const errors: string[] = [];
    const posts: Array<{ path: string; body: string | null }> = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("request", request => {
      if (request.method() === "POST") {
        posts.push({ path: new URL(request.url()).pathname, body: request.postData() });
      }
    });
    const listing = page.waitForResponse(response =>
      new URL(response.url()).pathname === "/api/dashboard" &&
      response.request().postDataJSON()?.action === "supplier.factories.read");
    await page.goto(path);
    expect((await listing).status()).toBe(200);
    const explore = page.getByTestId("supplier-explore");
    if (await explore.getAttribute("lang") !== lang) await page.getByTestId("language").click();
    await openDraft(page);
    const editor = page.getByTestId("supplier-frame-s016");
    await expect(editor).toHaveAttribute("dir", lang === "ar" ? "rtl" : "ltr");
    await expect(editor.locator("h2")).toBeFocused();
    const initialPosts = posts.slice();
    const input = fields(page);
    await input.product.fill(product);
    await input.description.fill(description);
    await input.quantity.fill("2.5");
    await next(page);
    await expect(input.quantity).toBeFocused();
    await expect(input.quantity).toHaveAttribute("aria-invalid", "true");
    await expect(input.product).toHaveValue(product);
    await expect(input.description).toHaveValue(description);
    const quantity = lang === "ar" ? "٢٥" : "25";
    await input.quantity.fill(quantity);
    await next(page);
    const documents = page.getByTestId("supplier-frame-s017");
    await expect(documents).toBeVisible();
    await expect(input.additionalNotes).toHaveAccessibleName(lang === "ar" ? "ملاحظات إضافية" : "Additional notes");
    await expect(input.additionalNotes).toHaveAttribute("placeholder",
      lang === "ar" ? "اكتب ملاحظاتك هنا ..." : "Write your notes here ...");
    await expect(input.additionalNotes).toHaveValue("");
    const back = page.getByRole("button", { name: lang === "ar" ? "العودة" : "Back", exact: true });
    await expect(documents.locator("h2")).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(input.additionalNotes).toBeFocused();
    expect(await input.additionalNotes.evaluate(element => element.matches(":focus-visible"))).toBe(true);
    expect(await input.additionalNotes.evaluate(element => element.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
    await input.additionalNotes.fill(additionalNotes);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const accessibility = await new AxeBuilder({ page }).include('[data-testid="supplier-frame-s017"]').analyze();
    expect(accessibility.violations).toEqual([]);
    await page.screenshot({ path: info.outputPath("s017-additional-notes.png"), fullPage: true });
    await back.press("Enter");
    await expect(input.quantity).toHaveValue(quantity);
    await next(page);
    await expect(input.additionalNotes).toHaveValue(additionalNotes);
    await next(page);
    await input.delivery.fill(delivery);
    await input.packaging.fill(packaging);
    await input.notes.fill(notes);
    await back.press("Enter");
    await expect(input.additionalNotes).toHaveValue(additionalNotes);
    await next(page);
    await expect(input.notes).toHaveValue(notes);
    await next(page);

    const review = page.getByTestId("sup-020-review");
    await expect(review.getByRole("heading")).toBeFocused();
    for (const value of [product, description, packaging, notes]) await expect(review).toContainText(value);
    await expect(review.getByTestId("sup-019-reviewed-delivery")).toHaveText(
      new Intl.DateTimeFormat(lang === "ar" ? "ar-SA-u-ca-gregory" : "en", {
        dateStyle: "medium", timeZone: "UTC",
      }).format(new Date(delivery)),
    );
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath("draft-review.png") });
    await page.getByTestId("sup-020-edit").press("Enter");
    await expect(input.product).toHaveValue(product);
    await expect(input.description).toHaveValue(description);
    await expect(input.quantity).toHaveValue(quantity);
    await next(page);
    await expect(input.additionalNotes).toHaveValue(additionalNotes);
    await next(page);
    await expect(input.delivery).toHaveValue(delivery);
    await expect(input.packaging).toHaveValue(packaging);
    await expect(input.notes).toHaveValue(notes);
    await page.getByTestId("sup-020-cancel").press("Enter");
    await expect(page.getByTestId("sup-016-start")).toBeFocused();
    await page.getByTestId("factory-back").press("Enter");
    await expect(page.getByTestId("factory-open").first()).toBeFocused();
    await openDraft(page, 1);
    await expectBlankDraft(page);
    expect(posts).toEqual(initialPosts);
    expect(errors).toEqual([]);
  });
}

test("replacing the real session removes the previous draft and requires explicit restart", async ({ page, browser }) => {
  const sessionPath = "/api/dashboard/session";
  const bootstrap = page.waitForResponse(response =>
    new URL(response.url()).pathname === sessionPath && response.request().method() === "POST");
  await page.goto(path);
  const first = await bootstrap;
  expect(first.status()).toBe(204);
  await openDraft(page);
  const input = fields(page);
  await input.product.fill(product);
  await input.description.fill(description);
  await input.quantity.fill("25");
  await next(page);
  await input.additionalNotes.fill(additionalNotes);

  const origin = new URL(page.url()).origin;
  const second = await browser.newContext({ baseURL: origin });
  try {
    const replacement = await second.request.post(sessionPath, { headers: { origin } });
    expect(replacement.status()).toBe(204);
    const instance = replacement.headers()["x-session-instance"];
    expect(instance).toBeTruthy();
    expect(instance === await first.headerValue("X-Session-Instance")).toBe(false);
    await page.context().addCookies(await second.cookies(origin));

    const recheck = page.waitForResponse(response =>
      new URL(response.url()).pathname === sessionPath && response.request().method() === "GET");
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    const checked = await recheck;
    expect(checked.status()).toBe(204);
    expect(await checked.headerValue("X-Session-Instance") === instance).toBe(true);
    const restart = page.getByTestId("restart-session");
    await expect(restart).toBeVisible();
    await expect(input.additionalNotes).toHaveCount(0);
    await expect(page.getByTestId("factory-card")).toHaveCount(0);

    const freshListing = page.waitForResponse(response =>
      new URL(response.url()).pathname === "/api/dashboard" &&
      response.request().postDataJSON()?.action === "supplier.factories.read");
    await restart.click();
    const listing = await freshListing;
    expect(listing.status()).toBe(200);
    expect(await listing.request().headerValue("X-Session-Instance") === instance).toBe(true);
    await openDraft(page);
    await expectBlankDraft(page);
  } finally {
    await second.close();
  }
});
