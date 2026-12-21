import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { join } from "node:path";
import { entries } from "../lib/data.ts";
import { queryCatalog } from "../lib/public-catalog.ts";
import { resultPage } from "../lib/result-pagination.ts";

const prices = new Map([
  ["charger", 850],
  ["airpods", 849],
  ["ipad", 0],
  ["watch", 1000],
  ["iphone", 750],
  ["cases", 751],
  ["draft-demo", 0],
  ["inactive-demo", 0],
]);
const fixture = entries
  .filter(({ slug }) => prices.has(slug))
  .map((product) => ({
    ...product,
    priceHalalas: prices.get(product.slug),
    originalHalalas: 1000,
  }));
const base = "shop=1&sort=price-asc";
const cases = [
  [base, ["ipad", "iphone", "cases", "airpods", "charger", "watch"]],
  [base + "&discount=any", ["ipad", "iphone", "cases", "airpods", "charger"]],
  [base + "&discount=15", ["charger"]],
  [base + "&discount=25", ["iphone", "cases", "airpods", "charger"]],
];
const query = (params) => queryCatalog(fixture, params);
const fullCatalogRead = (url) => url.pathname === "/api/catalog" && !url.search;

function snapshot(items) {
  const select = (params) => queryCatalog(items, params);
  const revision = createHash("sha256")
    .update(JSON.stringify(select(new URLSearchParams()).items))
    .digest("hex");
  return { revision, query: select };
}

async function checkHistory(page, expect, origin, scenario, lang, withdraw) {
  await page.goto(origin + "/?" + base);
  if (lang === "en") await page.getByTestId("language").click();
  await expect(page.locator("html")).toHaveAttribute(
    "dir",
    lang === "ar" ? "rtl" : "ltr",
  );
  const links = page.getByTestId("product-link").and(page.locator(":visible"));
  const shown = () =>
    links.evaluateAll((items) => items.map(({ id }) => id.slice(5)));
  const quick = page.locator("#offers-only");
  const search = page.getByTestId("search");
  const suggestions = page.waitForResponse(
    (response) => new URL(response.url()).searchParams.get("q") === "AirP",
  );
  await search.fill("AirP");
  await suggestions;
  await expect.poll(shown).toEqual(cases[0][1]);

  if (scenario === "withdrawal") {
    const refreshed = withdraw("watch");
    const refresh = page.waitForResponse(
      (response) =>
        fullCatalogRead(new URL(response.url())) &&
        response.headers()["x-catalog-revision"] === refreshed,
    );
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await refresh;
    await expect
      .poll(shown)
      .toEqual(cases[0][1].filter((slug) => slug !== "watch"));
    await quick.evaluate((button) => {
      button.focus({ preventScroll: true });
      window.scrollTo(0, 140);
    });
    const scroll = await page.evaluate(() => window.scrollY);
    assert.ok(
      scroll > 0,
      "the source results were scrolled before applying Offers",
    );
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/discount=any/);
    await expect.poll(shown).toEqual(cases[1][1]);
    await expect(search).toHaveValue("AirP");

    withdraw("airpods");
    const expected = cases[1][1].filter((slug) => slug !== "airpods");
    for (const direction of ["Back", "Forward"]) {
      const held = Promise.withResolvers();
      const continued = Promise.withResolvers();
      let arrived = false;
      const routeRead = async (route) => {
        arrived = true;
        await held.promise;
        try {
          await route.continue();
          continued.resolve();
        } catch (error) {
          continued.reject(error);
        }
      };
      await page.route(fullCatalogRead, routeRead, { times: 1 });
      await (direction === "Back" ? page.goBack() : page.goForward());
      try {
        await expect
          .poll(() => arrived, {
            timeout: 1500,
            message:
              direction + " should validate the current public projection",
          })
          .toBe(true);
        await expect(page.locator("#item-airpods")).toBeHidden();
      } finally {
        held.resolve();
        if (arrived) await continued.promise;
        else await page.unroute(fullCatalogRead, routeRead);
      }
      await expect.poll(shown).toEqual(expected);
      if (direction === "Back") {
        await expect(quick).toBeFocused();
        assert.equal(await page.evaluate(() => window.scrollY), scroll);
        console.log(
          lang,
          "Back restored focus to offers-only and scroll to",
          scroll,
        );
      }
      console.log(lang, direction, (await shown()).join(","));
    }
    return;
  }

  await quick.press("Enter");
  await expect(page).toHaveURL(/discount=any/);
  await expect.poll(shown).toEqual(cases[1][1]);
  const initiatingUrl = page.url();
  const historyLength = await page.evaluate(() => history.length);
  await page.evaluate(() => {
    const nativeFetch = window.fetch.bind(window);
    const gate = Promise.withResolvers();
    const state = { held: false, delivered: false, release: gate.resolve };
    window.heldDiscountRead = state;
    let armed = true;
    window.fetch = async (input, options) => {
      const url = new URL(String(input), location.href);
      if (!armed || url.pathname !== "/api/catalog" || url.search)
        return nativeFetch(input, options);
      armed = false;
      const response = await nativeFetch(input, {
        ...options,
        signal: undefined,
      });
      state.held = true;
      await gate.promise;
      state.delivered = true;
      return response;
    };
  });
  await quick.press("Enter");
  await page.waitForFunction(() => window.heldDiscountRead.held);
  await page.goBack();
  await expect(page).not.toHaveURL(/discount=/);
  await page.goForward();
  await expect(page).toHaveURL(initiatingUrl);
  await page.evaluate(() => window.heldDiscountRead.release());
  await page.waitForFunction(() => window.heldDiscountRead.delivered);
  await page.evaluate(
    () =>
      new Promise((done) =>
        requestAnimationFrame(() => requestAnimationFrame(done)),
      ),
  );
  assert.equal(
    page.url(),
    initiatingUrl,
    "the obsolete action changed the URL",
  );
  assert.equal(
    await page.evaluate(() => history.length),
    historyLength,
    "the obsolete action added a history entry",
  );
  await expect.poll(shown).toEqual(cases[1][1]);
  console.log(
    lang,
    "held discount response delivered without changing history",
  );
}

function checkItems(result, expected) {
  assert.deepEqual(
    result.items.map(({ slug }) => slug),
    expected,
  );
  assert.equal(result.count, expected.length);
}

// The fixture can be checked without opening a socket or launching a browser.
for (const [params, expected] of cases)
  checkItems(query(new URLSearchParams(params)), expected);
console.log("Mixed catalog query assertions passed");

const evidence = process.argv[2];
const historyCase = process.argv[3];
const lang = process.argv[4] ?? "en";
const pagination = evidence === "--pagination";

function paginationSnapshots() {
  const original = snapshot(entries);
  const revised = snapshot(
    entries.map((product) =>
      product.slug === "snacks"
        ? { ...product, priceHalalas: product.priceHalalas + 100 }
        : product,
    ),
  );
  const first = [
    "snacks", "produce", "goodlands", "dove", "dairy", "frozen",
    "home", "baby", "cases", "hoodie", "charger", "sweater",
  ];
  const last = ["perfume", "chair", "airpods", "vacuum", "watch", "ipad", "iphone"];
  for (const catalog of [original, revised]) {
    const sorted = new URLSearchParams("sort=price-asc");
    const result = catalog.query(sorted);
    checkItems(result, [...first, ...last]);
    assert.deepEqual(resultPage(result.items, sorted).items.map(({ slug }) => slug), first);
    sorted.set("page", "2");
    assert.deepEqual(resultPage(result.items, sorted).items.map(({ slug }) => slug), last);
  }
  assert.notEqual(original.revision, revised.revision);
  assert.equal(original.query(new URLSearchParams("product=snacks")).items[0].priceHalalas, 550);
  assert.equal(revised.query(new URLSearchParams("product=snacks")).items[0].priceHalalas, 650);
  return { original, revised };
}

async function main() {
  if (!evidence) return;
  const pages = pagination ? paginationSnapshots() : null;
  if (pages) {
    console.log("Both synthetic pagination revisions have 19 public items (12 + 7)");
    if (historyCase === "--check") return;
  }
  assert.ok(
    !historyCase ||
      (["withdrawal", "stale"].includes(historyCase) &&
        ["ar", "en"].includes(lang)),
    "Use withdrawal or stale with ar or en for the focused history regression",
  );
  if (
    process.env.RENDER ||
    process.env.SOUQAK_LOCAL_CATALOG ||
    process.env.SOUQAK_DASHBOARD_ORIGIN ||
    Object.hasOwn(globalThis, "souqakCatalogRead")
  ) {
    throw new Error(
      "Use a clean local process for the synthetic browser fixture",
    );
  }
  process.env.NODE_ENV = "production";
  process.env.NEXT_TELEMETRY_DISABLED = "1";
  process.env.SOUQAK_LOCAL_CATALOG = "local";
  let visible = fixture;
  let current = snapshot(visible);
  const { revision } = current;
  const paginationRead = new AsyncLocalStorage();
  function withdraw(slug) {
    visible = visible.filter((entry) => entry.slug !== slug);
    current = snapshot(visible);
    return current.revision;
  }
  Object.defineProperty(globalThis, "souqakCatalogRead", {
    value: async () => paginationRead.getStore() ?? current,
  });

  const hostname = "127.0.0.1";
  let handle;
  const server = createServer((req, res) => {
    if (
      !handle ||
      req.headers.host !== new URL(process.env.SOUQAK_DASHBOARD_ORIGIN).host
    )
      return res.writeHead(403).end();
    // Keep the revision switch inside one browser context, including its RSC requests.
    const revised = req.headers.cookie?.split(/;\s*/).includes("souqak-test-catalog=revised");
    const publicPages = !pages ? undefined : revised ? pages.revised : pages.original;
    paginationRead.run(publicPages, () => handle(req, res)).catch(() => {
      if (!res.headersSent) res.writeHead(503);
      res.end();
    });
  });
  server.listen(0, hostname);
  await once(server, "listening");
  const { port } = server.address();
  assert.notEqual(port, 3160);
  const origin = `http://${hostname}:${port}`;
  process.env.SOUQAK_DASHBOARD_ORIGIN = origin;
  const { default: next } = await import("next");
  const app = next({ dev: false, hostname, port });
  let browser;
  try {
    await app.prepare();
    handle = app.getRequestHandler();
    if (pages) {
      console.log(`Pagination fixture ready at ${origin}`);
      await once(server, "close");
      return;
    }
    for (const [params, expected] of cases) {
      const api = await fetch(origin + "/api/catalog?" + params);
      assert.equal(api.status, 200);
      checkItems(await api.json(), expected);
      const response = await fetch(origin + "/?" + params);
      assert.equal(response.status, 200);
      const html = await response.text();
      assert.deepEqual(
        [...html.matchAll(/ id="item-([^"]+)"/g)].map((match) => match[1]),
        expected,
      );
      console.log("SSR and API", params, expected.join(","));
    }

    const { chromium, expect } = await import("@playwright/test");
    browser = await chromium.launch({ channel: "chrome", headless: true });
    const page = await browser.newPage({
      viewport: { width: 1366, height: 900 },
    });
    if (historyCase) {
      await checkHistory(page, expect, origin, historyCase, lang, withdraw);
      return;
    }
    await page.goto(origin + "/?" + base);
    await page.getByTestId("language").click();
    const links = page.getByTestId("product-link");
    const shown = () =>
      links.evaluateAll((items) => items.map(({ id }) => id.slice(5)));
    const readFullProjection = (url) =>
      url.pathname === "/api/catalog" && !url.search;
    await expect.poll(shown).toEqual(cases[0][1]);
    const quick = page.getByRole("button", { name: "Offers only" });
    const search = page.getByTestId("search");
    await search.fill("Unsubmitted synthetic terms");
    const validation = page.waitForResponse((response) =>
      readFullProjection(new URL(response.url())),
    );
    await quick.press("Enter");
    const verified = await validation;
    assert.equal(verified.status(), 200);
    assert.equal(verified.headers()["x-catalog-revision"], revision);
    await expect.poll(shown).toEqual(cases[1][1]);
    await expect(search).toHaveValue("Unsubmitted synthetic terms");
    await expect(
      page.locator("#item-airpods").getByText("−15%", { exact: true }),
    ).toBeVisible();
    await page.screenshot({ path: join(evidence, "mixed-offers.png") });
    const discounts = page.getByRole("group", {
      name: "Discount",
      exact: true,
    });
    await discounts.getByRole("radio", { name: /Up to 15%/ }).press("Space");
    await page.getByRole("button", { name: "Apply filters" }).press("Enter");
    await expect.poll(shown).toEqual(cases[2][1]);
    await expect(search).toHaveValue("Unsubmitted synthetic terms");
    await page.screenshot({ path: join(evidence, "mixed-exact-15.png") });
    await page.goBack();
    await expect.poll(shown).toEqual(cases[1][1]);
    await page.goForward();
    await expect.poll(shown).toEqual(cases[2][1]);
    await discounts.getByRole("radio", { name: /Up to 25%/ }).press("Space");
    await page.getByRole("button", { name: "Apply filters" }).press("Enter");
    await expect.poll(shown).toEqual(cases[3][1]);
    console.log("Browser exact 25%:", (await shown()).join(","));
    await quick.press("Enter");
    await expect.poll(shown).toEqual(cases[0][1]);
    await expect(search).toHaveValue("Unsubmitted synthetic terms");

    for (const scenario of ["changed-revision", "unavailable"]) {
      await page.goto(origin + "/?" + base);
      await search.fill("Keep this only in the current document");
      await page.evaluate(() => {
        window.fixtureDocument = true;
      });
      await page.route(
        readFullProjection,
        async (route) => {
          if (scenario === "unavailable") {
            await route.fulfill({
              status: 503,
              json: { error: "unavailable" },
            });
            return;
          }
          const response = await route.fetch();
          await route.fulfill({
            response,
            headers: {
              ...response.headers(),
              "x-catalog-revision": "stale-demo-revision",
            },
          });
        },
        { times: 1 },
      );
      const fallback = page.waitForResponse((response) =>
        readFullProjection(new URL(response.url())),
      );
      const navigated = page.waitForEvent("framenavigated", {
        predicate: (frame) =>
          frame === page.mainFrame() &&
          new URL(frame.url()).searchParams.get("discount") === "any",
      });
      await quick.press("Enter");
      const checked = await fallback;
      if (scenario === "unavailable") assert.equal(checked.status(), 503);
      else
        assert.equal(
          checked.headers()["x-catalog-revision"],
          "stale-demo-revision",
        );
      await navigated;
      await page.waitForLoadState("domcontentloaded");
      await expect.poll(shown).toEqual(cases[1][1]);
      await expect(search).toHaveValue("");
      assert.equal(
        await page.evaluate(() => window.fixtureDocument),
        undefined,
      );
      console.log("Full navigation fallback:", scenario);
    }
    console.log("Mixed catalog browser assertions passed");
  } catch (error) {
    process.exitCode = 1;
    throw error;
  } finally {
    await browser?.close();
    if (server.listening)
      await new Promise((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    await app.close();
  }
}

await main();
