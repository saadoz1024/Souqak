import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdir } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import { test } from "node:test";
import { expect, chromium } from "@playwright/test";
import next from "next";
import { holdInvestorRead } from "./fixtures/hold-investor-read.ts";
import { openTestPeople } from "./fixtures/test-people.mjs";

test("stored investor watchlist through the dashboard", { timeout: 150_000 }, async () => {
  const output = process.env.SOUQAK_WATCHLIST_TEST_OUTPUT;
  if (output) await mkdir(output, { recursive: true });
  await using cleanup = new AsyncDisposableStack();
  let handle;
  const host = "127.0.0.1";
  const server = createServer((request, response) =>
    handle ? handle(request, response) : response.writeHead(503).end());
  server.listen(0, host);
  await once(server, "listening");
  const { port } = server.address();
  const origin = `http://${host}:${port}`;
  const fixture = await openTestPeople({ origin });
  cleanup.defer(() => fixture.close());
  const app = next({ dev: false, hostname: host, port, httpServer: server, quiet: true });
  cleanup.defer(() => app.close());
  cleanup.defer(async () => {
    const closed = new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    server.closeAllConnections();
    await closed;
  });
  const flag = "SOUQAK_LOCAL_STORED_INVESTOR_WATCHLIST";
  const previous = process.env[flag];
  delete process.env[flag];
  cleanup.defer(() => {
    if (previous === undefined) delete process.env[flag];
    else process.env[flag] = previous;
  });
  await app.prepare();
  handle = app.getRequestHandler();

  const sql = (query, values) => fixture.as(null, query, values);
  const investor = fixture.people.shopper;
  await sql(`INSERT INTO souqak.stores (id, active, kind, label) VALUES
    ('test-fund', true, 'investor', 'Test Fund'),
    ('test-paper', true, 'vendor', 'Paper Studio'),
    ('test-clay', true, 'vendor', 'Clay Studio'),
    ('test-private', true, 'vendor', 'Private Studio'),
    ('test-hidden', false, 'vendor', 'Hidden Studio')`);
  await sql("INSERT INTO souqak.memberships VALUES ($1,'test-fund',true,ARRAY['investor.watchlist.own'])",
    [investor.accountId]);
  await sql("INSERT INTO souqak.watchlist_consents (store_id) VALUES ('test-paper'), ('test-clay'), ('test-hidden')");

  const path = "/api/local-investor/stored-watchlist/test-fund";
  const browser = await chromium.launch({ channel: "chrome" });
  cleanup.defer(() => browser.close());
  async function signIn(context, person) {
    const response = await context.request.post(origin + "/api/account/sign-in", {
      headers: { origin }, data: { email: person.email, password: person.password },
    });
    assert.equal(response.status(), 200);
  }

  const desktop = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  cleanup.defer(() => desktop.close());
  await signIn(desktop, investor);
  assert.equal((await desktop.request.get(origin + path)).status(), 404);
  process.env[flag] = "1";
  assert.equal((await desktop.request.get(origin + path, { headers: { forwarded: "host=example.invalid" } })).status(), 404);
  const denied = await browser.newContext();
  cleanup.defer(() => denied.close());
  assert.equal((await denied.request.get(origin + path)).status(), 401);
  await signIn(denied, fixture.people.vendor);
  assert.equal((await denied.request.get(origin + path)).status(), 401);
  assert.equal((await desktop.request.get(origin + path.replace("test-fund", "test-one"))).status(), 401);

  const errors = [];
  const page = await desktop.newPage();
  page.on("pageerror", error => errors.push(error.message));
  assert.equal((await page.goto(origin + "/investor/home?lang=en")).status(), 200);
  const selection = page.getByRole("button", { name: "Store", exact: true });
  const filter = page.getByRole("combobox", { name: "Search stores" });
  const add = page.getByRole("button", { name: "Add store" });
  const paper = page.getByRole("rowheader", { name: "Paper Studio" });
  const heading = page.getByRole("heading", { name: "Watchlist" });
  async function choose(name) {
    await selection.press("Enter");
    await expect(filter).toBeFocused();
    await filter.fill(name);
    await filter.press("ArrowDown");
    await filter.press("Enter");
    await expect(selection).toBeFocused();
    await expect(selection).toHaveText(name);
  }
  await selection.press("Enter");
  await expect(filter).toBeFocused();
  await expect(page.getByRole("option")).toHaveText(["Choose a store", "Clay Studio", "Paper Studio"]);
  await filter.fill("unknown-fixture");
  await expect(page.getByText("No matches.")).toBeVisible();
  await filter.press("Escape");
  await expect(selection).toBeFocused();
  await expect(selection).toHaveCSS("outline-style", "solid");
  await expect(page.getByText("There are no stores on this page.")).toBeVisible();
  await choose("Paper Studio");
  await page.keyboard.press("Tab");
  await expect(add).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(paper).toBeVisible();
  await expect(page.getByText("Store added.")).toBeVisible();
  await expect(heading).toBeFocused();
  assert.deepEqual(await sql("SELECT target_id FROM souqak.business_hearts WHERE kind='investment'"), [{ target_id: "test-paper" }]);
  await page.reload();
  await expect(paper).toBeVisible();
  async function capture(target, name) {
    await target.evaluate(() => document.fonts.ready.then(() => null));
    assert.ok(await target.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    const actions = target.getByRole("table").locator("thead th:last-child, tbody button");
    assert.equal(await actions.count(), 2);
    for (const action of await actions.all()) {
      const geometry = await action.evaluate(element => {
        const range = document.createRange();
        range.selectNodeContents(element);
        const lines = [...range.getClientRects()];
        const bounds = element.getBoundingClientRect();
        return lines.length === 1 && lines[0].width <= bounds.width && element.scrollWidth <= element.clientWidth;
      });
      assert.ok(geometry, "the action label fits on one line");
    }
    if (output) await target.screenshot({ path: join(output, name + ".png"), animations: "disabled" });
  }
  await capture(page, "watchlist-en-desktop");
  const rtlDesktop = await desktop.newPage();
  await rtlDesktop.goto(origin + "/investor/home?lang=ar");
  await expect(rtlDesktop.getByRole("rowheader", { name: "Paper Studio" })).toBeVisible();
  await capture(rtlDesktop, "watchlist-ar-desktop");
  await rtlDesktop.setViewportSize({ width: 1440, height: 1459 });
  await capture(rtlDesktop, "watchlist-ar-i001-size");

  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  cleanup.defer(() => phone.close());
  await signIn(phone, investor);
  const arabic = await phone.newPage();
  arabic.on("pageerror", error => errors.push(error.message));
  await arabic.goto(origin + "/investor/home?lang=ar");
  await expect(arabic.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(arabic.getByRole("rowheader", { name: "Paper Studio" })).toBeVisible();
  await capture(arabic, "watchlist-ar-phone");
  const rtlSelection = arabic.getByRole("button", { name: "المتجر", exact: true });
  const rtlFilter = arabic.getByRole("combobox", { name: "ابحث عن متجر" });
  await rtlSelection.press("Enter");
  await expect(rtlFilter).toBeFocused();
  if (output) await arabic.screenshot({ path: join(output, "watchlist-ar-phone-chooser-focus.png"), animations: "disabled" });
  await rtlFilter.press("Escape");
  await expect(rtlSelection).toBeFocused();
  const english = await phone.newPage();
  await english.goto(origin + "/investor/home?lang=en");
  await expect(english.getByRole("rowheader", { name: "Paper Studio" })).toBeVisible();
  assert.ok(await english.getByRole("button", { name: "Remove Paper Studio" }).evaluate(button => button.offsetHeight >= 44));
  await capture(english, "watchlist-en-phone");

  await page.route("**/stored-watchlist/test-fund?**", route => route.abort());
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.getByText("Couldn’t load the watchlist.")).toBeVisible();
  await expect(paper).toHaveCount(0);
  await page.unrouteAll();
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(paper).toBeVisible();

  await choose("Clay Studio");
  await sql("UPDATE souqak.watchlist_consents SET revoked_at=now() WHERE store_id='test-clay'");
  await add.click();
  await expect(page.getByText("This store is no longer available to watch.")).toBeVisible();
  await expect(selection).toBeDisabled();
  await expect(selection).toHaveText("No stores available");
  await page.bringToFront();
  await sql("UPDATE souqak.watchlist_consents SET revoked_at=NULL WHERE store_id='test-clay'");
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(selection).toBeEnabled();
  await choose("Clay Studio");
  await add.click();
  const clay = page.getByRole("rowheader", { name: "Clay Studio" });
  await expect(clay).toBeVisible();
  await expect(paper).toBeVisible();

  const notice = page.getByRole("region", { name: "Watchlist" })
    .getByText("One or more saved stores are no longer available and have been hidden.", { exact: true });
  const saved = page.getByText("Store added.", { exact: true });
  const removed = page.getByText("Store removed.", { exact: true });
  await expect(saved).toBeVisible();
  await expect(notice).toHaveCount(0);
  const oldRead = await holdInvestorRead(page, path);
  try {
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await oldRead.ready();
    await sql("UPDATE souqak.watchlist_consents SET revoked_at=now() WHERE store_id='test-paper'");
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(clay).toBeVisible();
    await expect(paper).toHaveCount(0);
    await expect(notice).toBeVisible();
    await expect(saved).toHaveCount(0);
  } finally {
    await oldRead.release();
  }
  await expect(clay).toBeVisible();
  await expect(paper).toHaveCount(0);
  await expect(notice).toBeVisible();
  await expect(saved).toHaveCount(0);
  await expect(page.getByText("This store is no longer available to watch.", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Paper Studio")).toHaveCount(0);
  await capture(page, "watchlist-en-desktop-revoked");
  await arabic.reload();
  const arabicNotice = arabic.getByText("لم يعد متجر واحد أو أكثر من المتاجر المحفوظة متاحًا، لذا أخفيناه من القائمة.", { exact: true });
  await expect(arabicNotice).toBeVisible();
  await expect(arabic.getByRole("rowheader", { name: "Clay Studio" })).toBeVisible();
  await expect(arabic.getByText("Paper Studio")).toHaveCount(0);
  await capture(arabic, "watchlist-ar-phone-revoked");

  await page.bringToFront();
  await page.getByRole("button", { name: "Remove Clay Studio" }).press("Enter");
  await expect(clay).toHaveCount(0);
  await expect(notice).toBeVisible();
  await expect(removed).toBeVisible();
  await choose("Clay Studio");
  await add.click();
  await expect(clay).toBeVisible();
  await expect(notice).toBeVisible();
  await expect(saved).toBeVisible();

  await sql("UPDATE souqak.watchlist_consents SET revoked_at=NULL WHERE store_id='test-paper'");
  await page.bringToFront();
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(paper).toBeVisible();
  await expect(notice).toHaveCount(0);
  await expect(saved).toHaveCount(0);
  if (output) await page.screenshot({ path: join(output, "watchlist-en-desktop-restored.png"), animations: "disabled" });
  await arabic.reload();
  await expect(arabic.getByRole("rowheader", { name: "Paper Studio" })).toBeVisible();
  await expect(arabicNotice).toHaveCount(0);
  if (output) await arabic.screenshot({ path: join(output, "watchlist-ar-phone-restored.png"), animations: "disabled" });
  await page.bringToFront();
  await page.getByRole("button", { name: "Remove Paper Studio" }).press("Enter");
  await expect(page.getByText("Store removed.")).toBeVisible();
  await expect(heading).toBeFocused();
  await page.getByRole("button", { name: "Remove Clay Studio" }).press("Enter");
  await expect(clay).toHaveCount(0);
  assert.deepEqual(await sql("SELECT target_id FROM souqak.business_hearts WHERE kind='investment'"), []);

  await sql("UPDATE souqak.memberships SET permissions=ARRAY[]::text[] WHERE user_id=$1", [investor.accountId]);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.getByText("You can’t view this watchlist.")).toBeVisible();
  await expect(notice).toHaveCount(0);
  await expect(add).toHaveCount(0);
  assert.deepEqual(errors, []);
});
