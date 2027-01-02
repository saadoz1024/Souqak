// Run after npm run build, in a process with no configured application database.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdir } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import test, { after, before } from "node:test";
import { chromium, expect } from "@playwright/test";
import { openCase } from "../lib/server/support.ts";
import { assertNoListener, cleanUp } from "./fixtures/cleanup.mjs";
import { openTestPeople } from "./fixtures/test-people.mjs";

const route = "/demo/help-center";
const captures = process.env.SOUQAK_TEST_ORDER_HELP_CAPTURES;
const marker = "Test-only case wording " + randomUUID();
let app, server, origin, fixture, browser, casePath, shopperSession;

before(async () => {
  server = createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address();
  origin = `http://127.0.0.1:${port}`;
  fixture = await openTestPeople({ origin });
  Object.assign(process.env, {
    NEXT_TELEMETRY_DISABLED: "1",
    SOUQAK_DASHBOARD_ORIGIN: origin,
    SOUQAK_LOCAL_HELP_CENTER_DEMO: "1",
  });
  delete process.env.SOUQAK_LOCAL_ORDER_HELP;
  const { default: next } = await import("next");
  app = next({ dev: false, hostname: "127.0.0.1", port, httpServer: server });
  await app.prepare();
  server.on("request", app.getRequestHandler());

  const accountId = fixture.people.shopper.accountId;
  const created = await openCase({
    accountId,
    query: (sql, values) => fixture.database.query({ personId: accountId }, sql, values),
  }, "support", { topic: "orders", words: marker, key: randomUUID() });
  assert.ok(created.ok);
  casePath = "/api/cases/support/" + created.value.id;
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const context = await browser.newContext({ baseURL: origin });
  try {
    await signIn(context, "shopper");
    shopperSession = await context.storageState();
  } finally {
    await context.close();
  }
  if (captures) await mkdir(captures, { recursive: true });
}, { timeout: 60000 });

after(() => cleanUp([
  ["Chrome closes", async () => browser?.close()],
  ["the server closes", async () => {
    server?.closeAllConnections();
    if (server?.listening) await new Promise(resolve => server.close(resolve));
  }],
  ["Next closes", async () => app?.close()],
  ["synthetic database closes", async () => fixture?.close()],
  ["the port stops listening", async () => { if (origin) await assertNoListener(new URL(origin).port); }],
]));

async function signIn(context, name) {
  const { email, password, accountId } = fixture.people[name];
  const response = await context.request.post("/api/account/sign-in", {
    headers: { Origin: origin }, data: { email, password },
  });
  assert.equal(response.status(), 200);
  return accountId;
}

test("order help is off by default and its direct links require a session", async () => {
  const target = `${route}?lang=en&topic=orders`;
  const preview = await fetch(origin + target);
  assert.equal(preview.status, 200);
  assert.doesNotMatch(await preview.text(), /Cancel an order/);
  process.env.SOUQAK_LOCAL_ORDER_HELP = "1";

  const denied = await fetch(origin + target);
  assert.equal(denied.status, 404);
  assert.doesNotMatch(await denied.text(), /Cancel an order|Search order help/);
  assert.match(denied.headers.get("cache-control"), /no-store/);
});

test("case details stay with the owning account and outside help", async t => {
  const owner = await browser.newContext({ baseURL: origin });
  const other = await browser.newContext({ baseURL: origin });
  t.after(() => Promise.all([owner.close(), other.close()]));
  const accountId = await signIn(owner, "shopper");
  await signIn(other, "vendor");

  const owned = await owner.request.get(casePath);
  assert.equal(owned.status(), 200);
  assert.ok((await owned.text()).includes(marker));
  const foreign = await other.request.get(casePath);
  const guest = await fetch(origin + casePath);
  assert.equal(foreign.status(), 404);
  assert.equal(guest.status, 401);
  for (const response of [foreign, guest]) {
    assert.ok(!(await response.text()).includes(marker));
  }
  for (const context of [owner, other]) {
    const guide = await context.request.get(`${route}?lang=en&topic=orders`);
    assert.equal(guide.status(), 200);
    assert.match(guide.headers()["cache-control"], /no-store/);
    const html = await guide.text();
    assert.match(html, /Cancel an order/);
    assert.ok(!html.includes(marker) && !html.includes(casePath.split("/").at(-1)));
  }
  const signedOut = await owner.request.post("/api/account/sign-out", {
    headers: { Origin: origin, "x-souqak-account": accountId },
  });
  assert.equal(signedOut.status(), 200);
  assert.equal((await owner.request.get(route)).status(), 404);
});

test("the shopper storefront keeps its existing shared header controls", async t => {
  const context = await browser.newContext({ baseURL: origin });
  t.after(() => context.close());
  const page = await context.newPage();
  await page.goto("/");
  const header = page.getByRole("banner");
  await expect(header.getByRole("link", { name: "سوقك", exact: true })).toHaveAttribute("href", "/");
  await expect(header.getByTestId("search")).toBeVisible();
  await expect(header.getByTestId("cart")).toBeEnabled();
  await expect(header.getByTestId("language")).toBeEnabled();
});

for (const lang of ["en", "ar"]) {
  for (const width of [390, 1366]) {
    test(`search, browse and recover in ${lang} at ${width}px`, async t => {
      const phone = width === 390;
      const context = await browser.newContext({
        baseURL: origin,
        storageState: shopperSession,
        viewport: { width, height: phone ? 844 : 900 },
        isMobile: phone, hasTouch: phone,
      });
      t.after(() => context.close());
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", error => errors.push(error.message));
      page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
      const en = lang === "en";
      const query = en ? "cancel" : "إلغاء";
      const orders = en ? "Orders" : "الطلبات";
      const allOrders = `${en ? "View all" : "عرض الكل"} · ${orders}`;
      const topicLink = `${en ? "View topic" : "عرض الموضوع"} · ${orders}`;
      const cards = page.locator('section[aria-labelledby="help-topics"]').getByRole("article");
      const title = en ? "Cancel an order" : "إلغاء طلب";
      const search = page.getByRole("main").getByRole("searchbox");

      await page.goto(`${route}?lang=${lang}`);
      await expect(page.locator("html")).toHaveAttribute("dir", en ? "ltr" : "rtl");
      const header = page.getByRole("banner");
      await expect(header.getByRole("search")).toHaveAttribute("action", "/search");
      await expect(header.getByTestId("language")).toBeEnabled();
      const contacts = page.getByRole("region", { name: en ? "Contact support" : "التواصل مع الدعم" });
      const contactActions = contacts.getByRole("button");
      await expect(contactActions).toHaveText(en ? ["Send an email", "Call now"] : ["أرسل بريدًا إلكترونيًا", "اتصل الآن"]);
      for (const action of await contactActions.all()) {
        await expect(action).toBeDisabled();
        await expect(action).toHaveCSS("background-color", "rgb(116, 68, 164)");
      }
      if (!phone) assert.equal(Math.round((await header.boundingBox()).height), 160);
      await expect(page.getByRole("heading", { name: orders, exact: true })).toBeVisible();
      await expect(cards.getByRole("heading", { level: 3 })).toHaveText(en
        ? ["Shipping and delivery", "Orders", "Account", "Technical support", "Returns", "Payments and billing"]
        : ["الشحن والتسليم", "الطلبات", "الحساب", "الدعم الفني", "المرتجعات", "الدفع والفوترة"]);
      for (const heading of en ? ["Account", "Technical support"] : ["الحساب", "الدعم الفني"]) {
        const card = cards.filter({ has: page.getByRole("heading", { name: heading, exact: true }) });
        await expect(card.getByRole("button")).toBeDisabled();
        await expect(card.getByRole("button")).toHaveAccessibleDescription(
          en ? "Articles are unavailable in the preview." : "المقالات غير متاحة في النسخة التجريبية.",
        );
      }
      if (!phone) {
        const actionRows = await cards.evaluateAll(items =>
          items.map(card => Math.round(card.querySelector("a, button").getBoundingClientRect().top)));
        assert.equal(new Set(actionRows.slice(0, 3)).size, 1);
        assert.equal(new Set(actionRows.slice(3)).size, 1);
      }
      await page.getByRole("link", { name: allOrders, exact: true }).click();
      await expect(cards).toHaveCount(1);
      await expect(page.getByRole("heading", { name: title })).toBeVisible();
      await page.getByRole("link", { name: en ? "Back to results" : "العودة إلى نتائج البحث" }).click();
      await expect(search).toHaveValue("");

      await search.fill(query);
      await search.press("Enter");
      await expect(page.getByRole("link", { name: topicLink, exact: true })).toBeVisible();
      await expect(cards).toHaveCount(1);
      await expect(page.getByRole("link", { name: /Shipping and delivery|الشحن والتسليم/ })).toHaveCount(0);
      await page.getByRole("link", { name: topicLink, exact: true }).press("Enter");
      await expect(page.getByRole("heading", { name: title })).toBeVisible();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      if (captures) await page.screenshot({ path: join(captures, `${lang}-${width}.png`), fullPage: true });
      await page.goBack();
      await expect(search).toHaveValue(query);
      await expect(page.getByRole("link", { name: topicLink, exact: true })).toBeVisible();
      await expect(cards).toHaveCount(1);

      await search.fill("no-match-123");
      await search.press("Enter");
      await expect(page.getByRole("status")).toContainText(en ? "No order help matches" : "لا توجد إرشادات");
      await page.getByRole("link", { name: en ? "Browse all order topics" : "تصفّح جميع مواضيع الطلبات" }).click();
      await expect(search).toHaveValue("");
      await expect(page.getByRole("link", { name: allOrders, exact: true })).toBeVisible();
      await expect(cards).toHaveCount(6);
      await header.getByTestId("language").click();
      await expect(page.locator("html")).toHaveAttribute("lang", en ? "ar" : "en");
      assert.deepEqual(errors, []);
    }, { timeout: 45000 });
  }
}
