import { expect, test, type Page } from "@playwright/test";

const requestRead = { action: "factory.request.read", id: "r1" };
const attachmentRead = { action: "factory.attachment.read", id: "f1", parentId: "r1" };
const openRequest = { id: "r1", status: "open" };
const dashboard = "**/api/dashboard";

async function visit(page: Page, lang: "ar" | "en") {
  await page.goto("/factory");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  if (lang === "en") await dialog.getByTestId("drawer-language").click();
  await expect(dialog.getByRole("heading", { level: 1 })).toHaveText(
    lang === "ar" ? "حالة طلب التصنيع" : "Production request status",
  );
  await expect(dialog.getByRole("heading", { level: 1 })).toHaveCSS("direction", lang === "ar" ? "rtl" : "ltr");
}

async function expectPrivateDataHidden(page: Page) {
  const privateData = /\br1\b|\bf1\b|مفتوح|مرفق|\bOpen\b|attachment/i;
  await expect(page.locator("main")).not.toContainText(privateData);
  await expect(page.getByRole("dialog")).not.toContainText(privateData);
}

for (const viewport of [{ width: 390, height: 844 }, { width: 1366, height: 900 }]) {
  for (const lang of ["ar", "en"] as const) {
    test(`factory reads a request before its attachment · ${lang} · ${viewport.width}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      const commands: unknown[] = [];
      page.on("request", request => {
        if (new URL(request.url()).pathname === "/api/dashboard") {
          commands.push(request.postDataJSON());
        }
      });
      await visit(page, lang);
      const detail = page.getByRole("dialog");
      const permission = detail.getByText(lang === "ar" ? "الوصول مسموح" : "Access permitted", { exact: true });
      await expect(permission).toBeVisible();
      await expect(detail.getByText("r1", { exact: true })).toBeVisible();
      await expect(detail.getByText("f1", { exact: true })).toBeVisible();
      await expect(detail.getByText(lang === "ar" ? "مفتوح" : "Open", { exact: true })).toBeVisible();
      await expect(detail.locator("select, [download], input")).toHaveCount(0);
      await expect(detail.getByRole("button")).toHaveCount(4); // Close, language, check, prepare
      await expect(page.locator("main [data-testid=open-record]")).toHaveCount(1);
      expect(commands).toEqual([requestRead, requestRead, attachmentRead]);

      const fileLink = detail.getByRole("link", { name: lang === "ar" ? "صلاحية المرفق" : "Attachment access" });
      await fileLink.press("Enter");
      await expect(detail.locator("#factory-attachment")).toBeFocused();
      const check = detail.getByRole("button", { name: lang === "ar" ? "إعادة التحقق" : "Check again" });
      commands.length = 0;
      await check.press("Space");
      await expect.poll(() => commands).toEqual([requestRead, attachmentRead]);
      await expect(permission).toBeVisible();
      await expect(check).toBeFocused();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      for (const control of [fileLink, check]) {
        expect(await control.evaluate(node => Math.min(node.clientWidth, node.clientHeight))).toBeGreaterThanOrEqual(44);
      }
      const sizes = await detail.locator("a, button").evaluateAll(nodes => nodes.map(node => {
        const { width, height } = node.getBoundingClientRect();
        return Math.min(width, height);
      }));
      expect(Math.min(...sizes)).toBeGreaterThanOrEqual(44);

      const table = page.locator("main table");
      const trigger = page.getByTestId("open-record");
      commands.length = 0;
      await page.keyboard.press("Escape");
      await expect(detail).toHaveCount(0);
      await expect(trigger).toBeFocused();
      expect(await trigger.evaluate(node => Math.min(node.clientWidth, node.clientHeight))).toBeGreaterThanOrEqual(44);
      await expect(page.locator("main h1")).toHaveText(lang === "ar" ? "طلبات التصنيع" : "Production requests");
      await expect(table.locator("tbody tr")).toHaveCount(1);
      await expect(table.getByText("r1", { exact: true })).toBeVisible();
      await expect(table.getByText(lang === "ar" ? "مفتوح" : "Open", { exact: true })).toBeVisible();
      await expect(table).not.toContainText(/f1|مرفق|attachment/i);
      expect(commands).toEqual([]);
      await trigger.press("Enter");
      await expect(permission).toBeVisible();
      expect(commands).toEqual([requestRead, attachmentRead]);
      await detail.getByTestId("drawer-close").click();
      await expect(trigger).toBeFocused();
    });
  }
}

test("factory refusal persists through Back, re-entry, language change and reload", async ({ page }) => {
  const commands: unknown[] = [];
  await page.route(dashboard, route => {
    commands.push(route.request().postDataJSON());
    return route.fulfill({ status: 404, json: {} });
  });
  await visit(page, "ar");
  const denied = page.getByRole("dialog").getByText("الطلب غير متاح", { exact: true });
  await expect(denied).toBeVisible();
  await expectPrivateDataHidden(page);
  await expect(page.getByTestId("factory-quote-start")).toHaveCount(0);
  await page.getByRole("dialog").getByRole("button", { name: "رجوع" }).press("Enter");
  const entry = page.getByRole("button", { name: "عرض حالة الطلب" });
  await expect(entry).toBeFocused();
  await expect(page.locator("main")).not.toContainText(/\br1\b|\bf1\b|مفتوح|مرفق/);
  const previous = commands.length;
  await entry.press("Enter");
  await expect(denied).toBeVisible();
  expect(commands.length).toBeGreaterThan(previous);
  await page.getByTestId("drawer-language").click();
  await expect(page.getByRole("dialog").getByText("Request unavailable", { exact: true })).toBeVisible();
  await expectPrivateDataHidden(page);
  await page.reload();
  await expect(page.getByRole("dialog").getByText(/^(الطلب غير متاح|Request unavailable)$/)).toBeVisible();
  await expectPrivateDataHidden(page);
  for (const command of commands) expect(command).toEqual(requestRead);
});

for (const lang of ["ar", "en"] as const) {
  test("factory loses its session before the attachment read " + lang, async ({ page, context }) => {
    const calls: unknown[] = [];
    await page.route(dashboard, async route => {
      calls.push(route.request().postDataJSON());
      if (calls.length !== 1) return route.continue();
      const response = await route.fetch();
      expect(await response.json()).toEqual(openRequest);
      // Expire the browser's authority before the component sees the request.
      await context.clearCookies({ name: /^souqak-dashboard-preview-/ });
      await route.fulfill({ response });
    });
    await visit(page, lang);
    await expect(page.getByRole("dialog").getByText(lang === "ar" ? "الطلب غير متاح" : "Request unavailable", {exact:true})).toBeVisible();
    await expectPrivateDataHidden(page);
    expect(calls).toEqual([requestRead]); // Session already lost before the first anchored read.
  });
}

test("factory removes a revoked attachment and never recovers it from a previous read", async ({ page }) => {
  let allowed = true;
  await page.route(dashboard, route => {
    const command = route.request().postDataJSON();
    if (command.action === requestRead.action) return route.fulfill({ json: openRequest });
    return allowed ? route.fulfill({ json: { id: "f1" } }) : route.fulfill({ status: 404, json: {} });
  });
  await visit(page, "en");
  const detail = page.getByRole("dialog");
  await expect(detail.getByText("Access permitted")).toBeVisible();
  allowed = false;
  for (let attempt = 0; attempt < 2; attempt++) {
    const refusal = page.waitForResponse(response => response.url().endsWith("/api/dashboard") && response.status() === 404);
    await detail.getByRole("button", { name: "Check again" }).click();
    await refusal;
    await expect(detail.getByText("Open", { exact: true })).toBeVisible();
    await expect(detail).not.toContainText(/attachment|f1|permitted/i);
  }
});

test("factory clears stale data while checking and retries temporary failures from the parent", async ({ page }) => {
  const commands: unknown[] = [];
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  let fail = false;
  await page.route(dashboard, async route => {
    const command = route.request().postDataJSON();
    commands.push(command);
    if (fail) {
      await pending;
      return route.fulfill({ status: 503, json: {} });
    }
    return route.fulfill({ json: command.action === requestRead.action ? openRequest : { id: "f1" } });
  });
  await visit(page, "en");
  const permitted = page.getByRole("dialog").getByText("Access permitted", { exact: true });
  await expect(permitted).toBeVisible();
  fail = true;
  commands.length = 0;
  await page.getByRole("dialog").getByRole("button", { name: "Check again" }).click();
  await expect(page.getByRole("dialog").getByText("Loading request status…")).toBeVisible();
  await expectPrivateDataHidden(page);
  release();
  const retry = page.getByRole("dialog").getByRole("button", { name: "Retry" });
  await expect(retry).toBeVisible();
  await expectPrivateDataHidden(page);
  fail = false;
  await retry.press("Enter");
  await expect(permitted).toBeVisible();
  expect(commands).toEqual([requestRead, requestRead, attachmentRead]);
});

test("factory shows only the readable request when the file check fails temporarily", async ({ page }) => {
  let failFile = true;
  const commands: unknown[] = [];
  await page.route(dashboard, route => {
    const command = route.request().postDataJSON();
    commands.push(command);
    if (command.action === requestRead.action) return route.fulfill({ json: openRequest });
    return failFile ? route.fulfill({ status: 503, json: {} }) : route.fulfill({ json: { id: "f1" } });
  });
  await visit(page, "ar");
  const detail = page.getByRole("dialog");
  await expect(detail.getByText("مفتوح", { exact: true })).toBeVisible();
  await expect(detail).not.toContainText(/f1|مرفق|مسموح/);
  expect(commands).toEqual([requestRead, requestRead, attachmentRead, requestRead]);
  failFile = false;
  commands.length = 0;
  await detail.getByRole("button", { name: "إعادة المحاولة" }).press("Enter");
  await expect(detail.getByText("الوصول مسموح")).toBeVisible();
  expect(commands).toEqual([requestRead, attachmentRead]);
});

test("factory rechecks the request before showing the previously open record", async ({ page }) => {
  const calls: unknown[] = [];
  let revoked = false;
  await page.route(dashboard, route => {
    const command = route.request().postDataJSON();
    calls.push(command);
    if (revoked) return route.fulfill({ status: 404, json: {} });
    return route.fulfill({ json: command.action === requestRead.action ? openRequest : { id: "f1" } });
  });
  await visit(page, "en");
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Access permitted")).toBeVisible();
  await dialog.getByTestId("drawer-close").click();
  revoked = true;
  await page.getByTestId("open-record").press("Enter");
  await expect(dialog.getByText("Request unavailable", { exact: true })).toBeVisible();
  await expectPrivateDataHidden(page);
  expect(calls).toEqual([requestRead, requestRead, attachmentRead, requestRead]);
});

for (const width of [320, 390, 768, 1024, 1366]) {
  test(`factory wraps long references at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await visit(page, "ar");
    const dialog = page.getByRole("dialog");
    const table = page.locator("main table");
    const sample = "W".repeat(36);
    for (const lang of ["ar", "en"] as const) {
      if (lang === "en") await dialog.getByTestId("drawer-language").click();
      await expect(dialog.getByText(lang === "ar" ? "الوصول مسموح" : "Access permitted")).toBeVisible();
      for (const surface of [dialog, table]) {
        const ids = surface.locator("bdi");
        await expect(ids).toHaveCount(surface === dialog ? 2 : 1);
        const original = await ids.evaluateAll((nodes, value) => {
          const values = nodes.map(node => node.textContent);
          for (const node of nodes) node.textContent = value;
          return values;
        }, sample);
        const fits = await surface.evaluate(node =>
          node.scrollWidth <= node.clientWidth + 1 &&
          Array.from(node.querySelectorAll("bdi")).every(id => {
            const parent = id.parentElement!;
            return parent.scrollWidth <= parent.clientWidth + 1 &&
              getComputedStyle(parent).textOverflow !== "ellipsis";
          }),
        );
        expect(fits).toBe(true);
        await ids.evaluateAll((nodes, values) => {
          nodes.forEach((node, index) => { node.textContent = values[index]; });
        }, original);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
  });
}
