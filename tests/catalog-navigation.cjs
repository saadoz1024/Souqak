// node --test tests/catalog-navigation.cjs (set CHROME_PATH for system Chrome)
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { dirname, join } = require("node:path");
const { chromium } = require("playwright");
const ts = require("typescript");

// Load the actual component and installed React without a build or a server.
const read = (file) => readFileSync(file, "utf8");
const source = read(join(__dirname, "../components/local-catalog.tsx"));
const component = ts.transpileModule(source, {
  fileName: "local-catalog.tsx",
  compilerOptions: {
    jsx: ts.JsxEmit.React,
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
  },
}).outputText;
const modules = ["react", "scheduler", "react-dom", "react-dom/client"]
  .map((name) => {
    const file = join(
      dirname(require.resolve(name)),
      "cjs",
      name.replace("/", "-") + ".production.js",
    );
    return `((exports) => { ${read(file)} })(libs["${name}"] = {});`;
  })
  .join("\n");
const script = `
  const libs = {}, require = name => libs[name];
  ${modules}
  const React = require("react"), exports = {};
  libs["../lib/catalog"] = {};
  ((exports) => {
    ${
      ts.transpileModule(read(join(__dirname, "../lib/catalog.ts")), {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2022,
        },
      }).outputText
    }
  })(libs["../lib/catalog"]);
  ${component}
  const { revision, available } = window.item;
  const Catalog = exports.CatalogUpdate ?? React.createContext(null);
  function Detail() {
    const update = React.useContext(Catalog);
    const price = update ? update.products.find(p => p.slug === "tea")?.priceHalalas
                         : available ? window.item.priceHalalas : undefined;
    return React.createElement(React.Fragment, null,
      React.createElement("input", { id: "price-min", key: price ?? "gone" }),
      React.createElement("button", null, price ?? "gone"));
  }
  require("react-dom/client").createRoot(document.querySelector("#root")).render(
    React.createElement(exports.LocalCatalog, { revision, available },
      React.createElement(Detail)));
`;

for (const lang of ["en", "ar"]) {
  test(
    lang + " single Back during repricing",
    { timeout: 10000 },
    async (t) => {
      const browser = await chromium.launch({
        executablePath: process.env.CHROME_PATH,
      });
      t.after(() => browser.close());
      const page = await browser.newPage({ serviceWorkers: "block" });
      page.setDefaultTimeout(4000);
      const search = "https://catalog.invalid/?lang=" + lang + "&q=tea";
      const detail = search + "&product=tea";
      const item = { revision: "10", available: true, priceHalalas: 1000 };
      function body() {
        const items = item.available
          ? [
              {
                slug: "tea",
                name: { ar: "شاي", en: "Tea" },
                description: { ar: "شاي", en: "Tea" },
                category: "home",
                brand: "Sample",
                store: "Sample",
                priceHalalas: item.priceHalalas,
                originalHalalas: 1500,
                image: "/design/tea.webp",
                rating: 4,
              },
            ]
          : [];
        return JSON.stringify({ items, count: items.length });
      }
      let check = Promise.withResolvers();
      const returning = Promise.withResolvers();
      const release = Promise.withResolvers();
      t.after(() => release.resolve());
      const settled = Promise.withResolvers();
      page.on("console", (message) => {
        if (message.text() === "validation aborted") settled.resolve("aborted");
      });
      await page.addInitScript(() => {
        const fetch = window.fetch;
        window.fetch = (url, options) => {
          options.signal.addEventListener("abort", () =>
            console.log("validation aborted"),
          );
          return fetch(url, options);
        };
      });
      let details = 0;
      let visits = 0;
      await page.route("**/*", async (route) => {
        const url = route.request().url();
        const html = (body) =>
          route.fulfill({
            contentType: "text/html; charset=utf-8",
            body: `<html lang="${lang}" dir="${lang === "ar" ? "rtl" : "ltr"}">${body}</html>`,
          });
        if (url === search) {
          if (visits++) {
            returning.resolve();
            await release.promise;
          }
          return html(`<a href="${detail}">tea</a>`);
        }
        if (url === detail) {
          if (details++) settled.resolve("reloaded");
          return html(
            `<div id="root"></div><script>window.item=${JSON.stringify(item)}</script><script src="/ui.js"></script>`,
          );
        }
        if (url.endsWith("/ui.js"))
          return route.fulfill({
            contentType: "text/javascript; charset=utf-8",
            body: script,
          });
        if (url.endsWith("/api/catalog"))
          return route.fulfill({
            headers: { "X-Catalog-Revision": item.revision },
            body: body(),
          });
        if (url.endsWith("/api/catalog?product=tea")) {
          check.resolve(route);
          return;
        }
        return route.abort();
      });
      await page.goto(search);
      await page.getByRole("link").press("Enter");
      const validation = await check.promise;
      await page.getByRole("status").waitFor();
      assert.equal(await page.getByRole("button").count(), 0);
      const back = page.goBack().catch((error) => error);
      await returning.promise; // Back has started, but pagehide has not fired.
      item.revision = "20";
      await validation.fulfill({
        headers: { "X-Catalog-Revision": "20" },
        body: body(),
      });
      const outcome = await settled.promise;
      release.resolve();
      await back;
      assert.equal(outcome, "aborted");
      assert.equal(page.url(), search);
      await page.keyboard.press("Tab");
      assert.equal(
        await page.evaluate(() => document.activeElement.tagName),
        "A",
      );
      // Select again and reprice during initial validation without a new document.
      check = Promise.withResolvers();
      await page.keyboard.press("Enter");
      async function reply(status = 200) {
        const route = await check.promise;
        check = Promise.withResolvers();
        await route.fulfill({
          status,
          headers: { "X-Catalog-Revision": item.revision },
          body: body(),
        });
      }
      await check.promise;
      item.revision = "30";
      item.priceHalalas = 1299;
      await reply();
      await Promise.race([
        page.getByRole("button", { name: "1299" }).waitFor(),
        check.promise.then(() => assert.fail("unexpected second validation")),
      ]);
      assert.equal(page.url(), detail);
      assert.equal(details, 2, "repricing must not reload detail");

      await page.evaluate(() => {
        window.dispatchEvent(
          new PageTransitionEvent("pagehide", { persisted: true }),
        );
        window.dispatchEvent(
          new PageTransitionEvent("pageshow", { persisted: true }),
        );
      });
      await page.getByRole("status").waitFor();
      assert.equal(await page.getByRole("button").count(), 0);
      await reply(503);
      await page.getByRole("alert").waitFor();
      await page
        .getByRole("link", {
          name: lang === "ar" ? "حاول مرة أخرى" : "Try again",
        })
        .press("Enter");
      await reply();
      await page.getByRole("button", { name: "1299" }).waitFor();
      const field = page.locator("#price-min");
      async function recheck() {
        await field.fill("102.50");
        await field.evaluate((input) => {
          input.setSelectionRange(1, 4, "backward");
          window.dispatchEvent(new Event("focus"));
        });
        await page.getByRole("status").waitFor();
        assert.equal(await field.isVisible(), false);
        await page.waitForFunction(
          () => document.activeElement === document.body,
        );
      }
      await page.locator("#root").evaluate((root) => {
        root.style.paddingTop = "150vh";
      });
      for (const width of [1366, 390]) {
        await page.setViewportSize({ width, height: 844 });
        await recheck();
        await page.evaluate(() => window.scrollTo(0, 0));
        await reply();
        await field.waitFor();
        assert.equal(await page.evaluate(() => window.scrollY), 0);
        assert.deepEqual(
          await field.evaluate((input) => [
            input === document.activeElement,
            input.value,
            input.selectionStart,
            input.selectionEnd,
            input.selectionDirection,
          ]),
          [true, "102.50", 1, 4, "backward"],
        );
        await page.keyboard.press("Tab");
        assert.equal(await page.locator("button:focus").count(), 1);
      }
      await recheck();
      await page.evaluate(() => {
        const other = document.body.appendChild(
          document.createElement("input"),
        );
        other.id = "other";
        other.focus();
      });
      await reply();
      await field.waitFor();
      assert.equal(await page.locator("#other:focus").count(), 1);
      await recheck();
      await page.locator("#other").evaluate((other) => {
        other.focus();
        other.blur();
      });
      await reply();
      await field.waitFor();
      assert.equal(await page.locator("#price-min:focus").count(), 0);
      for (const flag of ["disabled", "hidden"]) {
        await recheck();
        await field.evaluate((input, key) => {
          input[key] = true;
        }, flag);
        await reply();
        await page.getByRole("button").waitFor();
        assert.equal(await page.locator("#price-min:focus").count(), 0);
        await field.evaluate((input, key) => {
          input[key] = false;
        }, flag);
      }
      await recheck();
      const beforeRemoval = details;
      item.available = false;
      await reply(404);
      await page.getByRole("button", { name: "gone" }).waitFor();
      // The replacement has the same id but must not inherit focus.
      assert.equal(await page.locator("#price-min:focus").count(), 0);
      assert.equal(details, beforeRemoval, "removal must not reload detail");
      // An immediate focus response can batch loading and ready together.
      item.available = true;
      item.priceHalalas = 1199;
      item.revision = "40";
      await page.evaluate((data) => {
        window.fetch = async () =>
          new Response(data, {
            headers: { "X-Catalog-Revision": "40" },
          });
        window.dispatchEvent(new Event("focus"));
      }, body());
      await page.getByRole("button", { name: "1199" }).waitFor();
      assert.equal(details, beforeRemoval);
      await page.goBack();
      assert.equal(page.url(), search);
      await page.goForward();
      await reply();
      await page.getByRole("button", { name: "1199" }).waitFor();
      assert.equal(page.url(), detail);
    },
  );
}
