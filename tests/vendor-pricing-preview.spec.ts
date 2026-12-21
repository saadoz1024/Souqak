import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test.skip(
  process.env.SOUQAK_LOCAL_VENDOR_PRICING !== "1",
  "Requires the local Vendor pricing fixture",
);

for (const lang of ["ar", "en"] as const) {
  test(`reviews shipping and restores the raw pricing draft through history (${lang})`, async ({
    page,
    request,
    baseURL,
  }, testInfo) => {
    const path = `/vendor/pricing-preview?lang=${lang}`;
    expect((await request.get(path)).status()).toBe(404);
    const session = await page.request.post("/api/dashboard/session", {
      headers: { origin: baseURL! },
    });
    expect(session.status()).toBe(204);
    expect(
      (
        await page.request.get(path, {
          headers: { forwarded: "for=192.0.2.1" },
        })
      ).status(),
    ).toBe(404);

    const writes: string[] = [];
    const pageErrors: string[] = [];
    page.on("request", (entry) => {
      if (!["GET", "HEAD"].includes(entry.method())) writes.push(entry.url());
    });
    page.on("pageerror", (error) => pageErrors.push(error.message));
    await page.goto(path);
    const arabic = lang === "ar";
    const price = page.getByLabel(
      arabic ? "سعر البيع (ر.س.)" : "Selling price (SAR)",
    );
    const stock = page.getByLabel(
      arabic ? "الكمية المتاحة" : "Available quantity",
    );
    const next = page.getByRole("button", { name: arabic ? "التالي" : "Next" });
    const shipping = page.getByRole("heading", {
      name: arabic ? "معلومات الشحن" : "Shipping information",
    });
    const back = page.getByRole("button", { name: arabic ? "العودة" : "Back" });
    const rawPrice = arabic ? "٠٠٤٥٫٥٠" : "0045.50";
    const rawStock = arabic ? "٠٠" : "00";

    await expect(page.getByRole("main")).toHaveAttribute(
      "dir",
      arabic ? "rtl" : "ltr",
    );
    await price.fill("45.555");
    await stock.fill("-2");
    await next.click();
    await expect(price).toBeFocused();
    await expect(price).toHaveValue("45.555");
    await expect(stock).toHaveValue("-2");
    await expect(shipping).toHaveCount(0);
    await price.fill(rawPrice);
    await next.click();
    await expect(stock).toBeFocused();
    await expect(stock).toHaveAttribute("aria-invalid", "true");
    await stock.fill(rawStock);
    await next.focus();
    await page.keyboard.press("Enter");
    await expect(shipping).toBeFocused();
    expect(
      (await new AxeBuilder({ page }).include("main").analyze()).violations,
    ).toEqual([]);
    expect((await back.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    await page.screenshot({ path: testInfo.outputPath("shipping.png") });
    await back.click();
    await expect(next).toBeFocused();
    await expect(price).toHaveValue(rawPrice);
    await expect(stock).toHaveValue(rawStock);
    expect(
      (await new AxeBuilder({ page }).include("main").analyze()).violations,
    ).toEqual([]);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(page.viewportSize()!.width);
    await page.screenshot({ path: testInfo.outputPath("pricing.png") });

    await page.goForward();
    await expect(shipping).toBeFocused();
    await page.goBack();
    await expect(next).toBeFocused();
    await expect(price).toHaveValue(rawPrice);
    await expect(stock).toHaveValue(rawStock);
    await page.reload();
    await expect(price).toHaveValue("");
    await expect(stock).toHaveValue("");
    expect(writes).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
}
