import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

for (const lang of ["ar", "en"] as const) {
  test("previews and explicitly copies a guest permalink in " + lang, async ({
    page, context, browser, baseURL, viewport, isMobile, hasTouch,
  }, testInfo) => {
    const ar = lang === "ar";
    const expected = new URL("/product/iphone?lang=" + lang, baseURL).href;
    await context.addCookies([{ name: "souqak-lang", value: lang, url: baseURL! }]);
    await page.addInitScript(() => {
      const writes: string[] = [];
      Object.defineProperty(window, "clipboardWrites", { value: writes });
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: { writeText: async (value: string) => { writes.push(value); } },
      });
    });
    await page.goto("/?product=iphone&source=synthetic#marker");
    const share = page.getByRole("button", { name: ar ? "مشاركة المنتج" : "Share product" });
    const dialog = page.getByRole("dialog", { name: ar ? "مشاركة المنتج" : "Share product" });
    const url = dialog.getByRole("textbox", { name: ar ? "رابط المنتج" : "Product link" });
    const close = dialog.getByRole("button", { name: ar ? "إغلاق" : "Close" });
    const copy = dialog.getByRole("button", { name: ar ? "نسخ الرابط" : "Copy link" });
    const destinations = ar
      ? ["واتساب", "إنستغرام", "فيسبوك", "X (تويتر)", "ماسنجر", "لينكد إن"]
      : ["WhatsApp", "Instagram", "Facebook", "X (Twitter)", "Messenger", "LinkedIn"];
    const externalRequests: string[] = [];
    page.on("request", (request) => {
      if (new URL(request.url()).origin !== baseURL) externalRequests.push(request.url());
    });
    await share.press("Enter");
    await expect(dialog).toHaveAttribute("dir", ar ? "rtl" : "ltr");
    await expect(close).toBeFocused();
    await expect(url).toHaveValue(expected);
    await expect(url).toHaveAttribute("readonly", "");
    await expect(url).toHaveAttribute("dir", "ltr");
    for (const button of [share, close, copy]) {
      expect((await button.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    }
    for (const name of destinations) {
      await expect(dialog.getByRole("button", { name, exact: true })).toBeDisabled();
    }
    expect((await new AxeBuilder({ page }).include("dialog[open]").analyze()).violations).toEqual([]);
    expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath("share-dialog.png") });
    expect(await page.evaluate(() => Reflect.get(window, "clipboardWrites"))).toEqual([]);
    await close.click();
    await expect(dialog).toBeHidden();
    await expect(share).toBeFocused();
    expect(externalRequests).toEqual([]);

    await share.press("Space");
    await copy.press("Enter");
    await expect(dialog.getByRole("status")).toHaveText(ar ? "تم نسخ الرابط." : "Link copied.");
    expect(await page.evaluate(() => Reflect.get(window, "clipboardWrites"))).toEqual([expected]);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(share).toBeFocused();

    const guest = await browser.newContext({ baseURL, viewport, isMobile, hasTouch });
    try {
      const fresh = await guest.newPage();
      expect((await fresh.goto(expected))?.status()).toBe(200);
      await expect(fresh).toHaveURL(expected);
      await expect(fresh.getByTestId("product-title")).toBeVisible();
      await fresh.getByRole("button", { name: ar ? "مشاركة المنتج" : "Share product" }).click();
      await expect(fresh.getByRole("dialog").getByRole("textbox")).toHaveValue(expected);
      await fresh.keyboard.press("Escape");
      await fresh.locator("#footer-shop").click();
      await expect(fresh).toHaveURL(new URL("/?shop=1", baseURL).href);
    } finally {
      await guest.close();
    }
  });
}

for (const failure of ["denied", "missing"] as const) {
  test("offers a manual selection after clipboard access is " + failure, async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: "souqak-lang", value: "en", url: baseURL! }]);
    await page.addInitScript((state) => {
      Object.defineProperty(navigator, "clipboard", {
        value: state === "missing" ? undefined : {
          writeText: async () => { throw new DOMException("Denied", "NotAllowedError"); },
        },
      });
    }, failure);
    await page.goto("/?product=iphone");
    await page.getByRole("button", { name: "Share product" }).click();
    const dialog = page.getByRole("dialog", { name: "Share product" });
    await dialog.getByRole("button", { name: "Copy link" }).click();
    await expect(dialog.getByRole("status")).toHaveText("Select and copy the link manually.");
    const field = dialog.getByRole("textbox", { name: "Product link" });
    await expect(field).toBeFocused();
    expect(await field.evaluate((input: HTMLInputElement) =>
      input.value.slice(input.selectionStart!, input.selectionEnd!),
    )).toBe(new URL("/product/iphone?lang=en", baseURL).href);
  });
}

test("session-only and restricted products cannot be shared", async ({ page, context, baseURL }) => {
  const session = await context.request.post("/api/dashboard/session", {
    headers: { Origin: baseURL! },
  });
  expect(session.status()).toBe(204);
  expect((await context.request.post("/api/dashboard", {
    headers: { Origin: baseURL!, "X-Session-Instance": session.headers()["x-session-instance"] },
    data: { action: "vendor.catalog.publish", id: "p1" },
  })).status()).toBe(200);

  await page.goto("/?product=cup");
  await expect(page.getByTestId("product-title")).toBeVisible();
  await expect(page.getByRole("button", { name: "مشاركة المنتج" })).toHaveCount(0);
  const publicLink = await context.request.get("/product/iphone?lang=en&product=cup");
  expect(publicLink.status()).toBe(200);
  expect(await publicLink.text()).not.toContain("Blue ceramic mug");
  for (const slug of ["cup", "draft-demo", "inactive-demo", "missing-demo"]) {
    const response = await context.request.get("/product/" + slug + "?lang=en");
    expect(response.status()).toBe(404);
    expect(await response.text()).not.toMatch(/restricted-fixture-marker|data-testid="product-title"/);
  }
});

for (const lang of ["ar", "en"] as const) {
  test("copies to Chrome clipboard and opens the guest listing in " + lang, async ({
    page, context, browser, baseURL, viewport, isMobile, hasTouch,
  }) => {
    const ar = lang === "ar";
    await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: baseURL! });
    await context.addCookies([{ name: "souqak-lang", value: lang, url: baseURL! }]);
    await page.goto("/?product=iphone&source=synthetic#marker");
    const productName = await page.getByTestId("product-title").innerText();
    const share = page.getByRole("button", { name: ar ? "مشاركة المنتج" : "Share product" });
    await share.focus();
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("button", { name: ar ? "إغلاق" : "Close" })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(dialog.getByRole("textbox")).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(dialog.getByRole("button", { name: ar ? "نسخ الرابط" : "Copy link" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(dialog.getByRole("status")).toHaveText(ar ? "تم نسخ الرابط." : "Link copied.");
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    await expect(dialog.getByRole("textbox")).toHaveValue(copied);
    const url = new URL(copied);
    expect(url.origin).toBe(baseURL);
    expect(url.pathname).toBe("/product/iphone");
    expect(url.hash).toBe("");
    expect([...url.searchParams]).toEqual([["lang", lang]]);
    await page.keyboard.press("Escape");
    await expect(share).toBeFocused();

    const guest = await browser.newContext({ baseURL, viewport, isMobile, hasTouch });
    try {
      const fresh = await guest.newPage();
      expect((await fresh.goto(copied))?.status()).toBe(200);
      await expect(fresh.getByTestId("product-title")).toHaveText(productName);
      await expect(fresh.locator("html")).toHaveAttribute("lang", lang);
      await expect(fresh.locator("html")).toHaveAttribute("dir", ar ? "rtl" : "ltr");
    } finally {
      await guest.close();
    }
  });
}
