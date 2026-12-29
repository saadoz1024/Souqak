// The specification filter while the catalog changes under an open page, in the database mode.
// Synthetic data in memory, no database: `node tests/spec-catalog-browser.mjs`.
import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { chromium, expect } from "@playwright/test";
import { assertNoListener, cleanUp, endTree, within } from "./fixtures/cleanup.mjs";

test("the specification filter follows a catalog that changes under the open page", { timeout: 150000 }, async (t) => {
  let server, port, browserServer, browser;
  // Every step runs, also after a failed one, and each failure fails this test.
  t.after(() => cleanUp([
    ["the browser closes", async () => { await browser?.close(); await browserServer?.close(); }],
    ["the browser's processes end", () => endTree(browserServer?.process())],
    ["the server closes", async () => { if (port) await tell({ close: true }); }],
    ["the server's processes end", () => endTree(server)],
    ["nobody listens on the port", async () => { if (port) await assertNoListener(port); }],
  ]));
  server = fork(fileURLToPath(new URL("fixtures/spec-catalog-server.mjs", import.meta.url)), {
    detached: process.platform !== "win32" });
  let asked = 0;
  const tell = async (message) => {
    const id = ++asked;
    const answer = new Promise((resolve, reject) => {
      const stop = (work) => (result) => {
        server.off("message", read);
        server.off("exit", gone);
        work(result);
      };
      const read = (reply) => {
        if (reply.id === id) (reply.error ? stop(reject) : stop(resolve))(reply.error && new Error(reply.error));
      };
      const gone = stop((code) => reject(new Error("The server process ended with " + code)));
      server.on("message", read);
      server.on("exit", gone);
    });
    server.send({ id, ...message });
    await answer;
  };
  const publish = (revision, withdrawn = []) => tell({ change: { revision, withdrawn } });
  const failFacts = (factsFail) => tell({ change: { factsFail } });
  [{ port }] = await within("Starting the server", () => Promise.race([once(server, "message"),
    once(server, "exit").then(([code]) => { throw new Error("The server process ended with " + code); })]), 60000);
  const origin = `http://127.0.0.1:${port}`;
  console.log("Server process", server.pid, "port", port);
  await fetch(origin + "/?shop=1", { signal: AbortSignal.timeout(60000) }); // Compiles the page before the first timed step.
  // A browser server, because only that names its process.
  browserServer = await chromium.launchServer({ channel: "chrome", headless: true, timeout: 20000 });
  browser = await chromium.connect(browserServer.wsEndpoint());

  async function open(lang, width, query) {
    await publish("a");
    await failFacts(false);
    const context = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 900 },
      isMobile: width === 390, hasTouch: width === 390, reducedMotion: "reduce" });
    await context.addCookies([{ name: "souqak-lang", value: lang, url: origin }]);
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    // The server draws the page before local-catalog.tsx listens. An earlier focus would reach nobody.
    await page.addInitScript(() => {
      const listen = window.addEventListener;
      window.addEventListener = function (type, listener, ...rest) {
        listen.call(this, type, listener, ...rest);
        if (type === "focus" && listener?.name === "validate") window.catalogListens = true;
      };
    });
    await page.goto(origin + "/?" + query);
    const counts = () => page.locator('[data-spec="color"] input').evaluateAll((boxes) =>
      boxes.map((box) => box.value + " " + box.closest("label").querySelector(".facetCount").textContent));
    await expect.poll(counts).toEqual(["color:blue 5", "color:red 1"]);
    const cards = page.getByTestId("product-link").and(page.locator(":visible"));
    const focus = async () => {
      await page.waitForFunction(() => window.catalogListens);
      const check = page.waitForRequest((request) => {
        const url = new URL(request.url());
        return url.pathname === "/api/catalog" && !url.search;
      });
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));
      await check;
      console.log(lang, width, query, "listener ready, catalog check sent after focus");
    };
    const reads = [];
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (url.pathname === "/api/catalog") reads.push(url.search);
    });
    const done = async () => {
      // Nothing may keep asking once the page has settled.
      const settled = reads.length;
      await page.waitForTimeout(700);
      assert.equal(reads.length, settled, "the page keeps reading the catalog: " + reads.join(" "));
      assert.deepEqual(errors, []);
      await context.close();
    };
    return { page, counts, cards, focus, reads, done };
  }

  for (const [lang, width] of [["ar", 1366], ["en", 1366], ["ar", 390], ["en", 390]]) {
    await t.test(`${lang} ${width}: numbers follow a withdrawal, and a withdrawn value is gone`, async () => {
      const { counts, cards, focus, done } = await open(lang, width, "shop=1");
      await expect(cards).toHaveCount(6);
      await publish("b", ["cup-one", "cup-red"]);
      await focus();
      await expect(cards).toHaveCount(4);
      await expect.poll(counts).toEqual(["color:blue 4"]);
      await publish("c");
      await focus();
      await expect(cards).toHaveCount(6);
      await expect.poll(counts).toEqual(["color:blue 5", "color:red 1"]);
      await done();
    });

    await t.test(`${lang} ${width}: a second change during the specification read still ends in results`, async () => {
      const { page, counts, cards, focus, done } = await open(lang, width, "spec=color:blue");
      await expect(cards).toHaveCount(5);
      await publish("b", ["cup-one"]);
      await page.route(/\/api\/catalog\?/, async (route) => {
        await publish("c", ["cup-one", "cup-two"]);
        await route.continue();
      }, { times: 1 });
      await focus();
      await expect(cards).toHaveCount(3);
      await expect.poll(counts).toEqual(["color:blue 3", "color:red 1"]);
      await done();
    });
  }

  await t.test("a change that is taken back during the read ends in results", async () => {
    const { page, cards, focus, done } = await open("en", 1366, "spec=color:blue");
    // Only the read of the specifications sees another revision, so the check after it finds nothing new.
    await publish("b", ["cup-one"]);
    await page.route(/\/api\/catalog\?/, async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, headers: { ...response.headers(), "x-catalog-revision": "c" } });
    }, { times: 1 });
    await focus();
    await expect(cards).toHaveCount(4);
    await done();
  });

  await t.test("failed numbers are left out and a chosen specification offers Retry", async () => {
    const plain = await open("en", 1366, "shop=1");
    await failFacts(true);
    await publish("b", ["cup-red"]);
    await plain.focus();
    await expect(plain.cards).toHaveCount(5);
    await expect.poll(plain.counts).toEqual([]);
    await plain.done();

    const chosen = await open("en", 1366, "spec=color:blue");
    await failFacts(true);
    await publish("b", ["cup-one"]);
    await chosen.focus();
    const retry = chosen.page.getByRole("button", { name: "Retry", exact: true });
    await expect(retry).toBeVisible();
    await expect(chosen.cards).toHaveCount(0);
    await failFacts(false);
    await retry.click();
    await expect(chosen.cards).toHaveCount(4);
    await chosen.done();
  });
});
