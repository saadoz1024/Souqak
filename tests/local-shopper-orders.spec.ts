import { expect, test } from "@playwright/test";

const origin = "http://127.0.0.1:4372";
const orders = origin + "/local-shopper/orders";
const outcome = origin + "/local-shopper/checkout-outcome/attempt-a";
const orderApi = "**/api/local-shopper/orders";
const detailApi = "**/api/local-shopper/orders/order-a";
const checkoutApi = "**/api/local-shopper/checkout-outcome/attempt-a";

const optedIn = process.env.SOUQAK_LOCAL_SHOPPER === "1";

test("LS-B00 pages stay closed by default and to untrusted requests", async ({ request }) => {
  for (const url of [orders, orders + "/order-a", outcome]) {
    expect((await request.get(url)).status()).toBe(optedIn ? 200 : 404);
    for (const [name, value] of [["Origin", "https://outside.invalid"], ["Forwarded", "for=192.0.2.1"]]) {
      expect((await request.get(url, { headers: { [name]: value } })).status()).toBe(404);
    }
  }
});

for (const lang of ["ar", "en"] as const) {
  const en = lang === "en";
  const query = "?lang=" + lang;

  test("LS-B01 " + lang + " pinned routes deny direct entry", async ({ page }) => {
    test.skip(!optedIn, "Requires SOUQAK_LOCAL_SHOPPER=1.");
    for (const url of [orders, orders + "/order-a", outcome]) {
      await page.goto(url + query);
      const main = page.getByRole("main");
      await expect(main).toHaveAttribute("lang", lang);
      await expect(main).toHaveAttribute("dir", en ? "ltr" : "rtl");
      await expect(main).toContainText(en ? "This information is unavailable to you." : "هذه المعلومات غير متاحة لك.");
      await expect(main.getByText("order-a", { exact: true })).toBeHidden();
      await expect(main.getByText("attempt-a", { exact: true })).toBeHidden();
    }
  });

  test("LS-B02 " + lang + " intercepted UI shows authorized rows, selected status and empty", async ({ page }) => {
    test.skip(!optedIn, "Requires SOUQAK_LOCAL_SHOPPER=1.");
    let empty = false;
    await page.route(orderApi, (route) => route.fulfill({ json: { orders: empty ? [] : [{ id: "order-a" }] } }));
    await page.route(detailApi, (route) => route.fulfill({ json: { order: { id: "order-a", status: "shipped" } } }));
    await page.goto(orders + query);
    const row = page.getByRole("link", { name: "order-a", exact: true });
    await expect(row).toBeVisible();
    expect((await row.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    await row.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByText(en ? "Shipped" : "تم الشحن", { exact: false })).toBeVisible();
    empty = true;
    await page.getByRole("link", { name: en ? "Back to your orders" : "العودة إلى طلباتك" }).click();
    await expect(page.getByText(en ? "You have no orders." : "ليس لديك طلبات.")).toBeVisible();
    await expect(row).toBeHidden();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();
  });

  test("LS-B03 " + lang + " Back rechecks access with pending and denied data concealed", async ({ page }) => {
    test.skip(!optedIn, "Requires SOUQAK_LOCAL_SHOPPER=1.");
    let deny = false;
    let permitDenial: () => void = () => {};
    const holdDenial = new Promise<void>((resolve) => { permitDenial = resolve; });
    await page.route(orderApi, async (route) => {
      if (!deny) {
        await route.fulfill({ json: { orders: [{ id: "order-a" }] } });
        return;
      }
      await holdDenial;
      await route.fulfill({ status: 404, json: { error: "denied" }, headers: { "Cache-Control": "private, no-store" } });
    });
    await page.route(detailApi, (route) => route.fulfill({ json: { order: { id: "order-a", status: "processing" } } }));
    await page.goto(orders + query);
    const row = page.getByRole("link", { name: "order-a", exact: true });
    await row.click();
    await expect(page.getByRole("heading", { name: en ? "Order status" : "حالة الطلب" })).toBeVisible();
    deny = true;
    try {
      await page.goBack();
      await expect(page.getByText(en ? "Checking access…" : "جارٍ التحقق من صلاحية الوصول…")).toBeVisible();
      await expect(row).toBeHidden();
    } finally {
      permitDenial();
    }
    await expect(page.getByText(en ? "This information is unavailable to you." : "هذه المعلومات غير متاحة لك.")).toBeVisible();
    await expect(row).toBeHidden();
  });

  test("LS-B04 " + lang + " intercepted checkout states offer no submit action", async ({ page }) => {
    test.skip(!optedIn, "Requires SOUQAK_LOCAL_SHOPPER=1.");
    let status = "";
    await page.route(checkoutApi, (route) => route.fulfill({ json: { outcome: status } }));
    const expected = en ? {
      uncertain: "The checkout outcome is still unknown.",
      processing: "Checkout is still processing.",
      confirmed: "Your order is confirmed.",
      unavailable: "The checkout outcome is unavailable.",
    } : {
      uncertain: "نتيجة إتمام الشراء غير معروفة حتى الآن.",
      processing: "لا تزال عملية الشراء قيد المعالجة.",
      confirmed: "تم تأكيد طلبك.",
      unavailable: "نتيجة إتمام الشراء غير متاحة.",
    };
    for (const [state, copy] of Object.entries(expected)) {
      status = state;
      await page.goto(outcome + query);
      await expect(page.getByText(copy, { exact: true })).toBeVisible();
      await expect(page.getByRole("button")).toHaveCount(0);
    }
  });
}
