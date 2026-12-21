import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { join } from "node:path";
import test from "node:test";
import AxeBuilder from "@axe-core/playwright";
import { chromium, expect } from "@playwright/test";
import next from "next";
import { cedar, createCheckoutAuthFixture, dune } from "./checkout-auth-fixture.mjs";
import { assertPortClosed, loopback, openCheckoutDatabase } from "./checkout-native-postgres.mjs";

const estimate = "/api/local-cart/estimate";
const products = [
  [cedar, "Cedar cup", "كوب الأرز"],
  [dune, "Dune cup", "كوب الكثبان"],
].map(([store, en, ar]) => ({
  slug: store + "-cup", productId: store + "-cup", store,
  name: { en, ar }, description: { en, ar }, brand: store, category: "kitchen",
  priceHalalas: 500, originalHalalas: 700, rating: 0, image: "/design/cup.webp",
}));

async function serve(cleanup) {
  let handle;
  const server = createServer((req, res) => {
    if (req.socket.remoteAddress !== loopback || !handle) return res.writeHead(404).end();
    void handle(req, res).catch(() => res.writeHead(500).end());
  });
  server.listen(0, loopback);
  await once(server, "listening");
  const { port } = server.address();
  const app = next({ dev: false, hostname: loopback, port, httpServer: server, quiet: true });
  cleanup.defer(async () => {
    const closing = new Promise((resolve, reject) => server.close(err => err ? reject(err) : resolve()));
    server.closeAllConnections();
    await closing;
    await app.close();
    await assertPortClosed(port);
  });
  await app.prepare();
  handle = app.getRequestHandler();
  return "http://" + loopback + ":" + port;
}

function priceRequest(page, status) {
  return page.waitForResponse(response => response.url().endsWith(estimate) &&
    response.status() === status, { timeout: 8000 });
}

test("protected Cart mounts through Next with the native checkout fixture", async t => {
  await using cleanup = new AsyncDisposableStack();
  const fixture = { after: close => cleanup.defer(close), diagnostic: info => t.diagnostic(info) };
  const { a, b, auth, grant, permits } = createCheckoutAuthFixture();
  const database = await openCheckoutDatabase(fixture);
  const pools = new Map();
  for (const shopper of [a, b]) {
    pools.set(shopper.accountId, await database.createShopper(shopper.dbUser, shopper.accountId));
    // Equal revisions exercise session isolation independently from the revision check.
    await database.setup.query("INSERT INTO souqak.shopper_baskets (account_id, revision) VALUES ($1,2)", [shopper.accountId]);
  }
  for (const [shopper, merchant, quantity] of [[a, cedar, 2], [a, dune, 3], [b, cedar, 8]]) {
    await database.setup.query(`INSERT INTO souqak.shopper_items
      (account_id, slug, quantity, saved, product_id, merchant_id, legacy_selection)
      VALUES ($1,$2,$3,false,$2,$4,false)`, [shopper.accountId, merchant + "-cup", quantity, merchant]);
  }
  const snapshot = async () => (await database.observer.query(`SELECT
    ARRAY(SELECT to_jsonb(b) FROM souqak.shopper_baskets b ORDER BY account_id) AS baskets,
    ARRAY(SELECT to_jsonb(i) FROM souqak.shopper_items i ORDER BY account_id, slug) AS items,
    ARRAY(SELECT to_jsonb(s) FROM inventory.stock s ORDER BY product_id, merchant_id) AS stock,
    (SELECT count(*) FROM inventory.basket_stock_holds) AS holds,
    (SELECT count(*) FROM inventory.checkout_orders) AS orders`)).rows;
  const before = await snapshot();

  const origin = await serve(cleanup);
  const flag = process.env.SOUQAK_LOCAL_CART;
  delete process.env.SOUQAK_LOCAL_CART;
  cleanup.defer(() => {
    delete globalThis.souqakLocalCart;
    if (flag === undefined) delete process.env.SOUQAK_LOCAL_CART;
    else process.env.SOUQAK_LOCAL_CART = flag;
  });
  assert.equal((await fetch(origin + "/local-cart")).status, 404);
  assert.equal((await fetch(origin + estimate, { method: "POST" })).status, 404);
  process.env.SOUQAK_LOCAL_CART = "1";
  assert.equal((await fetch(origin + estimate, { method: "POST" })).status, 404);
  globalThis.souqakLocalCart = {
    origin, auth, permits, products, scopeKey: randomBytes(32), poolForAccount: id => pools.get(id),
  };
  assert.equal((await fetch(origin + "/local-cart")).status, 404);
  assert.equal((await fetch(origin + estimate, { method: "POST", headers: { origin } })).status, 401);

  const browser = await chromium.launch({
    ...(process.env.SOUQAK_FIXTURE_CHROME ? { executablePath: process.env.SOUQAK_FIXTURE_CHROME } : { channel: "chrome" }),
    timeout: 30000,
  });
  cleanup.defer(() => browser.close());
  const cookie = (session) => ({ name: "souqak-fixture-session", value: session, url: origin, httpOnly: true, sameSite: "Strict" });
  for (const lang of ["en", "ar"]) {
    for (const viewport of [{ width: 1366, height: 900 }, { width: 390, height: 844 }]) {
      await t.test(lang + " " + viewport.width, async () => {
        const context = await browser.newContext({ viewport });
        try {
          await context.addCookies([cookie(a.session), { name: "souqak-lang", value: lang, url: origin }]);
          const page = await context.newPage();
          const errors = [];
          page.on("pageerror", error => errors.push(error.message));
          const priced = priceRequest(page, 200);
          await page.goto(origin + "/local-cart");
          const first = await priced;
          assert.equal(first.headers()["cache-control"], "no-store");
          const ar = lang === "ar";
          const subtotal = page.locator(".basketEstimate dd").first();
          const unavailable = ar ? "غير متاح" : "Unavailable";
          const amount = ar ? "24.00 ر.س" : "24.00 SAR";
          await expect(page.locator("html")).toHaveAttribute("dir", ar ? "rtl" : "ltr");
          await expect(page.locator(".basketEstimate dd")).toHaveText([amount, ...Array(4).fill(unavailable)]);
          await expect(page.getByTestId("cart-item")).toHaveCount(1);
          await expect(page.getByRole("button", { name: ar ? "إتمام الطلب" : "Checkout" })).toBeDisabled();
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
          assert.deepEqual((await new AxeBuilder({ page }).include(".collection").analyze()).violations.map(issue => issue.id), []);
          if (process.env.SOUQAK_FIXTURE_EVIDENCE) {
            await page.screenshot({ path: join(process.env.SOUQAK_FIXTURE_EVIDENCE, `cart-${lang}-${viewport.width}.png`) });
          }

          const line = page.getByRole("checkbox", { name: ar ? "اختيار كوب الأرز" : "Select Cedar cup" });
          await line.press("Space");
          await expect(subtotal).toHaveText(unavailable);
          await line.press("Space");
          await expect(subtotal).toHaveText(amount);

          if (lang === "en" && viewport.width === 1366) {
            const headers = { origin, "x-souqak-cart-scope": first.request().headers()["x-souqak-cart-scope"] };
            const request = input => context.request.post(origin + estimate, { headers, data: input });
            assert.equal((await request({ merchantId: dune, basketRevision: "2" })).status(), 403);
            assert.equal((await request({ merchantId: cedar, basketRevision: "1" })).status(), 409);
            assert.equal((await request({ merchantId: cedar, basketRevision: "2", accountId: b.accountId })).status(), 400);
            await context.addCookies([cookie(b.session)]);
            assert.equal((await request({ merchantId: cedar, basketRevision: "2" })).status(), 403);
            const denied = priceRequest(page, 403);
            await page.evaluate(() => dispatchEvent(new Event("focus")));
            await denied;
            await expect(subtotal).toHaveText(unavailable);
            await page.reload();
            await expect(subtotal).toHaveText("96.00 SAR");
          }

          await context.clearCookies({ name: "souqak-fixture-session" });
          const denied = priceRequest(page, 401);
          await page.evaluate(() => dispatchEvent(new Event("focus")));
          await denied;
          await expect(subtotal).toHaveText(unavailable);
          assert.deepEqual(errors, []);
        } finally {
          await context.close();
        }
      });
    }
  }

  const context = await browser.newContext();
  try {
    await context.addCookies([cookie(a.session), { name: "souqak-lang", value: "en", url: origin }]);
    const page = await context.newPage();
    await page.goto(origin + "/local-cart");
    const subtotal = page.locator(".basketEstimate dd").first();
    await expect(subtotal).toHaveText("24.00 SAR");
    grant(a, "shopper.basket.own")();
    await expect(subtotal).toHaveText("Unavailable");
    assert.equal((await page.reload()).status(), 404);
  } finally {
    await context.close();
  }
  assert.deepEqual(await snapshot(), before);
});
