import { expect, test } from "@playwright/test";

for (const lang of ["ar", "en"]) {
  test(
    "confirmation cannot publish into a replacement session " + lang,
    async ({ page, context, baseURL }) => {
      const commands: string[] = [];
      page.on("request", (req) => {
        if (req.url().endsWith("/api/dashboard"))
          commands.push(req.postDataJSON().action);
      });
      const first = page.waitForResponse(
        (r) =>
          r.url().endsWith("/api/dashboard/session") &&
          r.request().method() === "POST",
      );
      await page.goto("/vendor");
      const drawer = page.getByRole("dialog");
      if (lang === "en") await page.getByTestId("drawer-language").click();
      const review = drawer.getByRole("button", {
        name: /Review publication|مراجعة النشر/,
      });
      const confirm = drawer.getByRole("button", {
        name: /Confirm publication|تأكيد النشر/,
      });
      await review.click();
      const initial = (await first).headers()["x-session-instance"];
      expect(initial).toMatch(/^[a-f0-9]{32}$/);
      await context.clearCookies({ name: /^souqak-dashboard-preview-/ });
      const replacement = await context.request.post("/api/dashboard/session", {
        headers: { Origin: baseURL! },
      });
      expect(replacement.status()).toBe(204);
      expect(replacement.headers()["x-session-instance"]).not.toBe(initial);
      const response = page.waitForResponse(
        (r) =>
          r.url().endsWith("/api/dashboard") &&
          r.request().postDataJSON().action === "vendor.catalog.publish",
      );
      await confirm.press("Enter");
      const refused = await response;
      expect(refused.status()).toBe(403);
      expect(refused.request().headers()["x-session-instance"]).toBe(initial);
      await expect(page.getByTestId("restart-session")).toBeFocused();
      await expect(page.locator("main article,main tbody tr")).toHaveCount(0);
      const visible = async () =>
        (await (await context.request.get("/api/catalog?q=cup")).json()).count;
      expect(await visible()).toBe(0);
      await page.keyboard.press("Enter");
      await expect(review).toBeVisible();
      expect(commands).toEqual([
        "vendor.catalog.read",
        "vendor.catalog.publish",
        "vendor.catalog.read",
      ]);
      expect(await visible()).toBe(0);
      await review.click();
      await confirm.click();
      await expect(drawer.locator('a[href="/search?q=cup"]')).toBeVisible();
      expect(await visible()).toBe(1);
    },
  );
}
