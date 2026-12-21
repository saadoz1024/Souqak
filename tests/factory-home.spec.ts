import { expect, test, type Page, type Response } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

async function visit(page: Page, tab = "home") {
  await page.goto(`/factory/home?tab=${tab}`);
  await expect(page.getByTestId("factory-home")).toBeVisible();
}

for (const lang of ["ar", "en"] as const) {
  test(`factory opens the selected request specifications from Overview · ${lang}`, async ({ page }, info) => {
    const errors: string[] = [];
    const unexpectedRequests: string[] = [];
    page.on("request", request => {
      const path = new URL(request.url()).pathname;
      if (request.method() === "GET" || request.method() === "HEAD") return;
      if (path === "/api/dashboard/session" && request.method() === "POST") return;
      const action = path === "/api/dashboard" && request.method() === "POST"
        ? request.postDataJSON()?.action
        : null;
      if (typeof action !== "string" || !action.endsWith(".read") || action === "factory.attachment.read") {
        unexpectedRequests.push(path);
      }
    });
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", message => {
      if (message.type() === "error") errors.push(message.text());
    });
    const capture = async (screen: string) => {
      if (process.env.SOUQAK_FACTORY_SCREENSHOTS) {
        await page.screenshot({ path: info.outputPath(`${screen}-${lang}.png`) });
      }
    };
    const direction = lang === "ar" ? "rtl" : "ltr";
    await visit(page);
    if (lang === "en") await page.getByTestId("language").click();
    const home = page.getByTestId("factory-home");
    await expect(home).toHaveCSS("direction", direction);
    await expect(page.getByRole("button", { name: lang === "ar" ? "سوقك الرابط غير متاح" : "Souqak Link unavailable" })).toBeDisabled();
    await capture("overview");

    const requests = lang === "ar" ? "طلبات التصنيع" : "Manufacturing requests";
    await home.getByTestId("factory-quick").getByRole("button", { name: requests }).press("Enter");
    await expect(home.getByRole("heading", { level: 1 })).toHaveText(requests);
    expect(new URL(page.url()).searchParams.get("tab")).toBe("requests");
    await capture("requests");
    const bags = home.getByTestId("row-request-bags");
    const specificationsRead = (id: string) => page.waitForResponse(response => {
      if (new URL(response.url()).pathname !== "/api/dashboard") return false;
      const input = response.request().postDataJSON();
      return input?.action === "factory.request.specifications.read" && input.id === id;
    });
    const bagsRead = specificationsRead("request-bags");
    await bags.press("Enter");
    const dialog = page.getByRole("dialog");
    await expect(dialog).toHaveCSS("direction", direction);
    await expect(dialog.getByTestId("drawer-close")).toBeFocused();
    const specs = dialog.locator("section").filter({ has: page.getByRole("heading", {
      name: lang === "ar" ? "تفاصيل الطلب" : "Request details",
    }) });
    await expect(specs.locator("dt")).toHaveCount(5);
    await expect(specs.getByText(lang === "ar" ? "قماش قطني منسوج" : "Woven cotton")).toBeVisible();
    await expect(specs.locator("time")).toHaveAttribute("datetime", "2026-12-10");
    expect((await bagsRead).headers()["cache-control"]).toBe("no-store");
    expect(await page.evaluate(() => {
      const panel = document.querySelector("dialog");
      return document.documentElement.scrollWidth <= innerWidth && panel?.scrollWidth === panel?.clientWidth;
    })).toBe(true);
    await capture("specifications");
    const attachments = dialog.getByRole("region", { name: lang === "ar" ? "المرفقات" : "Attachments" });
    const reason = lang === "ar" ? "لا توجد ملفات مرفقة في هذه النسخة التجريبية." : "No files are attached in this demo.";
    const rows = attachments.getByRole("listitem");
    const labels = lang === "ar" ? ["نموذج مرفق ١", "نموذج مرفق ٢", "نموذج مرفق ٣"] : ["Sample attachment 1", "Sample attachment 2", "Sample attachment 3"];
    await expect(rows).toHaveCount(labels.length);
    for (const [index, label] of labels.entries()) {
      const row = rows.nth(index);
      await expect(row.getByText(label, { exact: true })).toBeVisible();
      const button = row.getByRole("button", { name: lang === "ar" ? `تنزيل ${label}` : `Download ${label}` });
      await expect(button).toBeDisabled();
      await expect(button).toHaveAccessibleDescription(reason);
      const bounds = await button.boundingBox();
      expect(bounds?.width).toBeGreaterThanOrEqual(44);
      expect(bounds?.height).toBeGreaterThanOrEqual(44);
    }
    await expect(attachments.getByRole("link")).toHaveCount(0);
    await attachments.scrollIntoViewIfNeeded();
    await capture("attachment-placeholders");
    const audit = await new AxeBuilder({ page }).include("dialog section[aria-labelledby]").analyze();
    expect(audit.violations).toEqual([]);
    const unavailable = dialog.locator("footer button:disabled");
    await expect(unavailable).toHaveText(lang === "ar"
      ? ["إنشاء عرض سعر", "مراسلة التاجر", "رفض الطلب"]
      : ["Create quote", "Message merchant", "Reject request"]);
    await unavailable.last().scrollIntoViewIfNeeded();
    await capture("actions-unavailable");
    const requestsUrl = page.url();
    await dialog.getByTestId("drawer-close").press("Enter");
    await expect(bags).toBeFocused();
    expect(page.url()).toBe(requestsUrl);

    const ceramicRead = specificationsRead("r1");
    await home.getByTestId("row-r1").press("Enter");
    await expect(dialog).toBeVisible();
    expect(await (await ceramicRead).json()).toEqual({
      requestId: "r1", date: "2026-12-13", factorySpecifications: null,
    });
    await expect(specs.getByRole("status")).toHaveText(
      lang === "ar" ? "هذه المعلومات غير متاحة حاليًا." : "This information is currently unavailable.",
    );
    await expect(specs.locator("dt")).toHaveCount(0);
    await expect(rows).toHaveCount(3);
    await expect(attachments.getByRole("button", { disabled: true })).toHaveCount(3);
    await expect(dialog.locator('a[href="/factory"]')).toBeVisible();
    await capture("specifications-unavailable");
    await page.goBack();
    await expect(dialog).toHaveCount(0);
    await expect(home.getByTestId("factory-quick")).toBeVisible();
    expect(new URL(page.url()).searchParams.get("tab")).toBe("home");
    await page.goForward();
    await expect(page).toHaveURL(requestsUrl);
    await expect(dialog).toHaveCount(0);
    await expect(bags).toBeVisible();
    expect(unexpectedRequests).toEqual([]);
    expect(errors).toEqual([]);
  });

  test(`factory restores Requests filters on browser Forward · ${lang}`, async ({ page }, info) => {
    await visit(page);
    if (lang === "en") await page.getByTestId("language").click();
    const home = page.getByTestId("factory-home");
    const overview = home.getByTestId("factory-quick");
    const requests = lang === "ar" ? "طلبات التصنيع" : "Manufacturing requests";
    const newest = home.getByRole("button", { name: lang === "ar" ? "الأحدث أولاً" : "Newest first" });
    const oldest = home.getByRole("button", { name: lang === "ar" ? "الأقدم أولاً" : "Oldest first" });
    const completed = home.locator('[data-filter="completed"]');
    const search = home.getByRole("searchbox");
    const rows = home.locator('[data-testid^="row-"]');
    const rowIds = () => rows.evaluateAll(nodes => nodes.map(node => node.getAttribute("data-testid")));
    await overview.getByRole("button", { name: requests }).click();
    await completed.click();
    await search.fill("request-");
    await newest.click();
    await expect(rows.first()).toBeVisible();
    const filteredRows = await rowIds();
    const filteredUrl = page.url();

    await page.goBack();
    await expect(completed).toHaveAttribute("aria-pressed", "false");
    await expect(search).toHaveValue("");
    await expect(newest).toBeVisible();
    await page.goBack();
    await expect(overview).toBeVisible();
    await page.goForward();
    await expect(completed).toHaveAttribute("aria-pressed", "false");
    await page.goForward();
    await expect(page).toHaveURL(filteredUrl);
    await expect(completed).toHaveAttribute("aria-pressed", "true");
    await expect(search).toHaveValue("request-");
    await expect(oldest).toBeVisible();
    await expect.poll(rowIds).toEqual(filteredRows);
    if (process.env.SOUQAK_FACTORY_SCREENSHOTS) {
      await page.screenshot({ path: info.outputPath(`requests-forward-${lang}.png`) });
    }
  });
}

test("factory discards specifications from a closed request even when its read finishes late", async ({ page }) => {
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const sent = Promise.withResolvers<void>();
  await page.route("**/api/dashboard", async route => {
    const input = route.request().postDataJSON();
    if (input?.action !== "factory.request.specifications.read" || input.id !== "request-bags") {
      await route.continue();
      return;
    }
    const response = await route.fetch();
    expect(response.status()).toBe(200);
    started.resolve();
    await release.promise;
    try {
      await route.fulfill({ response });
    } finally {
      sent.resolve();
    }
  });
  // Deliver the held response even when the drawer aborts its own request.
  await page.addInitScript(() => {
    const fetch = window.fetch.bind(window);
    window.fetch = (url, options) => {
      if (url === "/api/dashboard" && typeof options?.body === "string") {
        const command = JSON.parse(options.body);
        if (command.action === "factory.request.specifications.read" && command.id === "request-bags") {
          const response = fetch(url, { ...options, signal: undefined });
          void response.then(() => {
            document.documentElement.dataset.lateSpecificationsReceived = "true";
          }, () => {});
          return response;
        }
      }
      return fetch(url, options);
    };
  });
  await visit(page, "requests");
  const home = page.getByTestId("factory-home");
  const bags = home.getByTestId("row-request-bags");
  const ceramic = home.getByTestId("row-r1");
  const dialog = page.getByRole("dialog");
  await bags.press("Enter");
  try {
    await started.promise;
    await expect(dialog.locator("section").getByRole("status")).toHaveText("جارٍ التحميل…");
    await page.keyboard.press("Escape");
    await expect(bags).toBeFocused();
    await ceramic.press("Enter");
    await expect(dialog.getByText("r1", { exact: true })).toBeVisible();
  } finally {
    release.resolve();
  }
  await sent.promise;
  await expect(page.locator("html")).toHaveAttribute("data-late-specifications-received", "true");
  await expect(dialog.getByText("r1", { exact: true })).toBeVisible();
  await expect(dialog.locator("section").getByRole("status")).toHaveText("هذه المعلومات غير متاحة حاليًا.");
  await expect(dialog.locator("section dt")).toHaveCount(0);
});

test("factory removes previously visible specifications when the selected read is refused", async ({ page }) => {
  await visit(page, "requests");
  const bags = page.getByTestId("row-request-bags");
  const dialog = page.getByRole("dialog");
  await bags.press("Enter");
  await expect(dialog.getByText("قماش قطني منسوج")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(bags).toBeFocused();

  await page.route("**/api/dashboard", route => {
    const input = route.request().postDataJSON();
    if (input?.action === "factory.request.specifications.read" && input.id === "request-bags") {
      return route.fulfill({ status: 404, json: { error: "unavailable" } });
    }
    return route.continue();
  });
  await bags.press("Enter");
  await expect(dialog.locator("section").getByRole("status")).toHaveText("هذه المعلومات غير متاحة حاليًا.");
  await expect(dialog.locator("section dt")).toHaveCount(0);
  await expect(dialog.getByText("request-bags", { exact: true })).toBeVisible();
});

for (const width of [390, 1366]) {
  for (const lang of ["ar", "en"] as const) {
    test(`factory overview, drill-down and search · ${lang} · ${width}`, async ({ page }) => {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      await visit(page);
      if (lang === "en") await page.getByTestId("language").click();
      const home = page.getByTestId("factory-home");
      await expect(home.getByRole("heading", { level: 1 })).toHaveText(
        lang === "ar" ? "لوحة المصنع" : "Factory dashboard",
      );
      await expect(home).toHaveCSS("direction", lang === "ar" ? "rtl" : "ltr");
      const kpis = home.locator('[data-testid^="kpi-"]');
      await expect(kpis.first()).toBeVisible();
      await expect(home.getByTestId("factory-chart")).toBeVisible();
      await expect(home.getByTestId("factory-quick")).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

      const card = kpis.first();
      const target = await card.getAttribute("data-tab");
      const filter = await card.getAttribute("data-status");
      await card.press("Enter");
      await expect.poll(() => new URL(page.url()).searchParams.get("tab")).toBe(target);
      if (filter) await expect.poll(() => new URL(page.url()).searchParams.get("status")).toBe(filter);
      const search = home.getByRole("searchbox");
      await search.fill("NoMatch".repeat(8));
      await expect(home.locator('[data-testid^="row-"]')).toHaveCount(0);
      await home.getByTestId("factory-reset").click();
      await expect(search).toHaveValue("");
      await expect(home.locator('[data-testid^="row-"]').first()).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    });
  }
}

for (const tab of ["requests", "quotes", "products", "notifications"]) {
  test(`factory ${tab} filters records and restores focus on drawer close`, async ({ page }) => {
    await visit(page, tab);
    const home = page.getByTestId("factory-home");
    const rows = home.locator('[data-testid^="row-"]');
    await expect(rows.first()).toBeVisible();
    const firstStatus = home.locator("[data-filter]").first();
    const status = await firstStatus.getAttribute("data-filter");
    await firstStatus.click();
    await expect(firstStatus).toHaveAttribute("aria-pressed", "true");
    await expect(rows.first()).toBeVisible();
    expect(await rows.evaluateAll(nodes => nodes.map(node => node.getAttribute("data-status"))))
      .toEqual(Array(await rows.count()).fill(status));
    const id = (await rows.first().getAttribute("data-testid"))!.slice(4);
    const search = home.getByRole("searchbox");
    await search.fill(id);
    const trigger = home.getByTestId("row-" + id);
    await trigger.press("Enter");
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText(id, { exact: true })).toBeVisible();
    await expect(dialog.locator("input, select, [download]")).toHaveCount(0);
    await expect(dialog.locator('a[href^="/factory"]')).toHaveCount(tab === "requests" && id === "r1" ? 1 : 0);
    await page.keyboard.press("Escape");
    await expect(trigger).toBeFocused();
    await expect(search).toHaveValue(id);
    await expect(firstStatus).toHaveAttribute("aria-pressed", "true");
  });
}

test("factory opens only the known protected request through its own route", async ({ page }) => {
  await visit(page, "requests");
  const home = page.getByTestId("factory-home");
  await home.getByTestId("row-r1").click();
  const link = page.getByRole("dialog").locator('a[href="/factory"]');
  await expect(link).toBeVisible();
  await link.click();
  await expect(page).toHaveURL(/\/factory(?:\?.*)?$/);
  await expect(page.getByRole("dialog").getByText("r1", { exact: true })).toBeVisible();
});

test("factory keeps the newest period view after an older read for that period is refused", async ({ page }) => {
  const captured = Promise.withResolvers<void>();
  const held = Promise.withResolvers<void>();
  await page.addInitScript(() => {
    const fetch = window.fetch.bind(window);
    window.fetch = (...args) => {
      const pending = fetch(...args);
      void pending.then(response => {
        if (response.status === 404 && new URL(response.url).pathname === "/api/dashboard") {
          document.documentElement.dataset.factoryRefusalReceived = "true";
        }
      }, () => {});
      return pending;
    };
  });
  let intercepted = false;
  await page.route("**/api/dashboard", async route => {
    const command = route.request().postDataJSON();
    if (intercepted || command.action !== "factory.home.read" || command.period !== "7d") {
      return route.continue();
    }

    intercepted = true;
    captured.resolve();
    await held.promise;
    await route.fulfill({ status: 404, headers: { "cache-control": "no-store" }, json: { error: "unavailable" } });
  });

  function homeResponse(response: Response, period: string, status: number) {
    if (new URL(response.url()).pathname !== "/api/dashboard" || response.status() !== status) return false;
    const command = response.request().postDataJSON();
    return command?.action === "factory.home.read" && command.period === period;
  }

  const view = page.getByTestId("home-view");
  const row = page.getByTestId("row-r1");
  try {
    await page.goto("/factory/home?tab=requests&period=all");
    await expect(view).toHaveAttribute("data-period", "all");

    await page.getByTestId("period-7d").click();
    await expect(view).toHaveCount(0);
    await captured.promise;
    const returned = page.waitForResponse(response => homeResponse(response, "all", 200));
    await page.goBack();
    expect(await (await returned).finished()).toBeNull();
    await expect(view).toHaveAttribute("data-period", "all");

    // Use 7d again so a stale update cannot be hidden by the period key.
    await page.getByTestId("period-7d").click();
    await expect(view).toHaveAttribute("data-period", "7d");
    await expect(row).toBeVisible();

    const refusal = page.waitForResponse(response => homeResponse(response, "7d", 404));
    held.resolve();
    expect((await refusal).headers()["cache-control"]).toBe("no-store");
    await expect(page.locator("html")).toHaveAttribute("data-factory-refusal-received", "true");
    await page.evaluate(() => new Promise<void>(resolve => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    }));
    await expect(page.getByTestId("period-7d")).toHaveAttribute("aria-pressed", "true");
    await expect(view).toHaveAttribute("data-period", "7d");
    await expect(row).toBeVisible();
  } finally {
    held.resolve();
  }
});
