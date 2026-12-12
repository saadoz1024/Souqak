import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

for (const lang of ["ar", "en"]) {
  test(
    "cart and saved actions stay reachable when the list scrolls " + lang,
    async ({ page }, info) => {
      await page.addInitScript(() => {
        localStorage.setItem(
          "souqak.demo.v1",
          JSON.stringify({
            items: { iphone: 1, watch: 1, airpods: 1 },
            saved: ["iphone", "watch", "airpods"],
          }),
        );
      });
      await page.goto("/?product=iphone");
      if (lang === "en") await page.getByTestId("language").click();
      const cart = page.getByTestId("cart");
      await expect(cart).toHaveAttribute("data-count", "3");
      await page.getByTestId("add-cart").press("Enter");
      await expect(cart).toHaveAttribute("data-count", "4");
      for (const type of ["cart", "saved"]) {
        const trigger = page.getByTestId(type);
        await trigger.press("Enter");
        const modal = page.getByRole("dialog");
        const close = modal.locator("button").first();
        const undo = modal.locator(".feedback button");
        await expect(undo).toBeInViewport({ ratio: 1 });
        await expect(close).toBeInViewport({ ratio: 1 });
        await modal.getByTestId("clear-device").focus();
        await expect(close).toBeInViewport({ ratio: 1 });
        await expect(undo).toBeInViewport({ ratio: 1 });
        const clear = await modal.getByTestId("clear-device").boundingBox();
        expect(clear!.y + clear!.height).toBeLessThanOrEqual(
          (await undo.boundingBox())!.y,
        );
        await page.screenshot({ path: info.outputPath(type + "-actions.png") });
        expect(
          (await new AxeBuilder({ page }).analyze()).violations.map(
            (v) => v.id,
          ),
        ).toEqual([]);
        await page.keyboard.press("Escape");
        await expect(trigger).toBeFocused();
      }
    },
  );
  test(
    "catalog loading, filter focus and keyboard recovery " + lang,
    async ({ page }, info) => {
      await page.goto("/");
      if (lang === "en") await page.getByTestId("language").click();
      const pending = Promise.withResolvers<void>();
      await page.route(
        "**/api/catalog?*",
        async (route) => {
          await pending.promise;
          await route.fulfill({ status: 503, json: {} });
        },
        { times: 1 },
      );
      const tile = page.getByTestId("category-electronics");
      await tile.press("Enter");
      try {
        const loading = page.getByTestId("loading");
        await expect(loading).toHaveRole("status");
        await expect(loading.locator("svg[aria-hidden=true]")).toBeVisible();
        await expect(loading.locator("svg")).toHaveCSS(
          "animation-name",
          "none",
        );
        await page.screenshot({ path: info.outputPath("loading.png") });
      } finally {
        pending.resolve();
      }
      await page.getByTestId("retry").press("Enter");
      await expect(page.locator("#results-title")).toBeFocused();
      await expect(page.getByTestId("product-link")).toHaveCount(6);
      if (info.project.name === "phone")
        await page.getByTestId("filter-switch").press("Enter");
      const input = page.locator("aside input[name=min]");
      await input.focus();
      await expect(input).toHaveCSS("border-top-color", "rgb(103, 64, 150)");
      await page.screenshot({
        path: info.outputPath("filters.png"),
        fullPage: true,
      });
    },
  );
}
