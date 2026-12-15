import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

for (const area of ["vendor", "supplier", "factory", "investor"]) {
  test(
    area + " hides stale data on return and recovers only on request",
    async ({ page, context }) => {
      const methods: string[] = [];
      page.on("request", (r) => {
        if (r.url().endsWith("/api/dashboard/session"))
          methods.push(r.method());
      });
      await page.goto("/" + area);
      const record =
        area === "investor"
          ? page.getByTestId("order-count")
          : page.locator("tbody bdi");
      await expect(record).toBeVisible();
      await context.clearCookies({ name: /^souqak-dashboard-preview-/ });
      await page.evaluate(() =>
        window.dispatchEvent(
          new PageTransitionEvent("pageshow", { persisted: true }),
        ),
      );
      const restart = page.getByTestId("restart-session");
      await expect(restart).toBeFocused();
      await expect(record).toHaveCount(0);
      await expect(page.locator("main")).not.toContainText(
        /\bcup\b|\b[odrf]1\b|٣٥٠ مل|١٢ قطعة|كوب خزفي/,
      );
      expect(methods.filter((m) => m === "POST")).toHaveLength(1);
      expect(methods).toContain("GET");
      expect(
        (await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id),
      ).toEqual([]);
      await page.keyboard.press("Enter");
      await expect(record).toBeVisible();
      if (area === "investor")
        await expect(page.locator("#order-summary")).toBeFocused();
      expect(methods.filter((m) => m === "POST")).toHaveLength(2);
    },
  );
}

test("a returning tab hides its former fixture through a delayed replacement check", async ({
  page,
  context,
  baseURL,
}) => {
  await page.goto("/vendor");
  const product = page.locator("dialog article");
  await expect(product).toBeVisible();
  await context.clearCookies({ name: /^souqak-dashboard-preview-/ });
  expect(
    (
      await context.request.post("/api/dashboard/session", {
        headers: { Origin: baseURL! },
      })
    ).status(),
  ).toBe(204);
  const held = Promise.withResolvers<void>();
  const gate = Promise.withResolvers<void>();
  await page.route("**/api/dashboard/session", async (route) => {
    expect(route.request().method()).toBe("GET");
    const response = await route.fetch();
    expect(response.status()).toBe(204);
    held.resolve();
    await gate.promise;
    await route.fulfill({ response });
  });
  try {
    await page.evaluate(() =>
      window.dispatchEvent(
        new PageTransitionEvent("pageshow", { persisted: true }),
      ),
    );
    await held.promise;
    await expect(product).toBeHidden();
  } finally {
    gate.resolve();
  }
  await expect(page.getByTestId("restart-session")).toBeFocused();
  await expect(product).toHaveCount(0);
});

test("expiry clears the idle count without interaction or renewal", async ({
  page,
}) => {
  let opens = 0;
  await page.route("**/api/dashboard/session", async (route) => {
    const res = await route.fetch();
    if (route.request().method() === "POST") opens++;
    await route.fulfill({
      response: res,
      headers: { ...res.headers(), "x-session-remaining-ms": "1400" },
    });
  });
  await page.goto("/investor");
  await expect(page.getByTestId("order-count")).toBeVisible();
  await expect(page.getByTestId("restart-session")).toBeFocused();
  await expect(page.getByTestId("order-count")).toHaveCount(0);
  expect(opens).toBe(1);
});

test("a denied publication is never replayed by a fresh session", async ({
  page,
  context,
}) => {
  const sent: string[] = [];
  page.on("request", (r) => {
    if (r.url().endsWith("/api/dashboard")) sent.push(r.postDataJSON().action);
  });
  await page.goto("/vendor");
  const dialog = page.getByRole("dialog");
  await page.getByTestId("drawer-language").click();
  await dialog.getByRole("button", { name: "Review publication" }).click();
  await context.clearCookies({ name: /^souqak-dashboard-preview-/ });
  await dialog
    .getByRole("button", { name: "Confirm publication" })
    .press("Enter");
  await expect(dialog.getByTestId("restart-session")).toBeFocused();
  await expect(page.locator("main article,main tbody tr")).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(
    dialog.getByRole("button", { name: "Review publication" }),
  ).toBeVisible();
  expect(sent).toEqual([
    "vendor.catalog.read",
    "vendor.catalog.publish",
    "vendor.catalog.read",
  ]);
  expect(
    (await (await context.request.get("/api/catalog?q=cup")).json()).count,
  ).toBe(0);
});
