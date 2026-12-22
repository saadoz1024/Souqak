import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

for (const lang of ["ar", "en"] as const) {
  test(
    "pre-opened storefront after direct publication without a broadcast " +
      lang,
    async ({ page, context, baseURL }) => {
      await page.goto("/");
      if (lang === "en") await page.getByTestId("language").click();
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
      await page.getByTestId("search").fill("cup");
      await page.getByTestId("search").press("Enter");
      const link = page.locator("#item-cup");
      await expect(link).toBeVisible();
      await link.press("Enter");
      await expect(page.getByTestId("product-title")).toContainText(
        lang === "ar" ? "كوب" : "Blue ceramic mug",
      );
      await expect(page.getByTestId("add-cart")).toBeEnabled();
      await expect(page.getByTestId("product-price").first()).toHaveAttribute(
        "data-halalas",
        "4500",
      );
      await page.goBack();
      await expect(link).toBeFocused();
      await expect(page.locator("aside option[value='clay-house']")).toHaveText(
        lang === "ar" ? "دار الخزف" : "Clay House",
      );
      await expect(page.locator("aside option[value='kitchen']")).toHaveText(
        lang === "ar" ? "أدوات المطبخ" : "Kitchenware",
      );
      await context.clearCookies({ name: /^souqak-dashboard-preview-/ });
      await link.press("Enter");
      await expect(page.getByTestId("unavailable")).toBeVisible();
      await expect(page.getByTestId("add-cart")).toHaveCount(0);
      await page.reload();
      await expect(page.getByTestId("unavailable")).toBeVisible();
      expect(
        (await (await context.request.get("/api/catalog")).json()).count,
      ).toBe(19);
    },
  );
  test(
    "publish from vendor into real storefront, detail, filters and Back " +
      lang,
    async ({ page, context, browser, baseURL }, info) => {
      const ar = lang === "ar",
        name = ar ? "كوب خزفي أزرق" : "Blue ceramic mug";
      const second = await browser.newContext({ baseURL });
      const check = async (active: boolean) => {
        const root = await context.request.get("/api/catalog");
        const json = await root.json();
        expect(json.count).toBe(active ? 20 : 19);
        expect(
          json.items.filter((p: { slug: string }) => p.slug === "cup"),
        ).toHaveLength(active ? 1 : 0);
        for (const client of [context.request, second.request]) {
          const eligible = active && client === context.request;
          const response = await client.get("/?product=cup");
          const html = await response.text();
          expect(response.headers()["cache-control"]).toContain("no-store");
          expect(html.includes('data-testid="product-title"')).toBe(eligible);
          expect(html.includes("/design/cup.webp")).toBe(eligible);
          expect(html).not.toMatch(
            /restricted-fixture-marker|merchantId|internalCost|activeStore/,
          );
          expect((await client.get("/api/catalog?product=cup")).status()).toBe(
            eligible ? 200 : 404,
          );
          expect(
            (await (await client.get("/api/catalog?q=cup")).json()).count,
          ).toBe(eligible ? 1 : 0);
        }
      };
      try {
        await check(false);
        const existing = await context.newPage();
        await existing.goto("/?q=cup");
        await expect(existing.getByTestId("empty")).toBeVisible();
        await page.goto("/vendor");
        const review = page.getByRole("button", {
          name: /مراجعة النشر|Review publication/,
        });
        await expect(review).toBeVisible();
        if (!ar) await page.getByTestId("drawer-language").click();
        await review.press("Enter");
        await page
          .getByRole("button", { name: /تأكيد النشر|Confirm publication/ })
          .press("Enter");
        await page.locator('a[href="/search?q=cup"]').click();
        await expect(page.locator("html")).toHaveAttribute("lang", lang);
        await expect(page.getByTestId("product-card")).toHaveCount(1);
        await expect(page.getByTestId("product-card")).toContainText(name);
        await page.goto("/?q=cup");
        await expect(page.locator("#item-cup")).toContainText(name);
        await expect(page.getByTestId("product-link")).toHaveCount(1);
        await expect(page.getByTestId("result-status")).toContainText("1");
        await expect(page.locator("aside option[value='kitchen']")).toHaveText(
          ar ? "أدوات المطبخ" : "Kitchenware",
        );
        await expect(
          page.locator("aside option[value='clay-house']"),
        ).toHaveText(ar ? "دار الخزف" : "Clay House");
        await expect(page.locator("#item-cup .badge")).toHaveCount(0);
        await check(true);
        await expect(existing.locator("#item-cup")).toBeVisible();
        await existing.close();
        await page.reload();
        await page.locator("#item-cup").press("Enter");
        await expect(page.getByTestId("product-title")).toHaveText(name);
        await expect(page.locator("#product-store")).toContainText(
          ar ? "دار الخزف" : "Clay House",
        );
        await page.getByTestId("specs").click();
        await expect(page.locator(".information")).toContainText(
          ar ? "أدوات المطبخ" : "Kitchenware",
        );
        await expect(page.locator(".detail del")).toHaveCount(0);
        await page.screenshot({
          path: info.outputPath("cup-detail.png"),
          fullPage: true,
        });
        expect(
          (await new AxeBuilder({ page }).analyze()).violations.map(
            (v) => v.id,
          ),
        ).toEqual([]);
        await page.goBack();
        await expect(page.locator("#item-cup")).toBeFocused();
        await expect(page.getByTestId("search")).toHaveValue("cup");
        await page.goto("/?category=kitchen&store=clay-house&brand=clay+house");
        await expect(page.locator("#item-cup")).toBeVisible();
        await expect(page.locator("#brand-list")).toHaveValue("Clay House");
        await context.clearCookies({ name: /^souqak-dashboard-preview-/ });
        await check(false);
        await page.goto("/?product=cup");
        await expect(page.getByTestId("unavailable")).toBeVisible();
      } finally {
        await second.close();
      }
    },
  );
}
