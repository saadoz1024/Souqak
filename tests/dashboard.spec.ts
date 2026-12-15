import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

async function inspect(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({
    path: test.info().outputPath(name + ".png"),
    fullPage: true,
  });
  const measurements = await page.evaluate(() => ({
    overflow: document.documentElement.scrollWidth - innerWidth,
    small:
      innerWidth === 390
        ? [...document.querySelectorAll("button,a[href],input,select")]
            .filter((el) => {
              const { height, width } = el.getBoundingClientRect();
              return (
                height > 0 &&
                width > 0 &&
                !el.classList.contains("dash-skip") &&
                (width < 44 || height < 44)
              );
            })
            .map((el) => el.outerHTML.slice(0, 100))
        : [],
  }));
  expect.soft(measurements).toEqual({ overflow: 0, small: [] });
  const result = await new AxeBuilder({ page }).analyze();
  expect
    .soft(result.violations.map((v) => [v.id, v.nodes.map((n) => n.target)]))
    .toEqual([]);
}
for (const area of ["vendor", "supplier", "investor", "factory"]) {
  for (const lang of ["ar", "en"]) {
    test(area + " visual and keyboard " + lang, async ({ page, baseURL }) => {
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("console", (m) => {
        if (m.type() === "error") errors.push(m.text());
      });
      await page.route("**/*", (r) =>
        new URL(r.request().url()).origin === baseURL
          ? r.continue()
          : r.abort(),
      );
      const loaded = page.waitForResponse(
        (r) => r.url().endsWith("/api/dashboard") && r.status() === 200,
      );
      await page.goto("/" + area);
      await loaded;
      const toggle = page.getByTestId("language");
      const trigger = page.getByTestId("open-record");
      const record = { vendor: "cup", supplier: "o1", factory: "r1" }[area];
      if (area === "investor") {
        await expect(page.getByRole("dialog")).toHaveCount(0);
        await expect(page.locator(".dash-scope")).toContainText("للقراءة فقط");
        await page.keyboard.press("Tab");
      } else {
        await expect(page.getByRole("dialog")).toBeVisible();
        await expect(page.locator("tbody tr")).toHaveCount(1);
        await expect(page.locator("tbody bdi")).toHaveText(record!);
        await page.keyboard.press("Escape");
        await expect(trigger).toBeFocused();
        // Start at the returned focus and reach the skip link by keyboard.
        for (
          let i = 0;
          i < 12 && !(await page.locator("a.dash-skip:focus").count());
          i++
        )
          await page.keyboard.press("Shift+Tab");
      }
      await expect(page.locator("a.dash-skip")).toBeFocused();
      // On a phone the language control is above the second-row search field.
      const phone = page.viewportSize()!.width <= 700;
      await page.keyboard.press("Tab");
      await expect(page.locator(".dash-brand")).toBeFocused();
      if (!phone) {
        await page.keyboard.press("Tab");
        await expect(page.getByRole("searchbox")).toBeFocused();
        await page.keyboard.press("Tab");
      }
      await page.keyboard.press("Tab");
      await expect(toggle).toBeFocused();
      if (lang === "en") await page.keyboard.press("Enter");
      if (phone) {
        await page.keyboard.press("Tab");
        await expect(page.getByRole("searchbox")).toBeFocused();
      }
      await expect(page.locator("html")).toHaveAttribute("lang", lang);
      await expect(page.locator("html")).toHaveAttribute(
        "dir",
        lang === "ar" ? "rtl" : "ltr",
      );
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      const active = page.locator(".dash-rail [aria-current=page]");
      await expect(active).toBeVisible();
      await expect(active).toHaveCSS("background-color", "rgb(243, 238, 249)");
      await expect(page.locator(".dash-brand img")).toHaveAttribute(
        "src",
        "/design/logo.svg",
      );
      if (area !== "investor") {
        await expect(page.locator("tbody tr")).toHaveCount(1);
        await inspect(page, area + "-" + lang + "-list");
        await trigger.press("Enter");
        const drawer = page.getByRole("dialog");
        await expect(drawer).toBeVisible();
        await expect(drawer).toHaveAccessibleName(/.+/);
        await expect(drawer.getByText(record!, { exact: true })).toBeVisible();
        await expect(page.getByTestId("drawer-close")).toBeFocused();
        const { width } = page.viewportSize()!;
        const box = (await drawer.boundingBox())!;
        expect(Math.abs(box.width - width * (phone ? 1 : 0.31))).toBeLessThan(
          9,
        );
        expect(
          Math.abs(lang === "ar" ? box.x : width - box.x - box.width),
        ).toBeLessThan(2);
        await expect(drawer.getByRole("heading", { level: 1 })).toBeVisible();
      }
      await inspect(page, area + "-" + lang);
      expect(errors).toEqual([]);
    });
  }
}
for (const area of ["vendor", "supplier", "factory"]) {
  test(
    area + " returns keyboard focus after a pending read and a denial",
    async ({ page }) => {
      const pending = Promise.withResolvers<void>();
      const release = Promise.withResolvers<void>();
      let first = true;
      await page.route("**/api/dashboard", async (route) => {
        if (!first) return route.fulfill({ status: 403, json: {} });
        first = false;
        const response = await route.fetch();
        expect(response.status()).toBe(200);
        pending.resolve();
        await release.promise;
        await route.fulfill({ response });
      });
      const trigger = page.getByTestId("open-record");
      const drawer = page.getByRole("dialog");
      try {
        await page.goto("/" + area);
        await pending.promise;
        await page.getByTestId("drawer-close").press("Enter");
        await expect(trigger).toBeFocused();
        await page.keyboard.press("Enter");
        await expect(drawer).toContainText(/غير متاح/);
        const old = page.waitForResponse(
          (r) => r.url().endsWith("/api/dashboard") && r.status() === 200,
        );
        release.resolve();
        await (await old).finished();
        await expect(drawer).toContainText(/غير متاح/);
        await page.keyboard.press("Escape");
        await expect(trigger).toBeFocused();
        await expect(page.locator("main")).not.toContainText(
          /\bcup\b|\b[orfd]1\b|كوب خزفي|١٢ قطعة|٣٥٠ مل/,
        );
      } finally {
        release.resolve();
      }
    },
  );
}
test("search retry retains the query and restores keyboard focus", async ({
  page,
}) => {
  await page.route(
    "**/api/catalog?q=cup",
    (route) => route.fulfill({ status: 503, json: {} }),
    { times: 1 },
  );
  await page.goto("/search?shop=1");
  await page.getByTestId("search").fill("cup");
  await page.getByTestId("search").press("Enter");
  await page.getByTestId("retry").press("Enter");
  await expect(page.getByTestId("empty")).toBeVisible();
  await expect(page.getByTestId("search")).toHaveValue("cup");
  await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
});

test("browser-scoped publication cannot alter a second browser or its public search", async ({
  page,
  browser,
  baseURL,
}) => {
  const other = await browser.newContext({ baseURL });
  const tab = await other.newPage();
  for (const p of [page, tab]) {
    await p.goto("/search?q=cup");
    await expect(p.getByTestId("empty")).toBeVisible();
  }
  await page.goto("/vendor");
  await expect(page.locator("main article")).toBeVisible();
  const session = await page.request.get("/api/dashboard/session");
  expect(session.status()).toBe(204);
  const publish = () =>
    page.evaluate(
      async instance =>
        (
          await fetch("/api/dashboard", {
            method: "POST",
            headers: { "Content-Type": "application/json", "X-Session-Instance": instance },
            body: JSON.stringify({
              action: "vendor.catalog.publish",
              id: "p1",
            }),
          })
        ).status, session.headers()["x-session-instance"],
    );
  expect(await publish()).toBe(200);
  expect(await publish()).toBe(404);
  await page.goto("/search?q=cup");
  await expect(page.locator("#item-cup")).toHaveCount(1);
  await expect(page.locator("main img")).toHaveJSProperty("complete", true);
  await page.getByTestId("language").click();
  await expect(page.locator("#item-cup")).toContainText("Blue ceramic mug");
  await inspect(page, "published");
  await tab.reload();
  await expect(tab.getByTestId("empty")).toBeVisible();
  await other.close();
});
test("no caller-selected identities, extra grants or cross-merchant data", async ({
  request,
  baseURL,
}) => {
  const headers: Record<string,string> = { Origin: baseURL! };
  const post = (data: object) =>
    request.post("/api/dashboard", { headers, data });
  expect((await post({ action: "investor.metrics.read" })).status()).toBe(403);
  expect(
    (
      await request.post("/api/dashboard/session", {
        headers,
        data: { merchantId: "b" },
      })
    ).status(),
  ).toBe(400);
  const session = await request.post("/api/dashboard/session", { headers });
  expect(session.status()).toBe(204);
  headers["X-Session-Instance"] = session.headers()["x-session-instance"];
  for (const input of [
    { action: "vendor.catalog.publish", id: "p2" },
    { action: "supplier.order.read", id: "o2" },
    { action: "supplier.document.read", id: "d1", parentId: "o2" },
    { action: "investor.metrics.read", merchantId: "b" },
    { action: "factory.request.read", id: "r2" },
    { action: "factory.attachment.read", id: "f2", parentId: "r1" },
    { action: "factory.request.update", id: "r1" },
  ]) {
    const res = await post(input);
    expect(res.status()).toBe(404);
    expect(await res.json()).toEqual({ error: "unavailable" });
  }
  expect(
    await (await post({ action: "investor.metrics.read" })).json(),
  ).toEqual({ orderCount: 2 });
});
