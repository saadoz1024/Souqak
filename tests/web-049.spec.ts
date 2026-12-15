import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

for (const lang of ["ar", "en"] as const) {
  test(`seller selection updates only the local basket estimate ${lang}`, async ({
    page,
    context,
  }) => {
    const ar = lang === "ar";
    const text = {
      apple: ar ? "متجر آبل" : "Apple Store",
      jilan: ar ? "متجر جيلان" : "Jilan Store",
      watch: ar ? "ساعة آبل الذكية" : "Apple Watch",
      phone: ar
        ? "آيفون 17 مع معالج A19، سعة 256 جيجابايت"
        : "Apple iPhone 17, 256 GB",
      perfume: ar
        ? "عطر زهري بلمسة من المسك، 100 مل"
        : "Floral musk perfume, 100 ml",
      estimate: ar ? "تقدير السلة" : "Basket estimate",
      subtotal: ar ? "المجموع الفرعي" : "Subtotal",
      savings: ar ? "التوفير" : "Savings",
      checkout: ar ? "إتمام الطلب" : "Checkout",
      currency: ar ? "ر.س" : "SAR",
    };
    const writes: string[] = [];
    context.on("request", (request) => {
      if (
        new URL(request.url()).pathname.startsWith("/api/") &&
        ["POST", "PUT", "PATCH", "DELETE"].includes(request.method())
      ) {
        writes.push(request.method());
      }
    });
    await page.addInitScript(() =>
      localStorage.setItem(
        "souqak.demo.v1",
        JSON.stringify({
          items: { iphone: 1, watch: 1, perfume: 1 },
          saved: ["airpods"],
        }),
      ),
    );
    await page.goto("/?product=iphone");
    if (!ar) await page.getByTestId("language").click();
    const cart = page.getByTestId("cart");
    await expect(cart).toHaveAttribute("data-count", "3");
    await cart.press("Enter");

    const dialog = page.getByRole("dialog");
    const estimate = dialog.getByRole("region", { name: text.estimate });
    const checkout = dialog.getByRole("button", { name: text.checkout });
    const apple = dialog.getByRole("group", { name: text.apple, exact: true });
    const jilan = dialog.getByRole("group", { name: text.jilan, exact: true });
    const appleSelect = apple.getByRole("checkbox", { name: text.apple });
    const jilanSelect = jilan.getByRole("checkbox", { name: text.jilan });
    const watch = apple.getByRole("group", { name: text.watch, exact: true });
    const watchSelect = watch.getByRole("checkbox", { name: text.watch });
    const phoneSelect = apple
      .getByRole("group", { name: text.phone, exact: true })
      .getByRole("checkbox", { name: text.phone });
    const perfumeSelect = jilan
      .getByRole("group", { name: text.perfume, exact: true })
      .getByRole("checkbox", { name: text.perfume });

    async function expectTotals(subtotal: string, savings: string) {
      await expect(estimate).toContainText(
        `${text.subtotal} ${subtotal} ${text.currency}`,
      );
      await expect(estimate).toContainText(
        `${text.savings} ${savings} ${text.currency}`,
      );
      await expect(checkout).toBeDisabled();
    }

    for (const checkbox of [
      appleSelect,
      jilanSelect,
      watchSelect,
      phoneSelect,
      perfumeSelect,
    ]) {
      await expect(checkbox).toBeChecked();
    }
    await expectTotals("5,747.00", "733.00");
    await watchSelect.press("Space");
    await expect(watchSelect).not.toBeChecked();
    await expect(watchSelect).toBeFocused();
    await expect(appleSelect).toHaveJSProperty("indeterminate", true);
    await expect(jilanSelect).toBeChecked();
    await expectTotals("4,248.00", "533.00");
    const axe = await new AxeBuilder({ page })
      .include("dialog[open]")
      .analyze();
    expect(axe.violations.map((violation) => violation.id)).toEqual([]);
    await watchSelect.press("Escape");
    await expect(cart).toBeFocused();
    await cart.press("Enter");
    await expect(appleSelect).toHaveJSProperty("indeterminate", true);

    await appleSelect.press("Space");
    await expect(watchSelect).toBeChecked();
    await expect(appleSelect).toHaveJSProperty("indeterminate", false);
    await appleSelect.press("Space");
    await expect(phoneSelect).not.toBeChecked();
    await expect(watchSelect).not.toBeChecked();
    await expect(perfumeSelect).toBeChecked();
    await expectTotals("349.00", "233.00");
    await jilanSelect.press("Space");
    await expectTotals("0.00", "0.00");
    await expect(cart).toHaveAttribute("data-count", "3");

    await watch
      .getByRole("button", { name: (ar ? "إزالة " : "Remove ") + text.watch })
      .press("Enter");
    await expect(watch).toHaveCount(0);
    await expect(cart).toHaveAttribute("data-count", "2");
    const other = await context.newPage();
    await other.goto("/?product=watch");
    await other.getByTestId("add-cart").click();
    await expect(watchSelect).toBeChecked();
    await expect(phoneSelect).not.toBeChecked();
    await expect(perfumeSelect).not.toBeChecked();
    await expect(appleSelect).toHaveJSProperty("indeterminate", true);
    await expectTotals("1,499.00", "200.00");
    await expect(cart).toHaveAttribute("data-count", "3");

    await watchSelect.press("Escape");
    await page.getByTestId("saved").press("Enter");
    await expect(
      page.getByRole("dialog").locator('a[href="?product=airpods"]').first(),
    ).toBeVisible();
    expect(writes).toEqual([]);
  });
}
