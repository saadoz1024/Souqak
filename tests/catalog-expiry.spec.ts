import { expect, test, type Page } from "@playwright/test";

async function readDevice(page: Page) {
  return page.evaluate(
    () =>
      new Promise<string>((resolve, reject) => {
        const key = "souqak.demo.v1";
        const db = indexedDB.open(key);
        db.onerror = () => reject(db.error);
        db.onsuccess = () => {
          const request = db.result
            .transaction("guest")
            .objectStore("guest")
            .get(key);
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
          db.result.close();
        };
      }),
  );
}

for (const lang of ["ar", "en"]) {
  test(
    "an open cart loses expired products and stale Undo without a storage write " +
      lang,
    async ({ page, context, baseURL }) => {
      const headers = { Origin: baseURL! };
      const session = await context.request.post("/api/dashboard/session", {
        headers,
      });
      expect(session.status()).toBe(204);
      expect(
        (
          await context.request.post("/api/dashboard", {
            headers: {
              ...headers,
              "X-Session-Instance": session.headers()["x-session-instance"],
            },
            data: { action: "vendor.catalog.publish", id: "p1" },
          })
        ).status(),
      ).toBe(200);
      await page.addInitScript(() => {
        localStorage.setItem(
          "souqak.demo.v1",
          JSON.stringify({
            items: { iphone: 1, cup: 1 },
            saved: ["iphone", "cup"],
          }),
        );
      });
      await page.goto("/?shop=1");
      if (lang === "en") await page.getByTestId("language").click();
      const cart = page.getByTestId("cart");
      await expect(cart).toHaveAttribute("data-count", "2");
      await cart.press("Enter");
      const modal = page.getByRole("dialog");
      const lines = modal.getByTestId("cart-item");
      const cup = lines.filter({ has: page.locator('a[href="?product=cup"]') });
      await cup.locator(".stepper button").last().press("Enter");
      await expect(cart).toHaveAttribute("data-count", "3");
      const undo = modal.locator(".feedback button");
      await undo.focus();
      const raw = await readDevice(page);
      expect(JSON.parse(raw).items.cup).toBe(2);
      await context.clearCookies({ name: /^souqak-dashboard-preview-/ });
      // Trigger the same server refresh as session expiry, preserving the tab.
      await page.evaluate(() => {
        const channel = new BroadcastChannel("souqak-catalog");
        channel.postMessage("refresh");
        channel.close();
      });
      await expect(lines).toHaveCount(1);
      await expect(cart).toHaveAttribute("data-count", "1");
      await expect(lines.locator("a")).toHaveAttribute(
        "href",
        "?product=iphone",
      );
      const ar = lang === "ar";
      const estimate = modal.getByRole("region", {
        name: ar ? "تقدير السلة" : "Basket estimate",
        exact: true,
      });
      const subtotal = estimate.locator("dl > div").filter({
        has: page.getByText(ar ? "المجموع الفرعي" : "Subtotal", { exact: true }),
      });
      await expect(subtotal.locator("dd")).toHaveText(
        ar ? "3,899.00 ر.س" : "3,899.00 SAR",
      );
      await expect(undo).toHaveCount(0);
      await expect(modal.locator(":focus")).toHaveCount(1);
      await page.keyboard.press("Escape");
      await expect(cart).toBeFocused();
      await page.getByTestId("saved").press("Enter");
      await expect(modal.locator("article")).toHaveCount(1);
      await expect(modal.locator("#saved-item-iphone")).toBeVisible();
      expect(await readDevice(page)).toBe(raw);
    },
  );
}
