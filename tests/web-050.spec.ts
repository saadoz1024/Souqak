import { expect, test } from "@playwright/test";

const copy = {
  en: {
    region: "Basket estimate",
    subtotal: "Subtotal",
    savings: "Savings",
    shipping: "Shipping",
    tax: "Tax",
    final: "Final total",
    unavailable: "Unavailable",
    checkout: "Checkout",
    increase: "Increase quantity",
    currency: "SAR",
    watch: "Apple Watch",
  },
  ar: {
    region: "تقدير السلة",
    subtotal: "المجموع الفرعي",
    savings: "التوفير",
    shipping: "الشحن",
    tax: "الضريبة",
    final: "الإجمالي النهائي",
    unavailable: "غير متاح",
    checkout: "إتمام الطلب",
    increase: "زيادة الكمية",
    currency: "ر.س",
    watch: "ساعة آبل الذكية",
  },
};

for (const lang of ["ar", "en"] as const) {
  test("basket estimates keep unquoted charges unavailable " + lang, async ({ page }) => {
    const text = copy[lang];
    const apiWrites: string[] = [];
    page.on("request", (request) => {
      if (new URL(request.url()).pathname.startsWith("/api/") &&
          ["POST", "PUT", "PATCH", "DELETE"].includes(request.method())) {
        apiWrites.push(request.method());
      }
    });
    await page.addInitScript(() => {
      localStorage.setItem(
        "souqak.demo.v1",
        JSON.stringify({
          items: { iphone: 2, watch: 1 },
          saved: ["airpods"],
        }),
      );
    });
    await page.goto("/?product=iphone");
    if (lang === "en") await page.getByTestId("language").click();
    const cart = page.getByTestId("cart");
    await expect(cart).toHaveAttribute("data-count", "3");
    await cart.press("Enter");
    const dialog = page.getByRole("dialog");
    const checkout = dialog.getByRole("button", { name: text.checkout });
    await expect(checkout).toBeDisabled();
    await expect(dialog).toContainText(text.subtotal);
    await expect(dialog).toContainText(`9,297.00 ${text.currency}`);

    const estimate = dialog.getByRole("region", { name: text.region });
    const row = (label: string, amount: string) => {
      const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return new RegExp(escape(label) + "\\s*:?\\s*" + escape(amount), "i");
    };
    async function expectEstimate(subtotal: string, savings: string) {
      await expect(estimate).toContainText(row(text.subtotal, `${subtotal} ${text.currency}`));
      await expect(estimate).toContainText(row(text.savings, `${savings} ${text.currency}`));
      for (const charge of [text.shipping, text.tax, text.final]) {
        await expect(estimate).toContainText(row(charge, text.unavailable));
      }
      await expect(estimate).not.toContainText(/\bfree\b|مجان[ًاي]/i);
      await expect(checkout).toBeDisabled();
      expect(apiWrites).toEqual([]);
    }

    await expectEstimate("9,297.00", "800.00");
    await dialog.getByRole("group", { name: text.watch }).getByRole("button", { name: text.increase }).press("Enter");
    await expect(cart).toHaveAttribute("data-count", "4");
    await expectEstimate("10,796.00", "1,000.00");
  });
}
