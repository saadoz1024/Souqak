// After a production build: node tools/app-local.mjs <free port> tools/checks/supplier-order-export.mjs
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { expect } from "@playwright/test";
import { addSupplierOrders } from "../../tests/fixtures/supplier-orders.mjs";
import { openBrowser } from "./supplier-browser.mjs";

export default async function check({ origin, as, database }) {
  const world = await addSupplierOrders({ admin: (sql, values) => as(null, sql, values), db: database });
  const { people, orders } = world;
  await as(null, `UPDATE souqak.memberships SET permissions = permissions
    || ARRAY['supplier.order.export','supplier.order.export.number','supplier.order.export.quantity']
    WHERE user_id = $1 AND merchant_id = 'sup-one'`, [people.supplier.accountId]);
  const { open, run, shot } = await openBrowser({ origin, world });
  const path = "/api/supplier/orders/sup-one/export";
  const day = "2026-03-02";
  const ordersPath = "/supplier/orders?store=sup-one";
  const exportLabel = { ar: "تصدير الطلبات", en: "Export orders" };
  const selectors = 'main form[role="search"]';
  const states = await world.snapshot();

  const journey = (lang, width) => async () => {
    const seen = await open("supplier", lang, width);
    const { page, go, context } = seen;
    if (width === 1440) await page.setViewportSize({ width, height: 998 });
    await go(ordersPath);
    const button = page.getByRole("button", { name: exportLabel[lang], exact: true });
    await expect(button).toBeEnabled();
    assert.ok(await button.evaluate(node => node.getBoundingClientRect().height >= 44));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await shot(page, `s010-${lang}-${width}`);

    const product = page.locator(`${selectors} input[name="product"]`);
    const dates = page.locator(`${selectors} input[type="date"]`);
    await product.fill("oak");
    await page.waitForURL(url => url.searchParams.get("product") === "oak");
    await dates.nth(0).fill(day);
    await dates.nth(1).fill(day);
    await page.waitForURL(url => url.searchParams.get("from") === day && url.searchParams.get("to") === day);
    const status = lang === "en" ? "Order status" : "حالة الطلب";
    if (width >= 1100) {
      await page.getByRole("radiogroup", { name: status }).getByRole("radio").first().press("ArrowDown");
    } else {
      await page.getByRole("combobox", { name: status }).click();
      await page.getByRole("option", { name: lang === "en" ? /^New / : /^جديد / }).click();
    }
    await page.waitForURL(url => Object.entries({ from: day, to: day, stage: "new", product: "oak" })
      .every(([name, value]) => url.searchParams.get(name) === value));
    await expect(button).toBeEnabled();
    const address = page.url();
    const preserved = async () => {
      assert.equal(page.url(), address);
      await expect(product).toHaveValue("oak");
      await expect(dates.nth(0)).toHaveValue(day);
      await expect(dates.nth(1)).toHaveValue(day);
      await expect(page.locator("tbody tr")).toHaveCount(3);
    };
    const download = async () => {
      const received = page.waitForEvent("download");
      const sent = page.waitForRequest(request => new URL(request.url()).pathname === path);
      await button.focus();
      await button.press("Enter");
      assert.deepEqual((await sent).postDataJSON(), { product: "oak", stage: "new", from: day, to: day, lang });
      const file = await received;
      assert.equal(file.suggestedFilename(), "supplier-orders.csv");
      const rows = [orders.otherTrader, orders.pair, orders.midnight].map((id, n) => `"#${id.toUpperCase()}",${[1, 2, 1][n]}`);
      assert.equal(await readFile(await file.path(), "utf8"), "\uFEFForder_number,quantity\r\n" + rows.join("\r\n") + "\r\n");
      await preserved();
    };
    await download();

    if (lang === "en" && width >= 1100) {
      const expectedErrors = seen.errors.length;
      let release;
      const paused = new Promise(resolve => { release = resolve; });
      await page.route("**" + path, async route => {
        await paused;
        await route.fulfill({ status: 503, json: { error: "unavailable" } }).catch(() => {});
      }, { times: 1 });
      const sent = page.waitForRequest(request => new URL(request.url()).pathname === path);
      await button.click();
      await sent;
      await page.getByRole("button", { name: "Cancel export", exact: true }).press("Enter");
      release();
      await expect(page.getByText("Order export cancelled.")).toBeVisible();
      await preserved();

      await page.route("**" + path, route => route.fulfill({ status: 503, json: { error: "unavailable" } }), { times: 1 });
      await button.click();
      await expect(page.getByText("We could not export orders. Try again.")).toBeVisible();
      await preserved();
      const simulated = seen.errors.splice(expectedErrors);
      assert.ok(simulated.every(error => /Failed to load resource.*(?:503|ERR_ABORTED)/.test(error)), simulated.join("\n"));
      await download();

      const endpoint = store => `${origin}/api/supplier/orders/${store}/export`;
      const headers = { origin, "x-souqak-account": people.supplier.accountId };
      assert.equal((await context.request.post(endpoint("sup-empty"), { headers, data: {} })).status(), 403);
      assert.equal((await context.request.post(endpoint("sup-one"), { headers, data: { from: "2026-02-30" } })).status(), 400);
    }
    return seen;
  };

  await run({
    "SUP-030 Arabic 1440": journey("ar", 1440),
    "SUP-030 Arabic 1366": journey("ar", 1366),
    "SUP-030 Arabic 390": journey("ar", 390),
    "SUP-030 English 1366, cancel, failure and recovery": journey("en", 1366),
    "SUP-030 English 390": journey("en", 390),
    "SUP-030 export hidden and refused for a list reader": async () => {
      const seen = await open("supplierReads", "en", 1366);
      await seen.go(ordersPath);
      await expect(seen.page.getByRole("button", { name: exportLabel.en })).toHaveCount(0);
      const refused = await seen.context.request.post(origin + path, {
        headers: { origin, "x-souqak-account": people.supplierReads.accountId },
        data: {},
      });
      assert.equal(refused.status(), 403);
      assert.deepEqual(await refused.json(), { error: "denied" });
      return seen;
    },
  });
  assert.deepEqual(await world.snapshot(), states);
}
