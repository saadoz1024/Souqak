import { expect, test } from "@playwright/test";
import type { DemoHome } from "../lib/demo-contract";

const path = "/supplier/home?tab=orders";
const localOrders = process.env.SOUQAK_LOCAL_SUPPLIER_ORDERS_PREVIEW === "1";

for (const lang of ["ar", "en"] as const) {
  test(`S010 keeps the guarded Orders journey read-only in ${lang}`, async ({ page }, testInfo) => {
    test.skip(!localOrders, "Requires the loopback Supplier UI fixture");
    const ar = lang === "ar";
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(path);
    const home = page.getByTestId("supplier-home");
    await expect(home).toBeVisible();
    if (await home.getAttribute("lang") !== lang) await page.getByTestId("language").click();
    await expect(home).toHaveAttribute("dir", ar ? "rtl" : "ltr");
    const orders = home.locator('[data-frame="S010"]');
    const table = orders.getByRole("table");
    const orderIds = table.getByRole("rowheader");
    await expect(table.getByRole("columnheader")).toHaveText(ar
      ? ["رقم الطلب", "التاجر", "المنتجات", "الكمية المطلوبة", "الحالة", "القيمة", "تاريخ الطلب", "الإجراءات"]
      : ["Order number", "Merchant", "Products", "Requested quantity", "Status", "Value", "Order date", "Actions"]);
    await expect(orderIds.first()).toContainText("o1");
    const exportAction = home.getByRole("button", { name: ar ? "التصدير غير متاح في العرض التجريبي" : "Export unavailable in this demo" });
    await expect(exportAction).toBeDisabled();
    await expect(orders.locator("form, a[download]")).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath("orders.png") });

    const commands: unknown[] = [];
    page.on("request", request => {
      if (new URL(request.url()).pathname === "/api/dashboard" && request.method() === "POST") {
        commands.push(request.postDataJSON());
      }
    });
    const search = orders.getByRole("searchbox");
    await search.fill("missing sample");
    await expect(table).toHaveCount(0);
    await expect(orders.getByRole("status")).toContainText("0");
    await orders.getByTestId("reset-filters").click();
    await expect(search).toBeFocused();
    await orders.getByTestId("sort-date").click();
    await expect(orderIds.first()).toContainText("order-envelopes");
    await search.fill(ar ? "صناديق شحن" : "Small shipping");
    await orders.getByTestId("filter-pending").click();
    await expect(page).toHaveURL(/status=pending/);
    await expect(orderIds).toHaveCount(1);
    await expect(orderIds.first()).toContainText("o1");

    const trigger = orders.getByTestId("row-o1");
    const size = await trigger.boundingBox();
    expect(size?.width).toBeGreaterThanOrEqual(44);
    expect(size?.height).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await trigger.press("Enter");
    const drawer = page.getByRole("dialog");
    await expect(drawer).toBeVisible();
    await expect(drawer).toHaveAttribute("dir", ar ? "rtl" : "ltr");
    await expect(drawer.getByRole("link")).toHaveAttribute("href", "/supplier");
    await expect(drawer.locator("form, a[download]")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(drawer).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await expect(search).toHaveValue(ar ? "صناديق شحن" : "Small shipping");
    await expect(orders.getByTestId("filter-pending")).toHaveAttribute("aria-pressed", "true");
    expect(commands).toEqual([]);
    expect(errors).toEqual([]);
  });
}

test("the server rejects a Supplier Orders read before a loopback session exists", async ({ request, baseURL }) => {
  const result = await request.post("/api/dashboard", {
    headers: { Origin: new URL(baseURL!).origin },
    data: { action: "supplier.home.read" },
  });
  expect(result.status()).toBe(403);
  expect(result.headers()["cache-control"]).toBe("no-store");
  expect(await result.text()).not.toContain("order-envelopes");
});

test("the default Orders tab keeps the existing list when the UI fixture is disabled", async ({ page }) => {
  test.skip(localOrders, "Requires the default demo without the Supplier UI fixture");
  await page.goto(path);
  const home = page.getByTestId("supplier-home");
  await expect(home.getByTestId("row-o1")).toBeVisible();
  await expect(home.locator('[data-frame="S010"]')).toHaveCount(0);
});

const cacheEnabled = process.env.SOUQAK_TEST_BACK_FORWARD_CACHE === "1";
test.use({ launchOptions: cacheEnabled
  ? { ignoreDefaultArgs: ["--disable-back-forward-cache"] }
  : {} });
for (const lang of ["ar", "en"] as const) {
  test(`restores the Orders list and keyboard focus in ${lang}`, async ({ page }, info) => {
    test.skip(!localOrders, "Requires the loopback Supplier UI fixture");
    const cacheMisses: unknown[] = [];
    if (cacheEnabled) {
      const protocol = await page.context().newCDPSession(page);
      await protocol.send("Page.enable");
      protocol.on("Page.backForwardCacheNotUsed", event => cacheMisses.push(event.notRestoredExplanations));
    }
    await page.addInitScript(() => window.addEventListener("pageshow", event => {
      document.documentElement.dataset.backFromCache = String(event.persisted);
    }));
    await page.goto(path);
    const home = page.getByTestId("supplier-home");
    await expect(home).toBeVisible();
    if (await home.getAttribute("lang") !== lang) await page.getByTestId("language").click();
    await expect(home).toHaveAttribute("lang", lang);

    const orders = home.locator('[data-frame="S010"]');
    const search = orders.getByRole("searchbox");
    const sort = orders.getByTestId("sort-date");
    const query = lang === "ar" ? "  صناديق شحن  " : "  Small shipping  ";
    await sort.click();
    const sortLabel = await sort.innerText();
    await search.fill(query);
    const pending = orders.getByTestId("filter-pending");
    await pending.click();
    await expect(page).toHaveURL(/status=pending/);

    const order = orders.getByTestId("row-o1");
    await order.press("Enter");
    const drawer = page.getByRole("dialog");
    await drawer.getByRole("link").press("Enter");
    await expect(page).toHaveURL(url => url.pathname === "/supplier");
    await expect(drawer.getByText("o1", { exact: true })).toBeVisible();

    await page.goBack({ waitUntil: "commit" });
    await expect(page).toHaveURL(/\/supplier\/home\?tab=orders&status=pending$/);
    await expect(search).toBeVisible();
    const restoredFromCache = await page.locator("html").getAttribute("data-back-from-cache");
    await info.attach("browser-history", { body: `pageshow.persisted=${restoredFromCache}` });
    if (cacheMisses.length) await info.attach("browser-history-cache-miss", { body: JSON.stringify(cacheMisses) });
    if (!cacheEnabled) expect(restoredFromCache).toBe("false");
    await expect(search).toHaveValue(query);
    await expect(sort).toHaveText(sortLabel);
    await expect(pending).toHaveAttribute("aria-pressed", "true");
    await expect(orders.getByRole("rowheader")).toHaveCount(1);
    await expect(orders.getByRole("rowheader")).toContainText("o1");
    await expect(drawer).toHaveCount(0);
    await expect(order).toBeFocused();
    await page.screenshot({ path: info.outputPath("orders-after-back.png") });
  });
}


for (const lang of ["ar", "en"] as const) {
  test(`paginates authorized Orders and restores page two after S011 in ${lang}`, async ({ page }, info) => {
    test.skip(!localOrders, "Requires the loopback Supplier UI fixture");
    const ar = lang === "ar";
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.addInitScript(() => {
      const fetchFromServer = window.fetch.bind(window);
      window.fetch = async (input, init) => {
        const response = await fetchFromServer(input, init);
        if (!response.ok || input !== "/api/dashboard" || typeof init?.body !== "string" ||
            JSON.parse(init.body).action !== "supplier.home.read") return response;
        const data: DemoHome = await response.clone().json();
        const orders = data.tabs.find(tab => tab.id === "orders");
        if (!data.supplierOrdersPreview || !orders) return response;

        // Reach two pages only in this browser after a successful protected read.
        orders.items.push(...data.series.slice(0, 11).map(({ date }, index) => ({
          id: `paging-sample-${index + 1}`,
          title: { ar: "صناديق شحن تجريبية", en: "Fictional shipping cartons" },
          detail: { ar: "عينة للاختبار", en: "Pagination test sample" },
          date,
          status: "pending",
        })));
        return Response.json(data, { headers: { "cache-control": "no-store" } });
      };
    });

    await page.goto(path);
    const home = page.getByTestId("supplier-home");
    await expect(home).toBeVisible();
    if (await home.getAttribute("lang") !== lang) await page.getByTestId("language").click();
    await expect(home).toHaveAttribute("lang", lang);
    const orders = home.locator('[data-frame="S010"]');
    const rows = orders.getByRole("rowheader");
    const search = orders.getByRole("searchbox");
    const sort = orders.getByTestId("sort-date");
    const pending = orders.getByTestId("filter-pending");
    const pager = orders.getByRole("navigation", { name: ar ? "صفحات الطلبات" : "Order pages" });
    const previous = pager.getByRole("button", { name: ar ? "السابق" : "Previous" });
    const next = pager.getByRole("button", { name: ar ? "التالي" : "Next" });
    const currentPage = pager.locator('[aria-current="page"]');

    await expect(rows).toHaveCount(10);
    await expect(previous).toBeDisabled();
    await expect(next).toBeEnabled();
    for (const control of [next, previous]) {
      const box = await control.boundingBox();
      expect(box?.width).toBeGreaterThanOrEqual(44);
      expect(box?.height).toBeGreaterThanOrEqual(44);
    }

    const commands: string[] = [];
    page.on("request", request => {
      if (new URL(request.url()).pathname === "/api/dashboard" && request.method() === "POST")
        commands.push(request.postDataJSON().action);
    });
    await next.press("Enter");
    await expect(next).toBeFocused();
    await expect(next).toBeDisabled();
    await expect(rows).toHaveCount(5);
    expect(commands).toEqual([]);
    await previous.press("Space");
    await expect(previous).toBeFocused();
    await expect(currentPage).toHaveText("1");
    expect(commands).toEqual([]);

    await next.press("Enter");
    const query = ar ? "صناديق شحن" : "shipping";
    await search.fill(query);
    await expect(currentPage).toHaveText("1");
    await expect(search).toBeFocused();
    await pending.click();
    await expect(pending).toHaveAttribute("aria-pressed", "true");

    await next.press("Enter");
    await sort.click();
    await expect(currentPage).toHaveText("1");
    const sortLabel = await sort.innerText();
    await expect(rows.first().locator("bdi")).toHaveText("paging-sample-1");
    await next.press("Enter");
    await expect(currentPage).toHaveText("2");
    await expect(rows.locator("bdi")).toHaveText(["paging-sample-11", "o1"]);
    await expect(orders.getByText(ar ? "عرض 11 إلى 12 من 12 نتيجة" : "Showing 11 to 12 of 12 results")).toBeVisible();
    await expect(search).toHaveValue(query);
    await expect(sort).toHaveText(sortLabel);
    await expect(pending).toHaveAttribute("aria-pressed", "true");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await pager.screenshot({ path: info.outputPath("orders-page-two-footer.png") });

    const order = orders.getByTestId("row-o1");
    const drawer = page.getByRole("dialog");
    await order.press("Enter");
    await drawer.getByRole("button", { name: ar ? "إغلاق" : "Close" }).press("Enter");
    await expect(drawer).toHaveCount(0);
    await expect(order).toBeFocused();
    await expect(currentPage).toHaveText("2");

    await order.press("Enter");
    await drawer.getByRole("link").press("Enter");
    await expect(page).toHaveURL(url => url.pathname === "/supplier");
    await page.goBack({ waitUntil: "commit" });
    await expect(page).toHaveURL(/status=pending$/);
    await expect(search).toHaveValue(query);
    await expect(sort).toHaveText(sortLabel);
    await expect(currentPage).toHaveText("2");
    await expect(drawer).toHaveCount(0);
    await expect(order).toBeFocused();
    await page.screenshot({ path: info.outputPath("orders-page-two-after-back.png"), fullPage: true });
    await orders.getByTestId("show-all").click();
    await expect(currentPage).toHaveText("1");
    await expect(orders.getByTestId("show-all")).toBeFocused();
    expect(errors).toEqual([]);
  });
}
